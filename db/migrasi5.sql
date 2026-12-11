-- =====================================================================
--  MIGRASI 5 — perbaikan hasil audit (2026-12-11). Jalankan sekali di
--  Supabase SQL Editor. Aman diulang.
--
--  1) Hapus pegawai yang pernah menyetujui/menerbitkan cuti gagal
--     (FK kabid_oleh/kadis_oleh/sekda_oleh/bupati_oleh/verifikator tanpa
--     ON DELETE). Sekarang kolom itu di-NULL-kan; nama pejabat tetap
--     tercatat di riwayat.
--  2) Pemohon tidak bisa lagi lewat API langsung membuat/mengirim ulang
--     pengajuan dengan status "Disetujui"/"Selesai", nomor, keputusan
--     pejabat, atau PDF ber-TTE palsu. Status awal wajib sesuai jalur.
--  3) Bucket "dokumen" tidak bisa lagi di-list oleh publik (anon bisa
--     melihat semua folder & berkas). Tautan publik tetap jalan.
-- =====================================================================

-- ---------- 1) FK pejabat -> ON DELETE SET NULL ----------
do $$
declare c record;
begin
  for c in
    select con.conname, att.attname
    from pg_constraint con
    join pg_attribute att on att.attrelid = con.conrelid and att.attnum = con.conkey[1]
    where con.conrelid = 'public.pengajuan'::regclass and con.contype = 'f'
      and con.confrelid = 'public.profiles'::regclass
      and att.attname in ('kabid_oleh','kadis_oleh','sekda_oleh','bupati_oleh','verifikator')
  loop
    execute format('alter table public.pengajuan drop constraint %I', c.conname);
    execute format('alter table public.pengajuan add constraint %I foreign key (%I) references public.profiles(id) on delete set null',
                   'pengajuan_' || c.attname || '_fkey', c.attname);
  end loop;
end $$;

-- ---------- 2) pemohon hanya boleh mengirim dalam keadaan awal ----------
drop policy if exists "pemohon buat sendiri" on public.pengajuan;
create policy "pemohon buat sendiri" on public.pengajuan
  for insert with check (
    pemohon = auth.uid() and jalur = public.my_role()
    and status = case jalur when 'pegawai' then 'Menunggu Verifikasi Kabid'
                            when 'kabid'   then 'Menunggu Verifikasi Kadis'
                            when 'kadis'   then 'Menunggu Verifikasi Sekda' end
    and coalesce(nomor,'') = '' and template_snapshot is null
    and coalesce(kabid_keputusan,'') = '' and coalesce(kadis_keputusan,'') = ''
    and coalesce(sekda_keputusan,'') = '' and coalesce(bupati_keputusan,'') = ''
    and jsonb_array_length(coalesce(dokumen_tte,'[]'::jsonb)) = 0);

drop policy if exists "pemohon perbaiki saat revisi" on public.pengajuan;
create policy "pemohon perbaiki saat revisi" on public.pengajuan
  for update using (pemohon = auth.uid() and status = 'Perlu Revisi')
  with check (
    pemohon = auth.uid()
    and status = case jalur when 'pegawai' then 'Menunggu Verifikasi Kabid'
                            when 'kabid'   then 'Menunggu Verifikasi Kadis'
                            when 'kadis'   then 'Menunggu Verifikasi Sekda' end
    and coalesce(nomor,'') = '' and template_snapshot is null
    and coalesce(kabid_keputusan,'') = '' and coalesce(kadis_keputusan,'') = ''
    and coalesce(sekda_keputusan,'') = '' and coalesce(bupati_keputusan,'') = ''
    and jsonb_array_length(coalesce(dokumen_tte,'[]'::jsonb)) = 0);

-- ---------- 3) bucket dokumen: list hanya folder sendiri / staff ----------
-- Bucket tetap public, jadi getPublicUrl (/object/public/...) tetap bisa dibuka.
drop policy if exists "dokumen dibaca publik" on storage.objects;
drop policy if exists "dokumen dibaca pemilik/staff" on storage.objects;
create policy "dokumen dibaca pemilik/staff" on storage.objects
  for select using (bucket_id = 'dokumen'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_staff()));

notify pgrst, 'reload schema';
