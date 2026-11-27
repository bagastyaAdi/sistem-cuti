-- =====================================================================
--  MIGRASI 3 — jalankan SEKALI di Supabase SQL Editor (setelah schema.sql
--  / migrasi2.sql). Aman diulang.
--
--  Alur baru (6 role, 3 jalur berdasarkan jabatan pemohon):
--    Pegawai : Pegawai -> Kabid -> Kadis -> Kepegawaian
--    Kabid   : Kabid   -> Kadis -> Kepegawaian
--    Kadis   : Kadis   -> Sekda -> Bupati -> Kepegawaian
--  Setiap tahap: unduh PDF -> TTE mandiri di layanan TTE instansi ->
--  unggah kembali PDF ber-TTE. Tolak/revisi wajib disertai keterangan.
--  Kepegawaian: periksa kelengkapan & TTE, terbitkan nomor otomatis,
--  unduh surat final, input manual ke SIMPEG, tandai Selesai.
-- =====================================================================

-- ---------- ROLE ----------
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role in ('pegawai','kabid','kadis','sekda','bupati','kepegawaian'));

-- ---------- KOLOM BARU pengajuan ----------
alter table public.pengajuan add column if not exists jalur text not null default 'pegawai';
alter table public.pengajuan add column if not exists dokumen_tte jsonb default '[]'::jsonb; -- [{name,path,role,oleh,at}]
alter table public.pengajuan add column if not exists riwayat     jsonb default '[]'::jsonb; -- [{at,oleh,role,aksi,catatan}]
alter table public.pengajuan add column if not exists sekda_keputusan  text default '';
alter table public.pengajuan add column if not exists sekda_oleh       uuid references public.profiles(id);
alter table public.pengajuan add column if not exists sekda_at         timestamptz;
alter table public.pengajuan add column if not exists bupati_keputusan text default '';
alter table public.pengajuan add column if not exists bupati_oleh      uuid references public.profiles(id);
alter table public.pengajuan add column if not exists bupati_at        timestamptz;
alter table public.pengajuan add column if not exists simpeg_at        timestamptz;

alter table public.pengajuan drop constraint if exists pengajuan_jalur_check;
alter table public.pengajuan add constraint pengajuan_jalur_check check (jalur in ('pegawai','kabid','kadis'));

alter table public.pengajuan drop constraint if exists pengajuan_kabid_keputusan_check;
alter table public.pengajuan drop constraint if exists pengajuan_kadis_keputusan_check;
alter table public.pengajuan add constraint pengajuan_kabid_keputusan_check  check (kabid_keputusan  in ('','Disetujui','Ditolak','Revisi'));
alter table public.pengajuan add constraint pengajuan_kadis_keputusan_check  check (kadis_keputusan  in ('','Disetujui','Ditolak','Revisi'));
alter table public.pengajuan drop constraint if exists pengajuan_sekda_keputusan_check;
alter table public.pengajuan drop constraint if exists pengajuan_bupati_keputusan_check;
alter table public.pengajuan add constraint pengajuan_sekda_keputusan_check  check (sekda_keputusan  in ('','Disetujui','Ditolak','Revisi'));
alter table public.pengajuan add constraint pengajuan_bupati_keputusan_check check (bupati_keputusan in ('','Disetujui','Ditolak','Revisi'));

alter table public.pengajuan drop constraint if exists pengajuan_status_check;
alter table public.pengajuan add constraint pengajuan_status_check
  check (status in (
    'Menunggu Verifikasi Kabid','Menunggu Verifikasi Kadis',
    'Menunggu Verifikasi Sekda','Menunggu Verifikasi Bupati',
    'Diteruskan ke Kepegawaian','Disetujui','Selesai',
    'Perlu Revisi','Tidak Disetujui'
  ));

-- ---------- PEJABAT jalur Kadis (bagian VII & VIII surat) ----------
alter table public.pengaturan add column if not exists pejabat_sekda  jsonb default '{"jabatan":"Sekretaris Daerah Kabupaten Badung","nama":"","nip":""}'::jsonb;
alter table public.pengaturan add column if not exists pejabat_bupati jsonb default '{"jabatan":"Bupati Badung","nama":"","nip":""}'::jsonb;

-- ---------- Sekda & Bupati ikut "staff" (boleh baca & memproses antrean) ----------
create or replace function public.is_staff() returns boolean
language sql security definer stable set search_path = public as $$
  select public.my_role() in ('kabid','kadis','sekda','bupati','kepegawaian');
$$;

-- ---------- Terbitkan nomor (Kepegawaian, setelah seluruh persetujuan) ----------
create or replace function public.terbitkan_cuti(p_id uuid)
returns public.pengajuan
language plpgsql security definer set search_path = public as $$
declare
  s public.pengaturan; n int; bln text; no_surat text;
  cur public.pengajuan; rec public.pengajuan;
begin
  if not public.is_kepegawaian() then
    raise exception 'Hanya Kepegawaian yang dapat menerbitkan nomor.';
  end if;
  select * into cur from public.pengajuan where id = p_id;
  if cur.status is distinct from 'Diteruskan ke Kepegawaian' then
    raise exception 'Pengajuan ini belum memperoleh seluruh persetujuan.';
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

  update public.pengajuan
     set status = 'Disetujui', nomor = no_surat, tgl_surat = current_date,
         catatan_revisi = '', verifikator = auth.uid(), updated_at = now(),
         riwayat = coalesce(riwayat, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
           'at', now(), 'role', 'kepegawaian',
           'oleh', (select nama from public.profiles where id = auth.uid()),
           'aksi', 'Nomor surat diterbitkan: ' || no_surat, 'catatan', '')),
         template_snapshot = jsonb_build_object(
           'template',       coalesce(s.template, '{}'::jsonb),
           'pejabat_kepala', s.pejabat_kepala, 'pejabat_atasan', s.pejabat_atasan,
           'pejabat_sekda',  s.pejabat_sekda,  'pejabat_bupati', s.pejabat_bupati,
           'ttd_path', s.ttd_path, 'ttd_atasan_path', s.ttd_atasan_path, 'cap_path', s.cap_path,
           'legal_pos', coalesce(s.legal_pos, '{}'::jsonb), 'show_legal', s.show_legal)
   where id = p_id
   returning * into rec;
  return rec;
end $$;

grant execute on function public.is_staff()           to anon, authenticated;
grant execute on function public.terbitkan_cuti(uuid) to authenticated;
