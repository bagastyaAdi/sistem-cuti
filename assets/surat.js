/* Pembangun dokumen cuti (F4) + cetak.
   Seluruh teks tetap surat diambil dari "template" yang bisa diedit admin
   (tersimpan di pengaturan.template). Bila sebuah field kosong -> pakai bawaan.
   Surat yang SUDAH disetujui memakai snapshot template saat penerbitan
   (pengajuan.template_snapshot) sehingga cetak ulang selalu sama walau
   template kemudian diubah. */
(function () {
  "use strict";
  var esc = DB.esc, fmtID = DB.fmtID, hari = DB.hariCuti, S = DB.STATUS;

  var DEFAULT_TPL = {
    kop_baris: ["PEMERINTAH KABUPATEN BADUNG", "DINAS KOMUNIKASI DAN INFORMATIKA"],
    kop_sub: [
      "PUSAT PEMERINTAHAN KABUPATEN BADUNG “MANGUPRAJA MANDALA”",
      "Jl. Raya Sempidi, Kel. Sempidi, Kec. Mengwi, Kab. Badung – Bali",
      "Telp. (0361) 419888, (0361) 9066229, Kode Pos 80351 · Email: diskominfo@badungkab.go.id",
    ],
    logo_url: "",
    judul: "FORMULIR PERMINTAAN DAN PEMBERIAN CUTI",
    ditujukan: "Yth. Kepala Dinas Komunikasi dan Informatika",
    kota: "Mangupura",
    penutup_pemohon: "Hormat Saya,",
    catatan_kaki: "",
    // Label 6 jenis cuti (bagian II & V). Urutan tetap — hanya teksnya bisa diubah admin.
    jenis: ["Cuti Tahunan", "Cuti Besar", "Cuti Sakit", "Cuti Melahirkan", "Cuti Karena Alasan Penting", "Cuti di Luar Tanggungan Negara"],
    // Label 4 kolom keputusan (bagian VII & VIII).
    keputusan: ["DISETUJUI", "PERUBAHAN", "DITANGGUHKAN", "TIDAK DISETUJUI"],
    sec: {
      "1": "I. DATA PEGAWAI",
      "2": "II. JENIS CUTI YANG DIAMBIL",
      "3": "III. ALASAN CUTI",
      "4": "IV. LAMANYA CUTI",
      "5": "V. CATATAN CUTI",
      "6": "VI. ALAMAT SELAMA MENJALANKAN CUTI",
      "7": "VII. PERTIMBANGAN ATASAN LANGSUNG",
      "8": "VIII. KEPUTUSAN PEJABAT YANG BERWENANG MEMBERIKAN CUTI",
    },
  };

  function mergeTpl(t) {
    t = t || {};
    var o = JSON.parse(JSON.stringify(DEFAULT_TPL));
    Object.keys(DEFAULT_TPL).forEach(function (k) {
      if (k === "sec" || k === "jenis" || k === "keputusan") return;
      if (t[k] != null && !(Array.isArray(t[k]) && t[k].length === 0) && t[k] !== "") o[k] = t[k];
    });
    o.sec = Object.assign({}, DEFAULT_TPL.sec, t.sec || {});
    var fillArr = function (def, got) {
      return def.map(function (d, i) { var v = (got || [])[i]; return (v != null && v !== "") ? v : d; });
    };
    o.jenis = fillArr(DEFAULT_TPL.jenis, t.jenis);
    o.keputusan = fillArr(DEFAULT_TPL.keputusan, t.keputusan);
    return o;
  }

  // Ambil konfigurasi efektif: snapshot (kalau surat sudah terbit) atau pengaturan live.
  function effectiveCfg(p, s) {
    if (p.template_snapshot && p.template_snapshot.template) return p.template_snapshot;
    s = s || {};
    return {
      template: s.template, pejabat_kepala: s.pejabat_kepala, pejabat_atasan: s.pejabat_atasan,
      pejabat_sekda: s.pejabat_sekda, pejabat_bupati: s.pejabat_bupati,
      ttd_path: s.ttd_path, ttd_atasan_path: s.ttd_atasan_path, cap_path: s.cap_path,
      ttd_sekda_path: s.ttd_sekda_path, ttd_bupati_path: s.ttd_bupati_path,
      legal_pos: s.legal_pos, show_legal: s.show_legal,
    };
  }

  function chk(on) { return on ? '<span class="chk">&#10003;</span>' : ""; }

  function catatanStatus(p) {
    if (p.status === S.SELESAI) return "Selesai &mdash; nomor diterbitkan " + fmtID(p.tgl_surat) + " dan data telah diinput ke SIMPEG oleh Kepegawaian.";
    if (p.status === S.SETUJU) return "Nomor surat diterbitkan oleh Kepegawaian pada " + fmtID(p.tgl_surat) + ".";
    if (p.status === S.TOLAK || p.status === S.REVISI) return esc(p.status) + " &mdash; " + esc(p.catatan_revisi || "");
    if (p.status) return esc(p.status) + ". Nomor surat terbit otomatis setelah seluruh persetujuan diperoleh.";
    return "Draf.";
  }

  // p = row pengajuan (dengan p.pemohon); s = row pengaturan (live). preview: paksa template tertentu.
  function suratHTML(p, s, previewTpl) {
    var cfg = previewTpl
      ? { template: previewTpl, pejabat_kepala: (s || {}).pejabat_kepala, pejabat_atasan: (s || {}).pejabat_atasan,
          pejabat_sekda: (s || {}).pejabat_sekda, pejabat_bupati: (s || {}).pejabat_bupati,
          ttd_path: (s || {}).ttd_path, ttd_atasan_path: (s || {}).ttd_atasan_path, cap_path: (s || {}).cap_path,
          ttd_sekda_path: (s || {}).ttd_sekda_path, ttd_bupati_path: (s || {}).ttd_bupati_path,
          legal_pos: (s || {}).legal_pos, show_legal: (s || {}).show_legal }
      : effectiveCfg(p, s);
    var T = mergeTpl(cfg.template);
    var m = p.pemohon || {};
    var pk = cfg.pejabat_kepala || {}, pa = cfg.pejabat_atasan || {};
    // Bagian VII (atasan langsung) & VIII (pejabat berwenang) mengikuti jalur pemohon:
    // pegawai: Kabid & Kadis; kabid: Kadis & Kadis; kadis: Sekda & Bupati.
    var dec = function (k) { var v = p[k + "_keputusan"]; return v === "Disetujui" ? "ok" : (v === "Ditolak" || v === "Revisi") ? "no" : ""; };
    var jalur = p.jalur || "pegawai";
    if (jalur === "kadis") { pa = cfg.pejabat_sekda || {}; pk = cfg.pejabat_bupati || {}; }
    else if (jalur === "kabid") { pa = pk; }
    var decKabid = dec(jalur === "kadis" ? "sekda" : jalur === "kabid" ? "kadis" : "kabid");
    var decKadis = dec(jalur === "kadis" ? "bupati" : "kadis");
    var ttdVII = jalur === "kadis" ? cfg.ttd_sekda_path : jalur === "kabid" ? cfg.ttd_path : cfg.ttd_atasan_path;
    var ttdVIII = jalur === "kadis" ? cfg.ttd_bupati_path : cfg.ttd_path;
    // Barcode TTE diambil dari profil pejabat yang menyetujui (dicatat di riwayat saat setuju).
    // Pengajuan lama tanpa catatan itu tetap memakai gambar dari Pengaturan.
    function penyetuju(role) {
      var h = (p.riwayat || []).filter(function (x) { return x.role === role && x.ttd && /^Disetujui/.test(x.aksi || ""); }).pop();
      return h || null;
    }
    var roleVII = jalur === "kadis" ? "sekda" : jalur === "kabid" ? "kadis" : "kabid";
    var roleVIII = jalur === "kadis" ? "bupati" : "kadis";
    var sVII = penyetuju(roleVII), sVIII = penyetuju(roleVIII);
    if (sVII) { ttdVII = sVII.ttd; pa = { jabatan: pa.jabatan || sVII.jabatan, nama: sVII.oleh, nip: sVII.nip }; }
    if (sVIII) { ttdVIII = sVIII.ttd; pk = { jabatan: pk.jabatan || sVIII.jabatan, nama: sVIII.oleh, nip: sVIII.nip }; }
    var legalKabid = decKabid === "ok" && cfg.show_legal !== false;
    var legalKadis = decKadis === "ok" && cfg.show_legal !== false;
    var J = function (k) { return p.jenis === k; };
    var logo = T.logo_url || "logo-badung.png";

    var kop = '<div class="kop"><div style="width:74px"><img src="' + esc(logo) + '" alt="" style="width:100%"></div><div class="l">'
      + T.kop_baris.map(function (b) { return '<div class="b" style="font-size:15px">' + esc(b) + "</div>"; }).join("")
      + T.kop_sub.map(function (b) { return '<div style="font-size:10.5px">' + esc(b) + "</div>"; }).join("")
      + "</div></div>";

    var JKEY = ["Tahunan", "Besar", "Sakit", "Melahirkan", "Karena Alasan Penting", "Di Luar Tanggungan Negara"];
    var JL = T.jenis;
    function jcell(i) { return "<td>" + (i + 1) + ". " + esc(JL[i]) + '</td><td class="ctr">' + chk(J(JKEY[i])) + "</td>"; }
    var jenisRows =
      "<tr>" + jcell(0) + jcell(1) + "</tr>"
      + "<tr>" + jcell(2) + jcell(3) + "</tr>"
      + "<tr>" + jcell(4) + jcell(5) + "</tr>";

    // Bagian VII/VIII: baris label + baris centang (kolom 1-3), kolom 4 = sel TTD
    // memanjang ke bawah (rowspan). Sisi kiri di bawah centang dibiarkan terbuka
    // tanpa garis dalam — persis form asli.
    var K = T.keputusan;
    function keputusanRows(tinggi, sigHTML, dec) {
      return '<tr><td class="ctr b" style="width:16%">' + esc(K[0]) + '</td><td class="ctr b" style="width:20%">' + esc(K[1]) + "</td>"
        + '<td class="ctr b" style="width:22%">' + esc(K[2]) + '</td><td class="ctr b">' + esc(K[3]) + "</td></tr>"
        + '<tr><td class="ctr" style="height:24px">' + chk(dec === "ok") + '</td><td></td><td></td>'
        + '<td rowspan="2" class="sig" style="height:' + tinggi + 'px;position:relative">'
        + (chk(dec === "no") ? '<div class="ctr">' + chk(dec === "no") + "</div>" : "") + sigHTML + "</td></tr>"
        + '<tr><td colspan="3" class="nbt"></td></tr>';
    }

    // ttd = gambar tanda tangan pejabat ini; withCap = tempel cap dinas (hanya Kepala Dinas / bagian VIII);
    // key = slot posisi ('dinas' | 'bidang') untuk offset yang diatur admin (cfg.legal_pos)
    var POS = cfg.legal_pos || {};
    function pos(o, dx, dy, dw) {
      o = o || {};
      return "left:" + (o.x != null ? o.x : dx) + "px;top:" + (o.y != null ? o.y : dy) + "px;width:" + (o.w || dw) + "px";
    }
    // Blok tanda tangan pejabat: rata di sisi kanan bagian, teks di tengah blok.
    // Sisi kiri bagian dibiarkan kosong tanpa garis (seperti form asli).
    function sigArea(pej, tinggi, ttd, withCap, key, legalOn) {
      var stamp = "";
      if (legalOn) {
        // TTD dulu, cap di atasnya (semi-transparan) — persis surat asli.
        if (ttd) stamp += '<img alt="TTD" src="' + esc(ttd) + '" style="position:absolute;z-index:1;' + pos(POS[key], 40, 4, 150) + '">';
        if (withCap && cfg.cap_path) stamp += '<img alt="Cap" src="' + esc(cfg.cap_path) + '" style="position:absolute;z-index:2;opacity:.8;' + pos(POS.cap, -46, 0, 120) + '">';
      }
      var gap = legalOn ? '<div style="position:relative;height:' + (tinggi - 34) + 'px">' + stamp + "</div>" : "<br><br><br>";
      return '<div class="ttdblok">' + esc(pej.jabatan || "") + ",<br>" + gap
        + '<span class="ttdnama">(' + esc(pej.nama || "..............................") + ")</span><br>NIP. " + esc(pej.nip || "..............................")
        + "</div>";
    }

    // Tanda tangan pemohon (bagian VI). Gambar MELAYANG (position:absolute) —
    // geser/ukuran diatur pegawai (m.ttd_pos = {w,x,y}) tanpa menggeser teks nama & NIP.
    function ttdPemohon(m) {
      if (!m.ttd_path) return '<div style="height:46px"></div>';
      var q = m.ttd_pos || {};
      var img = '<img alt="Tanda tangan pemohon" src="' + esc(m.ttd_path)
        + '" style="position:absolute;width:' + (q.w || 150) + "px;left:calc(50% - " + ((q.w || 150) / 2) + "px + " + (q.x != null ? q.x : 0) + "px);top:" + (q.y != null ? q.y : 2) + 'px">';
      return '<div style="position:relative;height:46px">' + img + "</div>";
    }

    // Barcode TTE Bagian Kepegawaian — tampil setelah nomor surat diterbitkan.
    // Diambil dari profil Kepegawaian yang menerbitkan, disimpan di snapshot (legal_pos.kepeg_*).
    var LP = cfg.legal_pos || {}, kepegUrl = LP.kepeg_url;
    var kepegBlok = (kepegUrl && p.nomor && cfg.show_legal !== false)
      ? '<div style="display:flex;justify-content:flex-end;margin-top:8px"><div class="ctr" style="width:240px;font-size:12px">'
        + 'Bagian Kepegawaian,<br><img alt="Barcode TTE Kepegawaian" src="' + esc(kepegUrl) + '" style="height:72px;margin:4px 0">'
        + (LP.kepeg_nama ? '<br>(' + esc(LP.kepeg_nama) + ')' + (LP.kepeg_nip ? '<br>NIP. ' + esc(LP.kepeg_nip) : '') : '')
        + '</div></div>'
      : "";

    var fileIco ='<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" style="vertical-align:-2px;margin-right:3px"><path d="M8 3h6l5 5v11a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M14 3v5h5"/></svg>';
    var dok = (p.dokumen && p.dokumen.length)
      ? "<br><br>Dokumen pendukung: " + p.dokumen.map(function (d) {
          var url = d.path && DB.docUrl ? DB.docUrl(d.path) : (d.url || "");
          var nm = esc(d.name || d.path || "berkas");
          return url
            ? '<a class="doklink" href="' + esc(url) + '" target="_blank" rel="noopener">' + fileIco + nm + "</a>"
            : fileIco + nm;
        }).join(", ")
      : "";

    return '<div class="paper">'
      + kop
      + '<div class="alamat">'
      +   esc(T.kota) + ", " + (p.tgl_ajukan ? fmtID(p.tgl_ajukan) : "........................") + "<br>"
      +   "Kepada<br>"
      +   esc(T.ditujukan) + "<br>"
      +   '<span class="di">di-<br><span class="tmp">' + esc(T.kota) + "</span></span>"
      + "</div>"
      + '<div class="ctr b" style="text-decoration:underline;font-size:14px">' + esc(T.judul) + "</div>"
      + '<div class="ctr" style="margin-bottom:10px">Nomor : ' + esc(p.nomor || ".................../Diskominfo") + "</div>"

      + '<table class="sec"><tr><td colspan="4" class="st">' + esc(T.sec["1"]) + "</td></tr>"
      + '<tr><td style="width:22%">Nama</td><td style="width:38%">' + esc(m.nama) + '</td><td style="width:15%">NIP</td><td class="tnum">' + esc(m.nip) + "</td></tr>"
      + "<tr><td>Jabatan</td><td>" + esc(m.jabatan) + "</td><td>Masa Kerja</td><td>" + esc(m.masa_kerja || "-") + "</td></tr>"
      + '<tr><td>Unit Kerja</td><td colspan="3">' + esc(m.unit) + "</td></tr></table>"

      + '<table class="sec"><tr><td colspan="4" class="st">' + esc(T.sec["2"]) + "</td></tr>" + jenisRows + "</table>"

      + '<table class="sec"><tr><td class="st">' + esc(T.sec["3"]) + "</td></tr><tr><td>" + esc(p.alasan) + "</td></tr></table>"

      + '<table class="sec"><tr><td colspan="4" class="st">' + esc(T.sec["4"]) + "</td></tr>"
      + '<tr><td style="width:12%">Selama</td><td style="width:20%">' + hari(p.mulai, p.selesai) + " (hari)</td>"
      + '<td style="width:16%">Mulai Tanggal</td><td>' + fmtID(p.mulai) + " s/d " + fmtID(p.selesai) + "</td></tr></table>"

      // Bagian V: kiri = rincian Cuti Tahunan (Tahun/Sisa/Keterangan untuk N-2, N-1, N);
      // kanan = jenis cuti 2-6 dengan kolom jumlah. 6 kolom, 5 baris sejajar kiri-kanan.
      + '<table class="sec"><tr><td colspan="6" class="st">' + esc(T.sec["5"]) + "</td></tr>"
      + '<tr><td colspan="3" style="width:46%">1. ' + esc(JL[0]) + '</td>'
      + '<td colspan="2">2. ' + esc(JL[1]) + '</td><td class="tnum" style="width:8%">0</td></tr>'
      + '<tr><td class="ctr" style="width:11%">Tahun</td><td class="ctr" style="width:11%">Sisa</td><td class="ctr" style="width:24%">Keterangan</td>'
      + '<td colspan="2">3. ' + esc(JL[2]) + '</td><td class="tnum">0</td></tr>'
      + '<tr><td class="ctr">N-2</td><td class="ctr tnum">0</td><td></td>'
      + '<td colspan="2">4. ' + esc(JL[3]) + '</td><td class="tnum">0</td></tr>'
      + '<tr><td class="ctr">N-1</td><td class="ctr tnum">0</td><td></td>'
      + '<td colspan="2">5. ' + esc(JL[4]) + '</td><td class="tnum">0</td></tr>'
      + '<tr><td class="ctr">N</td><td class="ctr tnum">' + esc(p.sisa_n) + '</td><td></td>'
      + '<td colspan="2">6. ' + esc(JL[5]) + '</td><td class="tnum">0</td></tr></table>'

      + '<table class="sec"><tr><td colspan="2" class="st">' + esc(T.sec["6"]) + "</td></tr>"
      + '<tr><td style="width:70%">' + esc(p.alamat || "(sesuai alamat domisili pada data kepegawaian)") + dok + "</td>"
      + '<td class="ctr">No. HP / TELP<br>' + esc(p.telp) + "<br><br>" + esc(T.penutup_pemohon) + "<br>"
      + ttdPemohon(m) + "(" + esc(m.nama) + ")<br>NIP. " + esc(m.nip) + "</td></tr></table>"

      + '<table class="sec"><tr><td colspan="4" class="st">' + esc(T.sec["7"]) + "</td></tr>"
      + keputusanRows(132, decKabid ? sigArea(pa, 100, ttdVII, false, "bidang", legalKabid) : "", decKabid) + "</table>"

      // Jalur Kabid: cukup persetujuan Kadis di bagian VII — bagian VIII tidak dipakai.
      + (jalur === "kabid" ? "" :
        '<table class="sec"><tr><td colspan="4" class="st">' + esc(T.sec["8"]) + "</td></tr>"
        + keputusanRows(140, decKadis ? sigArea(pk, 108, ttdVIII, jalur !== "kadis", "dinas", legalKadis) : "", decKadis) + "</table>")

      + kepegBlok

      + (T.catatan_kaki ? '<div style="margin-top:8px;font-size:11px">' + esc(T.catatan_kaki) + "</div>" : "")
      + '<div style="margin-top:8px;font-size:11px;color:#555">' + catatanStatus(p) + "</div>"
      + "</div>";
  }

  function cetak() { window.print(); }

  // Surat SELALU tata letak F4 penuh (lebar 813px) — tak pernah reflow/responsif.
  // Di layar sempit seluruh halaman diperkecil (transform: scale) supaya utuh &
  // proporsi F4 terjaga; pengguna bisa cubit-zoom untuk perbesar. Saat cetak,
  // transform di-reset (@media print) → kembali F4 penuh.
  function fit() {
    var pa = document.getElementById("printArea");
    var paper = pa && pa.querySelector(".paper");
    if (!paper) return;
    paper.style.transform = "none";
    paper.style.transformOrigin = "top left";
    var avail = pa.clientWidth;
    var natural = paper.offsetWidth || 820;
    var scale = Math.min(1, avail / natural);
    if (scale >= 0.999) { pa.style.height = ""; return; }
    paper.style.transform = "scale(" + scale + ")";
    pa.style.height = (paper.offsetHeight * scale) + "px";
  }
  var _t;
  window.addEventListener("resize", function () { clearTimeout(_t); _t = setTimeout(fit, 120); });

  function render(html) {
    var pa = document.getElementById("printArea");
    if (!pa) return;
    pa.style.height = "";
    pa.innerHTML = html;
    requestAnimationFrame(function () { requestAnimationFrame(fit); });
  }

  window.SURAT = { html: suratHTML, render: render, fit: fit, cetak: cetak, DEFAULT_TPL: DEFAULT_TPL, mergeTpl: mergeTpl };
})();
