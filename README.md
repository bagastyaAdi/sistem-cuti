# Sistem Cuti Puspem Badung

Aplikasi pengajuan & verifikasi surat cuti pegawai Dinas Komunikasi dan Informatika
Kabupaten Badung. Frontend statis (HTML + CSS + JS, tanpa build), backend **Supabase**
(Postgres + Auth + Storage). Portal Pegawai dan Portal Verifikasi (Kabid/Kadis/Kepegawaian)
terpisah.

Login pakai **email + kata sandi**. **Tidak ada pendaftaran mandiri** — hanya
Kepegawaian yang dapat mendaftarkan akun pegawai baru (Portal Kepegawaian →
Data Pegawai → Tambah Pegawai). Ada pemulihan kata sandi lewat email (`reset.html`).

## Alur

```
Pegawai mengisi formulir cuti → Preview Surat (A4) → Ajukan Surat
        │
        ▼
Status: Menunggu Verifikasi Kabid
        │
   Kabid memeriksa
   ┌────┴─────┬──────────────┐
 Tolak      Revisi         Setuju
   │           │               │
   ▼           ▼               ▼
 END      Pegawai perbaiki   Menunggu Verifikasi Kadis
          & kirim ulang            │
                              Kadis memeriksa
                              ┌─────┴─────┐
                            Tolak       Setuju
                              │            │
                              ▼            ▼
                             END   Diteruskan ke Kepegawaian
                                          │
                                   Kepegawaian memeriksa data,
                                   terbitkan nomor surat (+1),
                                   tempel TTD & cap dinas,
                                   generate PDF
                                          │
                                          ▼
                                      Disetujui → Cetak / Unduh PDF
```

## Menjalankan

### 1. Buat project Supabase
1. https://supabase.com → New project.
2. **SQL Editor** → tempel isi `db/schema.sql` → **Run**.
   (Project yang sudah pakai skema lama satu-pintu-admin → jalankan `db/migrasi2.sql`.)
3. **Authentication → Providers → Email** → matikan *Confirm email*.
4. Buat akun Kepegawaian pertama — ikuti komentar di bagian bawah `db/schema.sql`.
   Akun pegawai/Kabid/Kadis berikutnya didaftarkan dari Portal Kepegawaian.

### 2. Hubungkan frontend
Edit `assets/config.js`:
```js
window.CUTI_CONFIG = {
  SUPABASE_URL: "https://xxxx.supabase.co",   // Settings → API → Project URL
  SUPABASE_ANON_KEY: "eyJ...",                // Settings → API → anon public
};
```

### 3. Deploy
Situs statis — deploy folder ini apa adanya.
- **Vercel:** `vercel.com/new` → import repo → Framework **Other** → Deploy.
- **Lokal:** `python -m http.server 5177` lalu buka `http://127.0.0.1:5177`.

## Struktur

| Berkas | Isi |
|---|---|
| `index.html` | Halaman masuk (tanpa pendaftaran mandiri) |
| `pegawai.html` | Portal pegawai — beranda, ajukan cuti, riwayat, profil |
| `admin.html` | Portal verifikasi — dipakai Kabid, Kadis, dan Kepegawaian (tampilan menyesuaikan peran) |
| `assets/db.js` | Lapisan data Supabase |
| `assets/surat.js` | Pembangun dokumen A4 + cetak |
| `db/schema.sql` | Tabel, Row Level Security, RPC, bucket storage (skema terbaru) |
| `db/migrasi.sql` | Migrasi 1 — template surat, TTD per pejabat, cap, posisi TTD/cap, TTD pegawai |
| `db/migrasi2.sql` | Migrasi 2 — alur 3 tahap Kabid/Kadis/Kepegawaian + hapus pendaftaran mandiri |
| `db/migrasi3.sql` | Migrasi 3 — 6 role (+Sekda, Bupati), 3 jalur persetujuan, unggah PDF ber-TTE tiap tahap, riwayat status, status Selesai (SIMPEG) |

## Template surat

Seluruh teks tetap surat (kepala surat, judul, tujuan, kalimat penutup,
judul bagian I–VIII, catatan kaki, logo) diedit admin di **Pengaturan →
Template Surat** — tersimpan di `pengaturan.template` (JSONB), bukan hardcode.
Kolom yang dikosongkan memakai teks bawaan.

Saat surat **disetujui**, template + pejabat + TTD/cap disalin ke
`pengajuan.template_snapshot`. Jadi kalau template diubah kemudian, surat yang
sudah terbit tetap tercetak sama; hanya draf/menunggu yang ikut versi terbaru.

## Keamanan
- `anon key` aman di frontend — akses dibatasi Row Level Security per peran.
- Pegawai hanya melihat/mengubah pengajuannya sendiri.
- Tidak ada pendaftaran mandiri — hanya peran **Kepegawaian** yang dapat membuat akun baru
  (pakai client Supabase terpisah tanpa sesi tersimpan, supaya sesi Kepegawaian yang sedang
  login tidak tergantikan oleh akun baru yang dibuat).
- Kabid meminta revisi/menolak/meneruskan ke Kadis; Kadis menolak/meneruskan ke Kepegawaian;
  hanya Kepegawaian yang dapat mengubah pengaturan & menerbitkan nomor surat.
- Penerbitan nomor surat berjalan atomik lewat fungsi `terbitkan_cuti`, dan hanya bisa
  dijalankan atas pengajuan berstatus **Diteruskan ke Kepegawaian**.
