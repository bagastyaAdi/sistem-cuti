(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var S = DB.STATUS, esc = DB.esc, fmtID = DB.fmtID, hari = DB.hariCuti;
  var ROMAWI = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];

  if (!DB.configured) { document.body.innerHTML = '<div class="wrap"><p class="alert alert-bad">Server belum dikonfigurasi. Isi assets/config.js.</p></div>'; return; }

  var me = null, pengaturan = null, rows = [], pegawai = [];
  var SB_NAME = DB.ROLE_LABEL;
  var QUEUE_STATUS = DB.ANTREAN;
  function myQueue() { return QUEUE_STATUS[me.role]; }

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
  $("avatar").style.cursor = "pointer";
  $("avatar").title = "Edit profil saya";
  $("avatar").onclick = function () { openEditPegawai(me, true); };

  function tab(name) {
    document.querySelectorAll("[data-pane]").forEach(function (s) { s.hidden = s.dataset.pane !== name; });
    document.querySelectorAll("[data-tab]").forEach(function (a) { a.classList.toggle("active", a.dataset.tab === name); });
  }
  function sb(open) { $("sidebar").classList.toggle("open", open); $("sbBackdrop").classList.toggle("open", open); }
  document.querySelectorAll("[data-tab]").forEach(function (a) {
    a.addEventListener("click", function () { tab(a.dataset.tab); sb(false); });
  });
  $("sbToggle").onclick = function () { sb(!$("sidebar").classList.contains("open")); };
  $("sbBackdrop").onclick = function () { sb(false); };
  document.querySelectorAll(".stat[data-go]").forEach(function (s) {
    s.addEventListener("click", function () {
      if (s.dataset.go === "pegawai" && me.role !== "kepegawaian") return;
      if (s.dataset.status) $("filterStatus").value = s.dataset.status;
      tab(s.dataset.go);
      if (s.dataset.status) renderSemua();
    });
  });

  (async function init() {
    me = await DB.currentProfile();
    if (!me) { location.replace("index.html"); return; }
    if (!QUEUE_STATUS[me.role]) { location.replace("pegawai.html"); return; }
    pengaturan = await DB.getPengaturan();
    $("avatar").textContent = DB.initials(me.nama);
    $("sbSub").textContent = "Portal " + SB_NAME[me.role];
    $("sbWho").textContent = SB_NAME[me.role] + " — " + me.nama;
    $("sbWho").title = SB_NAME[me.role] + " — " + me.nama;
    if (me.role !== "kepegawaian") {
      document.querySelectorAll('[data-role="kepegawaian"]').forEach(function (a) { a.remove(); });
    }
    if (DB.AWAL[me.role]) { // Kabid/Kadis juga pemohon: tautan ke portal cuti pribadi
      var nav = document.querySelector('#sidebar [data-tab="beranda"]').parentNode;
      var ln = document.createElement("a"); ln.href = "pegawai.html"; ln.textContent = "Cuti Saya"; nav.appendChild(ln);
    }
    // Tiap pejabat mengunggah barcode TTE-nya sendiri dari profilnya.
    var navP = document.querySelector('#sidebar [data-tab="beranda"]').parentNode;
    var lp = document.createElement("a"); lp.href = "#"; lp.textContent = "Profil & Barcode TTE";
    lp.onclick = function (e) { e.preventDefault(); sb(false); openEditPegawai(me, true); };
    navP.insertBefore(lp, navP.querySelector('[data-tab="panduan"]'));
    $("tpRole").innerHTML = Object.keys(ROLE_LABEL).map(function (k) { return '<option value="' + k + '">' + ROLE_LABEL[k] + "</option>"; }).join("");
    $("filterStatus").innerHTML = '<option value="">Semua status</option>' + Object.keys(S).map(function (k) { return "<option>" + S[k] + "</option>"; }).join("");
    fillPengaturan();
    await reload();
    $("loading").hidden = true;
    tab("beranda");
  })();

  async function reload() {
    rows = await DB.semuaPengajuan();
    try { pegawai = await DB.listPegawai(); } catch (e) { pegawai = []; }
    renderStats(); renderAntrean(); renderSemua(); renderPegawai();
  }

  function renderStats() {
    var thisMonth = new Date().getMonth();
    $("stPeriksa").textContent = rows.filter(function (r) { return r.status === myQueue(); }).length;
    $("stSetuju").textContent = rows.filter(function (r) { return (r.status === S.SETUJU || r.status === S.SELESAI) && r.tgl_surat && new Date(r.tgl_surat).getMonth() === thisMonth; }).length;
    $("stPeg").textContent = pegawai.length;
  }

  function itemHTML(r, ringkas) {
    var act = '<button class="btn btn-ghost btn-sm" data-act="lihat" data-id="' + r.id + '">Lihat</button>';
    if (r.status === myQueue()) act = '<button class="btn btn-primary btn-sm" data-act="periksa" data-id="' + r.id + '">Periksa</button>';
    return '<div class="item">'
      + '<div class="spread"><span class="t">' + esc(r.pemohon.nama) + ' · Cuti ' + esc(r.jenis) + '</span>' + DB.badge(r.status) + '</div>'
      + '<div class="m">NIP ' + esc(r.pemohon.nip) + ' · ' + fmtID(r.mulai) + ' – ' + fmtID(r.selesai) + ' (' + hari(r.mulai, r.selesai) + ' hari)</div>'
      + '<div class="m">Diajukan ' + fmtID(r.tgl_ajukan) + (r.nomor ? ' · ' + esc(r.nomor) : '') + (r.dokumen && r.dokumen.length ? ' · ' + r.dokumen.length + ' dokumen' : '') + '</div>'
      + '<div class="row" style="margin-top:6px">' + act + '</div></div>';
  }

  function renderAntrean() {
    var q = rows.filter(function (r) { return r.status === myQueue(); });
    $("antreanEmpty").hidden = q.length > 0;
    $("antrean").innerHTML = q.map(function (r) { return itemHTML(r); }).join("");
    var pending = rows.filter(function (r) { return r.status === myQueue(); }).slice(0, 6);
    $("antreanRingkas").innerHTML = pending.length ? pending.map(function (r) { return itemHTML(r); }).join("")
      : '<div class="item m">Tidak ada yang menunggu.</div>';
  }

  // Kabid/Kadis/Sekda/Bupati hanya melihat antrean miliknya; Kepegawaian melihat semua (bisa difilter).
  function semuaList() {
    if (me.role !== "kepegawaian") return rows.filter(function (r) { return r.status === myQueue(); });
    var f = $("filterStatus").value;
    return f ? rows.filter(function (r) { return r.status === f; }) : rows;
  }
  function renderSemua() {
    $("semuaBody").innerHTML = semuaList().map(function (r) {
      var isMine = r.status === myQueue();
      return '<tr>'
        + '<td>' + esc(r.pemohon.nama) + '<div class="m muted" style="font-size:11px">NIP ' + esc(r.pemohon.nip) + '</div></td>'
        + '<td>Cuti ' + esc(r.jenis) + '</td>'
        + '<td class="tnum">' + fmtID(r.tgl_ajukan) + '</td>'
        + '<td class="tnum">' + fmtID(r.mulai) + ' – ' + fmtID(r.selesai) + '</td>'
        + '<td class="tnum">' + (r.nomor || '—') + '</td>'
        + '<td>' + DB.badge(r.status) + '</td>'
        + '<td><div class="row" style="gap:6px;flex-wrap:nowrap">'
        + (isMine
            ? '<button class="btn btn-primary btn-sm" data-act="periksa" data-id="' + r.id + '">Periksa</button>'
            : '<button class="btn btn-ghost btn-sm" data-act="lihat" data-id="' + r.id + '">Lihat</button>')
        + (me.role === "kepegawaian" && DB.tteTerakhir(r) ? '<a class="btn btn-ghost btn-sm" target="_blank" rel="noopener" href="' + DB.docUrl(DB.tteTerakhir(r).path) + '">Unduh PDF</a>' : '')
        + (me.role === "kepegawaian" ? '<button class="btn btn-danger btn-sm" data-act="hapus" data-id="' + r.id + '">Hapus</button>' : '')
        + '</div></td>'
        + '</tr>';
    }).join("") || '<tr><td colspan="7" class="muted center" style="padding:24px">Tidak ada pengajuan.</td></tr>';
  }
  // Filter dropdown hanya untuk kepegawaian
  $("filterStatus").addEventListener("change", renderSemua);
  // Rekap untuk input manual ke SIMPEG: daftar yang sedang tampil (ikut filter) -> CSV (Excel, pemisah ;)
  $("btnCsv").onclick = function () {
    var q = function (v) { return '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"'; };
    var head = ["NIP", "Nama", "Jabatan", "Unit Kerja", "Jenis Cuti", "Mulai", "Selesai", "Lama (hari)", "Alasan",
                "Nomor Surat", "Tanggal Surat", "Status", "Catatan", "PDF ber-TTE"];
    var body = semuaList().map(function (r) {
      return ['="' + r.pemohon.nip + '"', r.pemohon.nama, r.pemohon.jabatan, r.pemohon.unit, "Cuti " + r.jenis,
              r.mulai, r.selesai, hari(r.mulai, r.selesai), r.alasan, r.nomor || "", r.tgl_surat || "", r.status,
              r.catatan_revisi || "", DB.tteTerakhir(r) ? DB.docUrl(DB.tteTerakhir(r).path) : ""].map(q).join(";");
    });
    var blob = new Blob(["\ufeff" + [head.map(q).join(";")].concat(body).join("\r\n")], { type: "text/csv;charset=utf-8" });
    var a = document.createElement("a"); a.href = URL.createObjectURL(blob);
    a.download = "rekap-cuti-" + ($("filterStatus").value || "semua").replace(/\s+/g, "-") + "-" + DB.todayISO() + ".csv";
    a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  };

  var ROLE_LABEL = DB.ROLE_LABEL;
  function renderPegawai() {
    var q = ($("pegSearch").value || "").trim().toLowerCase();
    var list = q
      ? pegawai.filter(function (p) {
          return [p.nip, p.nama, p.jabatan, p.unit].join(" ").toLowerCase().indexOf(q) >= 0;
        })
      : pegawai;
    $("pegBody").innerHTML = list.map(function (p) {
      var opts = Object.keys(ROLE_LABEL).map(function (r) {
        return '<option value="' + r + '"' + (p.role === r ? " selected" : "") + '>' + ROLE_LABEL[r] + "</option>";
      }).join("");
      var ctl = p.id === me.id ? '<span class="muted">(Anda)</span>'
        : '<select class="rolesel" data-id="' + p.id + '" style="width:auto;font-size:13px">' + opts + '</select>';
      var aksi = p.id === me.id ? '<span class="muted">(Anda)</span>'
        : '<div class="row" style="gap:6px;flex-wrap:nowrap">'
          + '<button class="btn btn-ghost btn-sm" data-edit="' + p.id + '">Edit</button>'
          + '<button class="btn btn-danger btn-sm" data-hapus="' + p.id + '">Hapus</button></div>';
      return '<tr><td class="tnum">' + esc(p.nip) + '</td><td>' + esc(p.nama) + '</td><td>' + esc(p.jabatan) + '</td>'
        + '<td>' + ctl + '</td><td>' + aksi + '</td></tr>';
    }).join("") || '<tr><td colspan="5" class="muted center" style="padding:24px">' + (q ? "Tak ada yang cocok." : "Belum ada pegawai terdaftar.") + "</td></tr>";
  }
  $("pegSearch").addEventListener("input", renderPegawai);
  $("pegBody").addEventListener("change", async function (e) {
    var s = e.target.closest("select.rolesel"); if (!s) return;
    if (!confirm("Ubah peran pegawai ini menjadi " + ROLE_LABEL[s.value] + "?")) { renderPegawai(); return; }
    var r = await DB.updateProfil(s.dataset.id, { role: s.value });
    if (r.error) { alert("Gagal: " + r.error.message); renderPegawai(); return; }
    await reload();
  });
  $("pegBody").addEventListener("click", async function (e) {
    var eb = e.target.closest("button[data-edit]");
    if (eb) { var p1 = pegawai.find(function (x) { return x.id === eb.dataset.edit; }); if (p1) openEditPegawai(p1); return; }
    var b = e.target.closest("button[data-hapus]"); if (!b) return;
    var p = pegawai.find(function (x) { return x.id === b.dataset.hapus; }); if (!p) return;
    if (!confirm("Hapus akun " + p.nama + " (NIP " + p.nip + ")? Seluruh riwayat pengajuan cutinya ikut terhapus. Tindakan ini tidak dapat dibatalkan.")) return;
    b.disabled = true;
    try { await DB.hapusPegawai(p.id); await reload(); }
    catch (ex) { alert("Gagal menghapus: " + ex.message); b.disabled = false; }
  });

  async function openEditPegawai(p, selfMode) {
    $("modalTitle").textContent = selfMode ? "Profil Saya" : "Edit Data — " + p.nama;
    $("dokBar").hidden = true;
    var pa = document.getElementById("printArea");
    pa.style.height = "";
    var field = function (id, label, val, ro) {
      return '<div class="field"><label for="' + id + '">' + label + '</label><input id="' + id + '" value="' + esc(val || "") + '"' + (ro ? " readonly" : "") + '></div>';
    };
    var emailField = "";
    if (selfMode) {
      var u = (await DB.sb.auth.getUser()).data.user;
      emailField = field("epEmail", "Email", u ? u.email : "", true) + '<p class="hint" style="margin:-4px 0 4px">Email untuk masuk diatur oleh Kepegawaian.</p>';
    }
    pa.innerHTML = '<div class="stack" style="max-width:480px;margin:0 auto;padding:16px 0">'
      + emailField
      + field("epNip", "NIP", p.nip, selfMode) + field("epNama", "Nama Lengkap", p.nama)
      + field("epJab", "Jabatan", p.jabatan) + field("epUnit", "Unit Kerja", p.unit)
      + field("epHp", "Nomor HP", p.hp) + field("epMasa", "Masa Kerja", p.masa_kerja)
      + (selfMode
        ? '<div class="field"><label>Barcode TTE Saya</label>'
          + '<p class="hint" style="margin:-2px 0 6px">Gambar barcode TTE Anda. Otomatis ditempel pada surat cuti saat Anda menyetujui'
          + (p.role === "kepegawaian" ? " / menerbitkan nomor" : "") + '.</p>'
          + '<div id="epTtdPrev" class="paperbox center" style="min-height:88px;display:grid;place-items:center">'
          + (p.ttd_path ? '<img src="' + esc(p.ttd_path) + '" style="max-height:80px">' : '<span class="muted">belum ada</span>') + '</div>'
          + '<div class="row" style="margin-top:6px"><input id="epTtdFile" type="file" accept="image/*"></div></div>'
        : "")
      + '<p id="epErr" class="alert alert-bad" hidden></p></div>';
    if (selfMode) $("epTtdFile").addEventListener("change", function () {
      var f = this.files[0]; if (!f) return; this.value = "";
      CROP.open(f, async function (cf) {
        if (cf.size > 1.5 * 1024 * 1024) { alert("Ukuran gambar melebihi 1,5 MB. Potong lebih kecil."); return; }
        $("epTtdPrev").innerHTML = '<span class="muted">mengunggah…</span>';
        try {
          var url = await DB.uploadTtdPegawai(me.id, cf);
          var r = await DB.updateProfil(me.id, { ttd_path: url });
          if (r.error) throw r.error;
          me.ttd_path = url;
          $("epTtdPrev").innerHTML = '<img src="' + esc(url) + '" style="max-height:80px">';
        } catch (ex) { alert("Gagal unggah: " + ex.message); $("epTtdPrev").innerHTML = '<span class="muted">belum ada</span>'; }
      });
    });
    var act = $("modalActions"); act.innerHTML = "";
    var save = document.createElement("button"); save.className = "btn btn-sm btn-primary"; save.textContent = "Simpan";
    save.onclick = async function () {
      var errEl = $("epErr"); errEl.hidden = true;
      var patch = {
        nama: $("epNama").value.trim(), jabatan: $("epJab").value.trim(),
        unit: $("epUnit").value.trim(), hp: $("epHp").value.trim(), masa_kerja: $("epMasa").value.trim(),
      };
      if (!selfMode) patch.nip = $("epNip").value.trim();
      if ((!selfMode && !patch.nip) || !patch.nama) { errEl.textContent = "NIP & Nama wajib diisi."; errEl.hidden = false; return; }
      save.disabled = true; save.textContent = "Menyimpan…";
      var r = await DB.updateProfil(p.id, patch);
      if (r.error) { errEl.textContent = "Gagal: " + r.error.message; errEl.hidden = false; save.disabled = false; save.textContent = "Simpan"; return; }
      if (selfMode) {
        me = await DB.currentProfile();
        $("avatar").textContent = DB.initials(me.nama);
        $("sbWho").textContent = SB_NAME[me.role] + " — " + me.nama;
        $("sbWho").title = $("sbWho").textContent;
      }
      close(); await reload();
    };
    act.appendChild(save);
    $("modal").hidden = false;
  }

  $("formTambah").addEventListener("submit", async function (e) {
    e.preventDefault();
    var msg = $("tpMsg"); msg.hidden = true;
    var nipBaru = $("tpNip").value.trim();
    if (pegawai.some(function (p) { return p.nip === nipBaru; })) {
      msg.className = "alert alert-bad"; msg.textContent = "NIP " + nipBaru + " sudah dipakai pegawai lain. Akun belum dibuat.";
      msg.hidden = false;
      return;
    }
    var btn = e.target.querySelector("button"); btn.disabled = true; btn.textContent = "Mendaftarkan…";
    try {
      var res = await DB.tambahPegawai({
        email: $("tpEmail").value, nip: $("tpNip").value, nama: $("tpNama").value,
        jabatan: $("tpJab").value, unit: $("tpUnit").value, hp: $("tpHp").value,
        masa_kerja: $("tpMasa").value, role: $("tpRole").value, password: $("tpPass").value,
      });
      msg.className = "alert alert-ok";
      msg.textContent = res.needConfirm
        ? "Akun dibuat. Pegawai perlu konfirmasi email sebelum bisa masuk."
        : "Akun berhasil didaftarkan. Berikan email & kata sandi awal ini ke pegawai.";
      msg.hidden = false;
      e.target.reset(); $("tpUnit").value = "Dinas Komunikasi dan Informatika";
      await reload();
    } catch (ex) {
      msg.className = "alert alert-bad"; msg.textContent = ex.message; msg.hidden = false;
    }
    btn.disabled = false; btn.textContent = "Daftarkan Akun";
  });

  // ---- verifikasi / letter ----
  document.body.addEventListener("click", async function (e) {
    var b = e.target.closest("button[data-act]"); if (!b) return;
    var r = rows.find(function (x) { return x.id === b.dataset.id; }); if (!r) return;
    if (b.dataset.act === "hapus") {
      if (!confirm("Hapus pengajuan cuti " + r.pemohon.nama + " (" + (r.nomor || fmtID(r.tgl_ajukan)) + ")? Tindakan ini tidak dapat dibatalkan.")) return;
      b.disabled = true;
      try { await DB.hapusPengajuan(r.id); await reload(); }
      catch (ex) { alert("Gagal menghapus: " + ex.message); b.disabled = false; }
      return;
    }
    openLetter(r, b.dataset.act === "periksa");
  });

  function openLetter(r, review) {
    SURAT.render(SURAT.html(r, pengaturan));
    $("modalTitle").textContent = "Formulir Cuti — " + r.pemohon.nama;
    var bar = $("dokBar");
    var fico = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" style="vertical-align:-3px;margin-right:4px"><path d="M8 3h6l5 5v11a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M14 3v5h5"/></svg>';
    var link = function (d, label) { return '<a class="doklink" href="' + DB.docUrl(d.path) + '" target="_blank" rel="noopener">' + fico + esc(label || d.name) + '</a>'; };
    var info = [];
    // Data lama: PDF ber-TTE yang pernah diunggah tetap ditampilkan.
    if (r.dokumen_tte && r.dokumen_tte.length) info.push("Dokumen TTE per tahap: " + r.dokumen_tte.map(function (d, i) {
      return link(d, (i + 1) + ". TTE " + (ROLE_LABEL[d.role] || d.role) + " — " + fmtID(String(d.at).slice(0, 10)));
    }).join(" &nbsp; "));
    if (r.dokumen && r.dokumen.length) info.push("Dokumen pendukung: " + r.dokumen.map(function (d) { return link(d); }).join(" &nbsp; "));
    if (r.catatan_revisi) info.push("Keterangan: " + esc(r.catatan_revisi));
    if (r.riwayat && r.riwayat.length) info.push("Riwayat: " + r.riwayat.map(function (h) {
      return fmtID(String(h.at).slice(0, 10)) + " — " + esc(h.aksi) + " (" + esc(h.oleh || "") + ")" + (h.catatan ? ": " + esc(h.catatan) : "");
    }).join("<br>"));
    bar.innerHTML = info.join("<br>"); bar.hidden = !info.length;

    var act = $("modalActions"); act.innerHTML = "";
    var mine = review && r.status === myQueue();
    // Kepegawaian tidak menolak/mengembalikan — kolom catatan hanya untuk pejabat.
    $("ketText").value = ""; $("ketBox").hidden = !mine || me.role === "kepegawaian";
    function tolakBtns() { // revisi / tolak: catatan wajib dari kolom ketBox
      [["revisi", "Kembalikan untuk Revisi", "btn-ghost"], ["tolak", "Tolak", "btn-danger"]].forEach(function (x) {
        mk(x[1], x[2], async function (btn) {
          var ket = $("ketText").value.trim();
          if (!ket) { alert("Isi dahulu catatan " + (x[0] === "revisi" ? "revisi" : "alasan penolakan") + "."); $("ketText").focus(); return; }
          if (!confirm((x[0] === "revisi" ? "Kembalikan pengajuan untuk revisi" : "Tolak pengajuan ini") + " dengan catatan:\n\n" + ket)) return;
          btn.disabled = true;
          try { await DB.putuskan(r, me, x[0], ket); close(); await reload(); }
          catch (ex) { alert("Gagal: " + ex.message); btn.disabled = false; }
        });
      });
    }
    if (mine && me.role !== "kepegawaian") {
      // Pejabat: setujui dari akun sendiri (tercatat); TTE sah dibubuhkan pada surat final lewat layanan TTE Badung.
      // Revisi / tolak wajib disertai keterangan.
      mk("Setujui &amp; Teruskan", "btn-primary", async function (btn) {
        if (!me.ttd_path) { alert("Unggah dahulu barcode TTE Anda di menu Profil & Barcode TTE."); return; }
        if (!confirm("Setujui dan teruskan pengajuan ini? Persetujuan tercatat atas nama akun Anda. Surat final akan ditandatangani secara elektronik melalui layanan TTE Badung oleh Bagian Kepegawaian.")) return;
        btn.disabled = true; btn.textContent = "Memproses…";
        try { await DB.putuskan(r, me, "setuju", ""); close(); await reload(); }
        catch (ex) { alert("Gagal: " + ex.message); btn.disabled = false; btn.innerHTML = "Setujui &amp; Teruskan"; }
      });
      tolakBtns();
    } else if (mine && me.role === "kepegawaian") {
      mk("Data Lengkap — Terbitkan Nomor", "btn-primary", async function (btn) {
        if (!me.ttd_path) { alert("Unggah dahulu barcode TTE Anda di menu Profil & Barcode TTE."); return; }
        if (!confirm("Kelengkapan data dan persetujuan seluruh pejabat sudah diperiksa?")) return;
        btn.disabled = true; btn.textContent = "Memproses…";
        try { await DB.setujuiTerbitkan(r.id, me); close(); await reload(); }
        catch (ex) { alert("Gagal: " + ex.message); btn.disabled = false; }
      });
    } else if (r.status === S.SETUJU || r.status === S.SELESAI) {
      var tteF = DB.tteTerakhir(r);
      if (me.role === "kepegawaian" && r.status === S.SETUJU) {
        // Kepegawaian (sama seperti pola pemohon dulu): 1) unduh PDF surat final, ajukan ke
        // layanan TTE Badung; 2) unggah PDF ber-TTE hasilnya; 3) simpan & tandai Selesai (SIMPEG).
        mk("1. Unduh PDF", "btn-ghost", function () { SURAT.cetak(); });
        var lbl = document.createElement("label"); lbl.className = "btn btn-sm btn-ghost"; lbl.textContent = "2. Unggah PDF ber-TTE";
        var fin = document.createElement("input"); fin.type = "file"; fin.accept = "application/pdf"; fin.hidden = true;
        lbl.appendChild(fin); act.appendChild(lbl);
        var sel = mk("3. Simpan &amp; Selesai", "btn-primary", async function (btn) {
          var f = fin.files[0];
          if (!f) return alert("Unggah dahulu PDF ber-TTE dari layanan TTE Badung.");
          if (!confirm("Simpan PDF ber-TTE dan tandai pengajuan Selesai (data sudah diinput ke SIMPEG)?")) return;
          btn.disabled = true; btn.textContent = "Menyimpan…";
          try { var r2 = await DB.unggahTteFinal(r, me, f); await DB.selesaikan(r2, me); close(); await reload(); }
          catch (ex) { alert("Gagal: " + ex.message); btn.disabled = false; btn.innerHTML = "3. Simpan &amp; Selesai"; }
        });
        sel.disabled = true;
        fin.onchange = function () {
          var f = fin.files[0];
          if (f && f.size > 5 * 1024 * 1024) { alert("PDF melebihi 5 MB."); fin.value = ""; f = null; }
          sel.disabled = !f; lbl.firstChild.textContent = f ? "2. " + f.name : "2. Unggah PDF ber-TTE";
        };
      } else if (tteF) {
        var a = document.createElement("a"); a.className = "btn btn-sm btn-primary"; a.href = DB.docUrl(tteF.path);
        a.target = "_blank"; a.rel = "noopener"; a.textContent = "Unduh Surat ber-TTE (PDF)"; act.appendChild(a);
      } else {
        mk("Unduh / Cetak Surat (PDF)", "btn-ghost", function () { SURAT.cetak(); });
      }
    }
    $("modal").hidden = false;

    function mk(t, c, fn) { var b = mkRaw(t, c, function () { fn(b); }); act.appendChild(b); return b; }
    function mkRaw(t, c, fn) { var b = document.createElement("button"); b.className = "btn btn-sm " + c; b.innerHTML = t; b.onclick = fn; return b; }
  }
  function close() { $("modal").hidden = true; $("ketBox").hidden = true; }
  document.querySelectorAll("[data-close]").forEach(function (b) { b.onclick = close; });
  $("modal").addEventListener("click", function (e) { if (e.target === $("modal")) close(); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") close(); });

  // ---- pengaturan ----
  function fillPengaturan() {
    var s = pengaturan, k = s.pejabat_kepala || {}, a = s.pejabat_atasan || {};
    $("nmFormat").value = s.nomor_format || ""; $("nmNext").value = s.counter || 1; nmPrev();
    $("kJab").value = k.jabatan || ""; $("kNama").value = k.nama || ""; $("kNip").value = k.nip || "";
    $("aJab").value = a.jabatan || ""; $("aNama").value = a.nama || ""; $("aNip").value = a.nip || "";
    var sk = s.pejabat_sekda || {}, bp = s.pejabat_bupati || {};
    $("sJab").value = sk.jabatan || ""; $("sNama").value = sk.nama || ""; $("sNip").value = sk.nip || "";
    $("bJab").value = bp.jabatan || ""; $("bNama").value = bp.nama || ""; $("bNip").value = bp.nip || "";
    $("chkLegal").checked = s.show_legal !== false;
    paintImg("capPrev", s.cap_path);
    writePos(s.legal_pos);
    fillTemplate(s.template || {});
  }

  // ---- template surat ----
  var D = SURAT.DEFAULT_TPL;
  function fillTemplate(t) {
    $("tKopBaris").value = (t.kop_baris || D.kop_baris).join("\n");
    $("tKopSub").value = (t.kop_sub || D.kop_sub).join("\n");
    $("tLogo").value = t.logo_url || "";
    $("tJudul").value = t.judul || D.judul;
    $("tDitujukan").value = t.ditujukan || D.ditujukan;
    $("tKota").value = t.kota || D.kota;
    $("tPenutup").value = t.penutup_pemohon || D.penutup_pemohon;
    $("tCatatan").value = t.catatan_kaki || "";
    var sec = Object.assign({}, D.sec, t.sec || {});
    for (var i = 1; i <= 8; i++) $("tSec" + i).value = sec[i] || "";
    for (var j = 1; j <= 6; j++) $("tJenis" + j).value = (t.jenis || [])[j - 1] || "";
    for (var k = 1; k <= 4; k++) $("tKep" + k).value = (t.keputusan || [])[k - 1] || "";
  }
  function collectTemplate() {
    var lines = function (id) { return $(id).value.split("\n").map(function (x) { return x.trim(); }).filter(Boolean); };
    var sec = {};
    for (var i = 1; i <= 8; i++) { var v = $("tSec" + i).value.trim(); if (v) sec[i] = v; }
    var jn = [], anyJ = false;
    for (var j = 1; j <= 6; j++) { var jv = $("tJenis" + j).value.trim(); jn.push(jv); if (jv) anyJ = true; }
    var kp = [], anyK = false;
    for (var k = 1; k <= 4; k++) { var kv = $("tKep" + k).value.trim(); kp.push(kv); if (kv) anyK = true; }
    var t = {};
    if (anyJ) t.jenis = jn;
    if (anyK) t.keputusan = kp;
    var kb = lines("tKopBaris"); if (kb.length) t.kop_baris = kb;
    var ks = lines("tKopSub"); if (ks.length) t.kop_sub = ks;
    if ($("tLogo").value.trim()) t.logo_url = $("tLogo").value.trim();
    if ($("tJudul").value.trim()) t.judul = $("tJudul").value.trim();
    if ($("tDitujukan").value.trim()) t.ditujukan = $("tDitujukan").value.trim();
    if ($("tKota").value.trim()) t.kota = $("tKota").value.trim();
    if ($("tPenutup").value.trim()) t.penutup_pemohon = $("tPenutup").value.trim();
    if ($("tCatatan").value.trim()) t.catatan_kaki = $("tCatatan").value.trim();
    if (Object.keys(sec).length) t.sec = sec;
    return t;
  }
  // Contoh surat SUDAH DISETUJUI — supaya pratinjau menampilkan TTD & cap,
  // sehingga admin bisa menata posisinya.
  function contohPengajuan() {
    return {
      pemohon: { nama: "Nama Pegawai, S.Kom", nip: "199001012015011001", jabatan: "Pranata Komputer",
                 unit: "Dinas Komunikasi dan Informatika", masa_kerja: "10 Tahun" },
      jenis: "Tahunan", alasan: "Keperluan keluarga.", mulai: DB.todayISO(), selesai: DB.addDays(DB.todayISO(), 2),
      alamat: "", telp: "08123456789", sisa_n: 12, dokumen: [], status: DB.STATUS.SETUJU,
      kabid_keputusan: "Disetujui", kadis_keputusan: "Disetujui",
      nomor: "800.1.11.4/1616/Diskominfo", tgl_ajukan: DB.todayISO(), tgl_surat: DB.todayISO(),
    };
  }
  $("formTemplate").addEventListener("submit", async function (e) {
    e.preventDefault();
    var r = await DB.simpanPengaturan({ template: collectTemplate() });
    if (r.error) return alert("Gagal: " + r.error.message);
    pengaturan = await DB.getPengaturan(true); flash(e.target);
  });
  $("tReset").onclick = async function () {
    if (!confirm("Kembalikan semua teks surat ke bawaan?")) return;
    var r = await DB.simpanPengaturan({ template: {} });
    if (r.error) return alert("Gagal: " + r.error.message);
    pengaturan = await DB.getPengaturan(true); fillTemplate({});
  };
  $("tPreview").onclick = function () {
    SURAT.render(SURAT.html(contohPengajuan(), pengaturan, collectTemplate()));
    $("modalTitle").textContent = "Pratinjau Template (contoh data)";
    $("dokBar").hidden = true; $("modalActions").innerHTML = "";
    $("modal").hidden = false;
  };
  function paintImg(id, url) {
    $(id).innerHTML = url ? '<img src="' + esc(url) + '" style="max-height:80px">' : "belum ada";
  }
  function nmPrev() {
    var n = +$("nmNext").value || 0, d = new Date();
    $("nmPrev").textContent = String($("nmFormat").value)
      .replace(/\{no3\}/g, String(n).padStart(3, "0")).replace(/\{no\}/g, n)
      .replace(/\{bulan\}/g, ROMAWI[d.getMonth() + 1]).replace(/\{tahun\}/g, d.getFullYear());
  }
  $("nmFormat").addEventListener("input", nmPrev);
  $("nmNext").addEventListener("input", nmPrev);

  $("formNomor").addEventListener("submit", async function (e) {
    e.preventDefault();
    var r = await DB.simpanPengaturan({ nomor_format: $("nmFormat").value.trim() || "{no}", counter: Math.max(1, parseInt($("nmNext").value, 10) || 1) });
    if (r.error) return alert("Gagal: " + r.error.message);
    pengaturan = await DB.getPengaturan(true); flash(e.target);
  });
  $("formPejabat").addEventListener("submit", async function (e) {
    e.preventDefault();
    var r = await DB.simpanPengaturan({
      pejabat_kepala: { jabatan: $("kJab").value.trim(), nama: $("kNama").value.trim(), nip: $("kNip").value.trim() },
      pejabat_atasan: { jabatan: $("aJab").value.trim(), nama: $("aNama").value.trim(), nip: $("aNip").value.trim() },
      pejabat_sekda: { jabatan: $("sJab").value.trim(), nama: $("sNama").value.trim(), nip: $("sNip").value.trim() },
      pejabat_bupati: { jabatan: $("bJab").value.trim(), nama: $("bNama").value.trim(), nip: $("bNip").value.trim() },
    });
    if (r.error) return alert("Gagal: " + r.error.message);
    pengaturan = await DB.getPengaturan(true); flash(e.target);
  });
  $("chkLegal").addEventListener("change", async function () {
    await DB.simpanPengaturan({ show_legal: this.checked });
    pengaturan = await DB.getPengaturan(true);
  });
  var LEGAL_COL = { ttd: "ttd_path", ttd_atasan: "ttd_atasan_path", cap: "cap_path",
                    ttd_sekda: "ttd_sekda_path", ttd_bupati: "ttd_bupati_path" };
  function patch1(k, v) { var o = {}; o[k] = v; return o; }
  function upimg(input, jenis, prevId) {
    var f = input.files[0]; if (!f) return;
    input.value = "";
    CROP.open(f, function (cf) { doUpimg(cf, jenis, prevId); });
  }
  async function doUpimg(f, jenis, prevId) {
    if (f.size > 1.5 * 1024 * 1024) { alert("Ukuran gambar melebihi 1,5 MB. Potong lebih kecil."); return; }
    try {
      var url = await DB.uploadLegal(f, jenis);
      await DB.simpanPengaturan(patch1(LEGAL_COL[jenis], url));
      pengaturan = await DB.getPengaturan(true); paintImg(prevId, url);
    } catch (ex) { alert("Gagal unggah: " + ex.message); }
  }
  async function clearimg(jenis, prevId, fileId) {
    await DB.simpanPengaturan(patch1(LEGAL_COL[jenis], ""));
    pengaturan = await DB.getPengaturan(true); paintImg(prevId, ""); $(fileId).value = "";
  }
  $("capFile").addEventListener("change", function () { upimg(this, "cap", "capPrev"); });
  $("capClear").onclick = function () { clearimg("cap", "capPrev", "capFile"); };

  // ---- atur posisi TTD & cap ----
  var POS_DEF = { dinas: { x: 40, y: 4, w: 150 }, bidang: { x: 40, y: 4, w: 150 }, cap: { x: -46, y: 0, w: 120 } };
  function eachPosRow(fn) { document.querySelectorAll("#posCtl .posrow").forEach(fn); }
  function readPos() {
    var o = {};
    eachPosRow(function (row) {
      var v = {};
      row.querySelectorAll("input[type=range]").forEach(function (r) { v[r.dataset.ax] = +r.value; });
      o[row.dataset.slot] = v;
    });
    return o;
  }
  function writePos(lp) {
    lp = lp || {};
    eachPosRow(function (row) {
      var slot = row.dataset.slot, cur = lp[slot] || {};
      row.querySelectorAll("input[type=range]").forEach(function (r) {
        var ax = r.dataset.ax;
        r.value = cur[ax] != null ? cur[ax] : POS_DEF[slot][ax];
      });
    });
  }
  function renderPosPreview() {
    var s = Object.assign({}, pengaturan, { legal_pos: readPos(), show_legal: true });
    SURAT.render(SURAT.html(contohPengajuan(), s, collectTemplate()));
  }
  document.querySelectorAll("#posCtl input[type=range]").forEach(function (r) {
    r.addEventListener("input", function () { if (!$("modal").hidden) renderPosPreview(); });
    r.addEventListener("change", async function () {
      var res = await DB.simpanPengaturan({ legal_pos: readPos() });
      if (res.error) return alert("Gagal simpan posisi: " + res.error.message);
      pengaturan = await DB.getPengaturan(true);
    });
  });
  $("posPreview").onclick = function () {
    renderPosPreview();
    $("modalTitle").textContent = "Pratinjau Posisi TTD & Cap (contoh surat disetujui)";
    $("dokBar").hidden = true; $("modalActions").innerHTML = "";
    $("modal").hidden = false;
  };
  $("posSimpan").onclick = async function (e) {
    var btn = e.target; btn.disabled = true; btn.textContent = "Menyimpan…";
    var res = await DB.simpanPengaturan({ legal_pos: readPos() });
    pengaturan = await DB.getPengaturan(true);
    btn.disabled = false; btn.textContent = "Simpan";
    if (res.error) return alert("Gagal simpan posisi: " + res.error.message);
    var s = document.createElement("span"); s.className = "hint"; s.style.color = "var(--ok)"; s.textContent = "  ✓ Tersimpan";
    btn.after(s); setTimeout(function () { s.remove(); }, 2200);
  };

  function flash(form) {
    var s = document.createElement("span"); s.className = "hint"; s.style.color = "var(--ok)"; s.textContent = "  ✓ Tersimpan";
    form.querySelector("button").after(s); setTimeout(function () { s.remove(); }, 2200);
  }
})();
