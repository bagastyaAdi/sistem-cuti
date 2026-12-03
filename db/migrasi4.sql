-- =====================================================================
--  MIGRASI 4 — tanda tangan Sekda & Bupati (jalur cuti Kadis).
--  Persetujuan dari akun pejabat = tanda tangan; gambar TTD dibubuhkan
--  otomatis pada surat. Jalankan sekali di Supabase SQL Editor.
-- =====================================================================
alter table public.pengaturan add column if not exists ttd_sekda_path  text default '';
alter table public.pengaturan add column if not exists ttd_bupati_path text default '';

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
           'ttd_sekda_path', s.ttd_sekda_path, 'ttd_bupati_path', s.ttd_bupati_path,
           'legal_pos', coalesce(s.legal_pos, '{}'::jsonb), 'show_legal', s.show_legal)
   where id = p_id
   returning * into rec;
  return rec;
end $$;

grant execute on function public.terbitkan_cuti(uuid) to authenticated;
