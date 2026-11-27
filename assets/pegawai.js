(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var S = DB.STATUS, esc = DB.esc, fmtID = DB.fmtID, hari = DB.hariCuti;

  if (!DB.configured) { document.body.innerHTML = '<div class="wrap"><p class="alert alert-bad">Server belum dikonfigurasi. Isi assets/config.js.</p></div>'; return; }

  var me = null, pengaturan = null, rows = [], editId = null, draft = null;

  // ---- tema: default ikut tema HP, tombol untuk memaksa terang/gelap ----
  (function () {
    var root = document.documentElement;
    var sysDark = function () { return matchMedia("(prefers-color-scheme: dark)").matches; };
    var effDark = function () { return root.dataset.theme ? root.dataset.theme === "dark" : sysDark(); };
    var paint = function () { $("themeIco").innerHTML = effDark() ? "&#9789;" : "&#9788;"; };
    var t = null; try { t = localStorage.getItem("cuti-theme"); } catch (e) {}
    if (t) root.dataset.theme = t;
    paint();
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", paint);
    $("btnTheme").onclick = function () {
      var next = effDark() ? "light" : "dark";
      root.dataset.theme = next;
      try { localStorage.setItem("cuti-theme", next); } catch (e) {}
      paint();
    };
  })();

  $("btnLogout").onclick = async function () { await DB.logout(); location.replace("index.html"); };

  // ---- tabs ----
  function tab(name) {
    document.querySelectorAll("[data-pane]").forEach(function (s) { s.hidden = s.dataset.pane !== name; });
    document.querySelectorAll("[data-tab]").forEach(function (a) { a.classList.toggle("active", a.dataset.tab === name); });
    if (name === "ajukan" && !editId) resetForm();
    if (name === "ajukan") $("ttdReminder").hidden = !me || !!me.ttd_path;
  }
  function sb(open) { $("sidebar").classList.toggle("open", open); $("sbBackdrop").classList.toggle("open", open); }
  document.querySelectorAll("[data-tab]").forEach(function (a) {
    a.addEventListener("click", function () { if (a.dataset.tab !== "ajukan") editId = null; tab(a.dataset.tab); sb(false); });
  });
  $("sbToggle").onclick = function () { sb(!$("sidebar").classList.contains("open")); };
  $("sbBackdrop").onclick = function () { sb(false); };
  $("btnAjukan1").onclick = function () { editId = null; tab("ajukan"); };
  $("btnAjukan2").onclick = function () { editId = null; tab("ajukan"); };

  // ---- init ----
  (async function init() {
    me = await DB.currentProfile();
    if (!me) { location.replace("index.html"); return; }
    if (!DB.AWAL[me.role]) { location.replace("admin.html"); return; }
    if (me.role !== "pegawai") { // Kabid/Kadis: portal cuti pribadi + tautan ke portal persetujuan
      var nav = document.querySelector('#sidebar [data-tab="beranda"]').parentNode;
      var a = document.createElement("a"); a.href = "admin.html"; a.textContent = "Portal Persetujuan"; nav.appendChild(a);
    }
    try { pengaturan = await DB.getPengaturan(); } catch (e) { pengaturan = {}; }

    $("avatar").textContent = DB.initials(me.nama);
    $("hiMeta").textContent = "Halo, " + me.nama + " · " + me.jabatan;
    fillProfil();
    await reload();
    $("loading").hidden = true;
    tab("beranda");
  })();

  async function reload() {
    rows = await DB.pengajuanSaya();
    renderRecent(); renderRiwayat(); renderStats();
  }

  function renderStats() {
    var proses = rows.filter(function (r) { return DB.dalamProses(r.status); }).length;
    var selesai = rows.filter(function (r) { return r.status === S.SETUJU || r.status === S.SELESAI; }).length;
    var revisi = rows.filter(function (r) { return r.status === S.REVISI; }).length;
    var pakai = rows.filter(function (r) { return (r.status === S.SETUJU || r.status === S.SELESAI) && r.jenis === "Tahunan"; })
      .reduce(function (s, r) { return s + hari(r.mulai, r.selesai); }, 0);
    $("stProses").textContent = proses;
    $("stSelesai").textContent = selesai;
    $("stRevisi").textContent = revisi;
    $("stSisa").textContent = Math.max(0, 12 - pakai);
  }

  function renderRecent() {
    var el = $("recent");
    if (!rows.length) { el.innerHTML = '<div class="item m">Belum ada aktivitas.</div>'; return; }
    el.innerHTML = rows.slice(0, 5).map(function (r) {
      return '<div class="item"><div class="spread"><span class="t">Cuti ' + esc(r.jenis) + ' · ' + hari(r.mulai, r.selesai) + ' hari</span>' + DB.badge(r.status) + '</div>'
        + '<div class="m">Diajukan ' + fmtID(r.tgl_ajukan) + (r.nomor ? ' · ' + esc(r.nomor) : '') + '</div></div>';
    }).join("");
  }

  function renderRiwayat() {
    var el = $("riwayat");
    $("riwayatEmpty").hidden = rows.length > 0;
    el.innerHTML = rows.map(function (r) {
      var act = '<button class="btn btn-ghost btn-sm" data-act="lihat" data-id="' + r.id + '">Lihat</button>';
      if (r.status === S.SETUJU || r.status === S.SELESAI) act += ' <button class="btn btn-primary btn-sm" data-act="pdf" data-id="' + r.id + '">Unduh PDF</button>';
      var tte = DB.tteTerakhir(r);
      if (tte) act += ' <a class="btn btn-ghost btn-sm" target="_blank" rel="noopener" href="' + DB.docUrl(tte.path) + '">PDF ber-TTE terakhir</a>';
      if (r.status === S.REVISI) act += ' <button class="btn btn-danger btn-sm" data-act="perbaiki" data-id="' + r.id + '">Perbaiki</button>';
      return '<div class="item">'
        + '<div class="spread"><span class="t">Cuti ' + esc(r.jenis) + '</span>' + DB.badge(r.status) + '</div>'
        + '<div class="m">' + fmtID(r.mulai) + ' – ' + fmtID(r.selesai) + ' (' + hari(r.mulai, r.selesai) + ' hari) · diajukan ' + fmtID(r.tgl_ajukan) + '</div>'
        + (r.nomor ? '<div class="m">Nomor: ' + esc(r.nomor) + '</div>' : '')
        + ((r.status === S.REVISI || r.status === S.TOLAK) && r.catatan_revisi ? '<div class="m" style="color:var(--text)">Keterangan: ' + esc(r.catatan_revisi) + '</div>' : '')
        + '<div class="row" style="margin-top:6px">' + act + '</div></div>';
    }).join("");
  }

  $("riwayat").addEventListener("click", function (e) {
    var b = e.target.closest("button[data-act]"); if (!b) return;
    var r = rows.find(function (x) { return x.id === b.dataset.id; }); if (!r) return;
    if (b.dataset.act === "perbaiki") { editId = r.id; fillForm(r); tab("ajukan"); return; }
    openLetter(r, b.dataset.act === "pdf");
  });

  // ---- form cuti ----
  function fillProfil() {
    $("fNip").value = me.nip; $("fNama").value = me.nama; $("fJab").value = me.jabatan; $("fUnit").value = me.unit;
    $("pNip").value = me.nip; $("pNama").value = me.nama; $("pJab").value = me.jabatan;
    $("pUnit").value = me.unit; $("pHp").value = me.hp; $("pMasa").value = me.masa_kerja || "";
    $("pTtdPrev").innerHTML = me.ttd_path
      ? '<img src="' + esc(me.ttd_path) + '" style="max-height:64px">'
      : "belum ada";
    writeTtdPos(me.ttd_pos); ttdLive();
  }

  // ---- atur ukuran/posisi TTD pemohon (bagian VI) ----
  var TTD_DEF = { w: 150, x: 0, y: 2 };
  function readTtdPos() {
    var v = {};
    document.querySelectorAll("#pTtdAtur .posrow input[type=range]").forEach(function (r) { v[r.dataset.ax] = +r.value; });
    return v;
  }
  function writeTtdPos(p) {
    p = p || {};
    document.querySelectorAll("#pTtdAtur .posrow input[type=range]").forEach(function (r) {
      var a = r.dataset.ax; r.value = p[a] != null ? p[a] : TTD_DEF[a];
    });
  }
  function ttdLive() {
    if (!me.ttd_path) { $("pTtdAtur").hidden = true; return; }
    $("pTtdAtur").hidden = false;
    var q = readTtdPos();
    var w = q.w || 150;
    $("pTtdLive").innerHTML = '<div style="color:#111;font-family:\'Times New Roman\',Georgia,serif;font-size:13px;text-align:center;width:62%;margin-left:auto;line-height:1.4">'
      + "Hormat Saya,"
      + '<div style="position:relative;height:46px">'
      + '<img src="' + esc(me.ttd_path) + '" style="position:absolute;width:' + w + "px;left:calc(50% - " + (w / 2) + "px + " + (q.x != null ? q.x : 0) + "px);top:" + (q.y != null ? q.y : 2) + 'px">'
      + "</div>"
      + "(" + esc(me.nama) + ")<br>NIP. " + esc(me.nip) + "</div>";
  }
  document.querySelectorAll("#pTtdAtur .posrow input[type=range]").forEach(function (r) {
    r.addEventListener("input", ttdLive);
  });
  $("pTtdFile").addEventListener("change", function () {
    var f = this.files[0]; if (!f) return;
    this.value = "";
    CROP.open(f, saveTtd);
  });
  async function saveTtd(f) {
    if (f.size > 1.5 * 1024 * 1024) { alert("Ukuran gambar melebihi 1,5 MB. Potong lebih kecil."); return; }
    $("pTtdPrev").innerHTML = '<span class="muted">mengunggah…</span>';
    try {
      var url = await DB.uploadTtdPegawai(me.id, f);
      var r = await DB.updateProfil(me.id, { ttd_path: url });
      if (r.error) throw new Error(r.error.message);
      me.ttd_path = url;
      $("pTtdPrev").innerHTML = '<img src="' + esc(url) + '" style="max-height:64px">';
      ttdLive();
    } catch (ex) { alert("Gagal: " + ex.message); $("pTtdPrev").innerHTML = "belum ada"; }
  }
  $("pTtdClear").onclick = async function () {
    var r = await DB.updateProfil(me.id, { ttd_path: "", ttd_pos: {} });
    if (r.error) return alert("Gagal: " + r.error.message);
    me.ttd_path = ""; me.ttd_pos = {}; $("pTtdPrev").innerHTML = "belum ada"; ttdLive();
  };
  function resetForm() {
    $("formCuti").reset();
    $("fNip").value = me.nip; $("fNama").value = me.nama; $("fJab").value = me.jabatan; $("fUnit").value = me.unit;
    $("fTelp").value = me.hp;
    $("fMulai").value = DB.addDays(DB.todayISO(), 10);
    $("fSelesai").value = DB.addDays(DB.todayISO(), 12);
    $("fAlasan").value = "";
    updHari(); $("dokList").innerHTML = ""; $("cutiErr").hidden = true;
    $("revBanner").hidden = true; $("ajukanTitle").textContent = "Formulir Permohonan Cuti";
  }
  function fillForm(r) {
    $("fNip").value = r.pemohon.nip; $("fNama").value = r.pemohon.nama;
    $("fJab").value = r.pemohon.jabatan; $("fUnit").value = r.pemohon.unit;
    $("fTelp").value = r.telp; $("fJenis").value = r.jenis;
    $("fMulai").value = r.mulai; $("fSelesai").value = r.selesai;
    $("fAlasan").value = r.alasan; $("fAlamat").value = r.alamat || "";
    updHari(); $("dokList").innerHTML = ""; $("cutiErr").hidden = true;
    $("ajukanTitle").textContent = "Perbaikan Permohonan Cuti";
    if (r.catatan_revisi) { $("revBanner").textContent = "Keterangan revisi dari pejabat: " + r.catatan_revisi; $("revBanner").hidden = false; }
  }
  function updHari() {
    var a = $("fMulai").value, b = $("fSelesai").value;
    $("fHari").value = (a && b) ? (hari(a, b) + " hari") : "—";
  }
  $("fMulai").addEventListener("change", updHari);
  $("fSelesai").addEventListener("change", updHari);
  $("fDok").addEventListener("change", function () {
    $("dokList").innerHTML = Array.prototype.map.call(this.files, function (f) {
      return "<li>" + esc(f.name) + " (" + Math.ceil(f.size / 1024) + " KB)</li>";
    }).join("");
  });

  $("formCuti").addEventListener("submit", async function (e) {
    e.preventDefault();
    var err = $("cutiErr"); err.hidden = true;
    var mulai = $("fMulai").value, selesai = $("fSelesai").value;
    if (!$("fTelp").value.trim()) return fail("Nomor HP wajib diisi.");
    if (!$("fAlasan").value.trim()) return fail("Alasan cuti wajib diisi.");
    if (hari(mulai, selesai) <= 0) return fail("Tanggal selesai harus sama atau setelah tanggal mulai.");
    for (var i = 0; i < $("fDok").files.length; i++) if ($("fDok").files[i].size > 5 * 1024 * 1024) return fail("Berkas \"" + $("fDok").files[i].name + "\" melebihi 5 MB.");

    var btn = e.target.querySelector("button"); btn.disabled = true; btn.textContent = "Mengunggah…";
    try {
      var docs = [];
      for (var j = 0; j < $("fDok").files.length; j++) docs.push(await DB.uploadDokumen(me.id, $("fDok").files[j]));
      draft = {
        edit: editId, jenis: $("fJenis").value, alasan: $("fAlasan").value,
        mulai: mulai, selesai: selesai, alamat: $("fAlamat").value, telp: $("fTelp").value,
        sisa_n: 12 - rows.filter(function (r) { return (r.status === S.SETUJU || r.status === S.SELESAI) && r.jenis === "Tahunan"; }).reduce(function (s, r) { return s + hari(r.mulai, r.selesai); }, 0),
        dokumen: docs,
        pemohon: { nip: me.nip, nama: me.nama, jabatan: me.jabatan, unit: me.unit, masa_kerja: me.masa_kerja, ttd_path: me.ttd_path, ttd_pos: me.ttd_pos },
        tgl_ajukan: editId ? (rows.find(function (r) { return r.id === editId; }) || {}).tgl_ajukan : DB.todayISO(),
        status: DB.AWAL[me.role], jalur: me.role, nomor: "", tgl_surat: null,
      };
      openLetter(draft, false, true);
    } catch (ex) { fail("Gagal mengunggah dokumen: " + ex.message); }
    btn.disabled = false; btn.textContent = "Preview Surat";

    function fail(m) { err.textContent = m; err.hidden = false; }
  });

  // ---- letter modal ----
  function openLetter(row, canPrint, isPreview) {
    SURAT.render(SURAT.html(row, pengaturan));
    $("modalTitle").textContent = isPreview ? "Preview Surat" : "Formulir Permohonan Cuti";
    var act = $("modalActions"); act.innerHTML = "";
    if (isPreview) {
      // Alur TTE: 1) unduh surat sebagai PDF, 2) TTE mandiri di layanan TTE instansi,
      // 3) unggah kembali PDF ber-TTE, 4) ajukan.
      mk("1. Unduh PDF", "btn-ghost", SURAT.cetak);
      var lbl = document.createElement("label"); lbl.className = "btn btn-sm btn-ghost"; lbl.textContent = "2. Unggah PDF ber-TTE";
      var fin = document.createElement("input"); fin.type = "file"; fin.accept = "application/pdf"; fin.hidden = true;
      lbl.appendChild(fin); act.appendChild(lbl);
      var ok = mk("3. Ajukan Surat", "btn-primary", async function () {
        var f = fin.files[0];
        if (!f) return alert("Unggah dahulu PDF yang sudah dibubuhi TTE.");
        if (f.size > 5 * 1024 * 1024) return alert("PDF melebihi 5 MB.");
        ok.disabled = true; ok.textContent = "Mengirim…";
        try {
          draft.tte = await DB.uploadDokumen(me.id, f);
          var old = draft.edit && rows.find(function (x) { return x.id === draft.edit; });
          if (old) await DB.revisiKirimUlang(old, me, draft);
          else await DB.buatPengajuan(me, draft);
          close(); editId = null; draft = null;
          await reload(); tab("riwayat");
        } catch (ex) { alert("Gagal mengirim: " + ex.message); ok.disabled = false; ok.textContent = "3. Ajukan Surat"; }
      });
      ok.disabled = true;
      fin.onchange = function () { ok.disabled = !fin.files[0]; lbl.firstChild.textContent = fin.files[0] ? "2. " + fin.files[0].name : "2. Unggah PDF ber-TTE"; };
      mk("Edit", "btn-ghost", function () { close(); });
    } else if (canPrint || row.status === S.SETUJU || row.status === S.SELESAI) {
      mk("Cetak / Unduh PDF", "btn-primary", SURAT.cetak);
    }
    $("modal").hidden = false;
    function mk(t, c, fn) { var b = document.createElement("button"); b.className = "btn btn-sm " + c; b.textContent = t; b.onclick = fn; act.appendChild(b); return b; }
  }
  function close() { $("modal").hidden = true; }
  document.querySelectorAll("[data-close]").forEach(function (b) { b.onclick = close; });
  $("modal").addEventListener("click", function (e) { if (e.target === $("modal")) close(); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") close(); });

  // ---- profil ----
  $("formProfil").addEventListener("submit", async function (e) {
    e.preventDefault();
    var btn = e.target.querySelector("button"); btn.disabled = true;
    var patch = {
      nama: $("pNama").value.trim(), jabatan: $("pJab").value.trim(), unit: $("pUnit").value.trim(),
      hp: $("pHp").value.trim(), masa_kerja: $("pMasa").value.trim(),
    };
    if (me.ttd_path) patch.ttd_pos = readTtdPos();
    var r = await DB.updateProfil(me.id, patch);
    btn.disabled = false;
    if (r.error) { alert("Gagal menyimpan: " + r.error.message); return; }
    me = await DB.currentProfile();
    $("avatar").textContent = DB.initials(me.nama);
    $("hiMeta").textContent = "Halo, " + me.nama + " · " + me.jabatan;
    fillProfil();
    $("profilMsg").hidden = false; setTimeout(function () { $("profilMsg").hidden = true; }, 2500);
  });
})();
