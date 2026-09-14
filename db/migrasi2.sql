-- =====================================================================
--  MIGRASI 2 — jalankan SEKALI di Supabase SQL Editor project yang
--  sudah pakai db/schema.sql lama (role pegawai/admin, status 4-nilai).
--
--  Mengubah alur cuti dari 1 tahap (admin) jadi 3 tahap:
--    Pegawai -> Kabid -> Kadis -> Kepegawaian (terbitkan surat)
--  dan MENGHAPUS pendaftaran mandiri — hanya Kepegawaian yang boleh
--  mendaftarkan akun pegawai baru.
--
--  Aman diulang.
-- =====================================================================

-- ---------- KOLOM BARU pengajuan ----------
alter table public.pengajuan add column if not exists kabid_keputusan text default '';
alter table public.pengajuan add column if not exists kabid_oleh      uuid references public.profiles(id);
alter table public.pengajuan add column if not exists kabid_at        timestamptz;
alter table public.pengajuan add column if not exists kadis_keputusan text default '';
alter table public.pengajuan add column if not exists kadis_oleh      uuid references public.profiles(id);
alter table public.pengajuan add column if not exists kadis_at        timestamptz;

-- ---------- LEPAS CONSTRAINT LAMA DULU (baru boleh isi nilai baru) ----------
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.pengajuan drop constraint if exists pengajuan_status_check;

-- ---------- DATA LAMA: 'admin' -> 'kepegawaian' ----------
update public.profiles set role = 'kepegawaian' where role = 'admin';

-- Pengajuan lama yang sudah 'Disetujui'/'Tidak Disetujui'/'Perlu Revisi' tetap
-- valid apa adanya (nilai-nilai itu masih ada di status baru). Yang masih
-- 'Menunggu Verifikasi' (tahap lama, satu pintu admin) dipetakan ke tahap
-- pertama alur baru: menunggu Kabid.
update public.pengajuan set status = 'Menunggu Verifikasi Kabid' where status = 'Menunggu Verifikasi';

-- ---------- PASANG CONSTRAINT BARU (data sudah beres, aman divalidasi) ----------
alter table public.profiles add constraint profiles_role_check
  check (role in ('pegawai','kabid','kadis','kepegawaian'));

alter table public.pengajuan add constraint pengajuan_status_check
  check (status in (
    'Menunggu Verifikasi Kabid','Perlu Revisi','Menunggu Verifikasi Kadis',
    'Diteruskan ke Kepegawaian','Disetujui','Tidak Disetujui'
  ));

alter table public.pengajuan drop constraint if exists pengajuan_kabid_keputusan_check;
alter table public.pengajuan add constraint pengajuan_kabid_keputusan_check
  check (kabid_keputusan in ('','Disetujui','Ditolak'));
alter table public.pengajuan drop constraint if exists pengajuan_kadis_keputusan_check;
alter table public.pengajuan add constraint pengajuan_kadis_keputusan_check
  check (kadis_keputusan in ('','Disetujui','Ditolak'));

-- ---------- HELPER BARU ----------
create or replace function public.my_role() returns text
language sql security definer stable set search_path = public as $$
  select role from public.profiles where id = auth.uid();
$$;
create or replace function public.is_kepegawaian() returns boolean
language sql security definer stable set search_path = public as $$
  select public.my_role() = 'kepegawaian';
$$;
create or replace function public.is_staff() returns boolean
language sql security definer stable set search_path = public as $$
  select public.my_role() in ('kabid','kadis','kepegawaian');
$$;
grant execute on function public.my_role()        to anon, authenticated;
grant execute on function public.is_kepegawaian() to anon, authenticated;
grant execute on function public.is_staff()       to anon, authenticated;

-- ---------- RLS: profiles — HAPUS pendaftaran mandiri ----------
drop policy if exists "daftar pegawai" on public.profiles;
drop policy if exists "kepegawaian daftarkan pegawai" on public.profiles;
create policy "kepegawaian daftarkan pegawai" on public.profiles
  for insert with check (public.is_kepegawaian());

drop policy if exists "profil dibaca sendiri/admin" on public.profiles;
drop policy if exists "profil dibaca sendiri/staff" on public.profiles;
create policy "profil dibaca sendiri/staff" on public.profiles
  for select using (id = auth.uid() or public.is_staff());

drop policy if exists "admin kelola profil" on public.profiles;
drop policy if exists "kepegawaian kelola profil" on public.profiles;
create policy "kepegawaian kelola profil" on public.profiles
  for all using (public.is_kepegawaian()) with check (public.is_kepegawaian());

-- ---------- RLS: pengajuan ----------
drop policy if exists "pemohon baca sendiri / admin baca semua" on public.pengajuan;
drop policy if exists "pemohon baca sendiri / staff baca semua" on public.pengajuan;
create policy "pemohon baca sendiri / staff baca semua" on public.pengajuan
  for select using (pemohon = auth.uid() or public.is_staff());

drop policy if exists "pemohon perbaiki saat revisi" on public.pengajuan;
create policy "pemohon perbaiki saat revisi" on public.pengajuan
  for update using (pemohon = auth.uid() and status = 'Perlu Revisi')
  with check (pemohon = auth.uid());

drop policy if exists "admin proses pengajuan" on public.pengajuan;
drop policy if exists "staff proses pengajuan" on public.pengajuan;
create policy "staff proses pengajuan" on public.pengajuan
  for update using (public.is_staff()) with check (public.is_staff());

drop policy if exists "admin hapus pengajuan" on public.pengajuan;
drop policy if exists "kepegawaian hapus pengajuan" on public.pengajuan;
create policy "kepegawaian hapus pengajuan" on public.pengajuan
  for delete using (public.is_kepegawaian());

-- ---------- RLS: pengaturan ----------
drop policy if exists "admin ubah pengaturan" on public.pengaturan;
drop policy if exists "kepegawaian ubah pengaturan" on public.pengaturan;
create policy "kepegawaian ubah pengaturan" on public.pengaturan
  for update using (public.is_kepegawaian()) with check (public.is_kepegawaian());

-- ---------- STORAGE ----------
drop policy if exists "admin kelola legalitas" on storage.objects;
drop policy if exists "kepegawaian kelola legalitas" on storage.objects;
create policy "kepegawaian kelola legalitas" on storage.objects
  for all using (bucket_id = 'legalitas' and public.is_kepegawaian())
  with check (bucket_id = 'legalitas' and public.is_kepegawaian());

-- ---------- RPC terbitkan_cuti: hanya Kepegawaian + wajib sudah lolos Kadis ----------
create or replace function public.terbitkan_cuti(p_id uuid)
returns public.pengajuan
language plpgsql security definer set search_path = public as $$
declare
  s public.pengaturan;
  n int; bln text; no_surat text; cur public.pengajuan; rec public.pengajuan;
begin
  if not public.is_kepegawaian() then
    raise exception 'Hanya Kepegawaian yang dapat menerbitkan nomor.';
  end if;

  select * into cur from public.pengajuan where id = p_id;
  if cur.status is distinct from 'Diteruskan ke Kepegawaian' then
    raise exception 'Pengajuan ini belum disetujui Kadis.';
  end if;

  select * into s from public.pengaturan where id = 1 for update;
  n := s.counter;
  bln := (array['I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII'])[extract(month from current_date)::int];

  no_surat := s.nomor_format;
  no_surat := replace(no_surat, '{no3}', lpad(n::text, 3, '0'));
  no_surat := replace(no_surat, '{no}',  n::text);
  no_surat := replace(no_surat, '{bulan}', bln);
  no_surat := replace(no_surat, '{tahun}', extract(year from current_date)::text);

  update public.pengaturan set counter = counter + 1 where id = 1;

  update public.pengajuan set
    status = 'Disetujui', nomor = no_surat, tgl_surat = current_date,
    catatan_revisi = '', verifikator = auth.uid(), updated_at = now(),
    template_snapshot = jsonb_build_object(
      'template',        coalesce(s.template, '{}'::jsonb),
      'pejabat_kepala',  s.pejabat_kepala,
      'pejabat_atasan',  s.pejabat_atasan,
      'ttd_path',        s.ttd_path,
      'ttd_atasan_path', s.ttd_atasan_path,
      'cap_path',        s.cap_path,
      'legal_pos',       coalesce(s.legal_pos, '{}'::jsonb),
      'show_legal',      s.show_legal
    )
  where id = p_id
  returning * into rec;

  return rec;
end $$;

grant execute on function public.terbitkan_cuti(uuid) to authenticated;

-- ---------- SEGARKAN CACHE POSTGREST ----------
notify pgrst, 'reload schema';
