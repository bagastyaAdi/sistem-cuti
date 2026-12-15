/* Lapisan data — Supabase. Dipakai bersama portal Pegawai & Admin. */
(function () {
  "use strict";
  var C = window.CUTI_CONFIG || {};
  var configured = C.SUPABASE_URL && C.SUPABASE_URL.indexOf("GANTI") < 0;

  var sb = configured
    ? window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY)
    : null;

  var BULAN = ["Januari","Februari","Maret","April","Mei","Juni","Juli","Agustus","September","Oktober","November","Desember"];
  function parseD(s){ var p=String(s).split("-"); return new Date(+p[0], +p[1]-1, +p[2]); }
  function fmtID(s){ if(!s) return "-"; var d=parseD(s); return d.getDate()+" "+BULAN[d.getMonth()]+" "+d.getFullYear(); }
  function todayISO(){ var d=new Date(); return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0"); }
  function addDays(iso,n){ var p=iso.split("-"),d=new Date(+p[0],+p[1]-1,+p[2]+n); return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0"); }
  function hariCuti(a,b){ if(!a||!b) return 0; var d=Math.round((parseD(b)-parseD(a))/86400000)+1; return d>0?d:0; }
  function esc(s){ return String(s==null?"":s).replace(/[&<>"]/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c];}); }
  function initials(n){ return String(n||"?").replace(/,.*$/,"").split(/\s+/).slice(0,2).map(function(w){return w[0];}).join("").toUpperCase(); }
  function rupiah(v){ v=String(v||"").replace(/[^\d]/g,""); return v ? v.replace(/\B(?=(\d{3})+(?!\d))/g,".") : ""; }

  var STATUS = {
    MENUNGGU_KABID: "Menunggu Verifikasi Kabid",
    MENUNGGU_KADIS: "Menunggu Verifikasi Kadis",
    MENUNGGU_SEKDA: "Menunggu Verifikasi Sekda",
    MENUNGGU_BUPATI: "Menunggu Verifikasi Bupati",
    DITERUSKAN: "Diteruskan ke Kepegawaian",
    SETUJU: "Disetujui",
    SELESAI: "Selesai",
    REVISI: "Perlu Revisi",
    TOLAK: "Tidak Disetujui",
  };
  // Jalur persetujuan ditentukan jabatan (role) pemohon.
  var AWAL = { pegawai: STATUS.MENUNGGU_KABID, kabid: STATUS.MENUNGGU_KADIS, kadis: STATUS.MENUNGGU_SEKDA };
  // Status antrean tiap pejabat & status sesudah pejabat itu menyetujui.
  var ANTREAN = { kabid: STATUS.MENUNGGU_KABID, kadis: STATUS.MENUNGGU_KADIS, sekda: STATUS.MENUNGGU_SEKDA,
                  bupati: STATUS.MENUNGGU_BUPATI, kepegawaian: STATUS.DITERUSKAN };
  var LANJUT = { kabid: STATUS.MENUNGGU_KADIS, kadis: STATUS.DITERUSKAN, sekda: STATUS.MENUNGGU_BUPATI, bupati: STATUS.DITERUSKAN };
  var ROLE_LABEL = { pegawai: "Pegawai", kabid: "Kabid", kadis: "Kadis", sekda: "Sekda", bupati: "Bupati", kepegawaian: "Kepegawaian" };
  function badge(st){
    var cls = (st===STATUS.SETUJU || st===STATUS.SELESAI) ? "b-ok" : (st===STATUS.TOLAK || st===STATUS.REVISI) ? "b-bad" : "b-warn";
    return '<span class="badge ' + cls + '">' + esc(st || STATUS.MENUNGGU_KABID) + '</span>';
  }
  function dalamProses(st){ return /^Menunggu|^Diteruskan/.test(st || ""); }
  function tteTerakhir(r){ var a = r.dokumen_tte || []; return a.length ? a[a.length-1] : null; }

  // ---- auth ----
  async function currentProfile(){
    var u = (await sb.auth.getUser()).data.user;
    if(!u) return null;
    var r = await sb.from("profiles").select("*").eq("id", u.id).single();
    return r.data || null;
  }
  var normEmail = function (e) { return String(e || "").trim().toLowerCase(); };

  async function login(email, password){
    var r = await sb.auth.signInWithPassword({ email: normEmail(email), password: password });
    if(r.error) throw new Error(pesanAuth(r.error.message));
    var prof = await currentProfile();
    if(!prof){ await sb.auth.signOut(); throw new Error("Akun belum memiliki data pegawai. Hubungi admin kepegawaian."); }
    return prof;
  }
  // Kepegawaian mendaftarkan akun pegawai/kabid/kadis baru. Pakai client
  // Supabase TERPISAH (sesi tidak disimpan) supaya signUp akun baru tidak
  // menggantikan sesi login Kepegawaian yang sedang aktif di halaman ini.
  async function tambahPegawai(data){
    var tmp = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    var r = await tmp.auth.signUp({ email: normEmail(data.email), password: data.password });
    if(r.error) throw new Error(pesanAuth(r.error.message));
    var uid = r.data.user && r.data.user.id;
    if(!uid) throw new Error("Pendaftaran gagal. Coba lagi.");
    var ins = await sb.from("profiles").insert({
      id: uid, nip: String(data.nip).trim(), nama: data.nama.trim(),
      jabatan: data.jabatan.trim(), unit: data.unit.trim(), hp: data.hp.trim(),
      masa_kerja: (data.masa_kerja||"").trim(), role: data.role || "pegawai",
    });
    if(ins.error){ throw new Error("Akun dibuat tapi data pegawai gagal disimpan: "+ins.error.message); }
    return { ok: true, needConfirm: !r.data.session };
  }
  function lupaSandi(email){
    return sb.auth.resetPasswordForEmail(normEmail(email), { redirectTo: location.origin + location.pathname.replace(/[^/]*$/, "") + "reset.html" });
  }
  async function gantiSandiPemulihan(sandiBaru){
    var r = await sb.auth.updateUser({ password: sandiBaru });
    if(r.error) throw new Error(pesanAuth(r.error.message));
    return true;
  }
  function logout(){ return sb.auth.signOut(); }
  function onAuth(cb){ return sb.auth.onAuthStateChange(cb); }
  function pesanAuth(m){
    m = String(m||"");
    if(/invalid login/i.test(m)) return "Email atau kata sandi salah.";
    if(/already registered/i.test(m)) return "Email sudah terdaftar. Silakan masuk atau pakai “Lupa kata sandi”.";
    if(/password should be at least/i.test(m)) return "Kata sandi terlalu pendek. Minta admin menurunkan batas minimum di pengaturan Supabase.";
    if(/email.*invalid|invalid.*email/i.test(m)) return "Alamat email tidak valid.";
    if(/rate limit/i.test(m)) return "Terlalu banyak percobaan. Tunggu beberapa saat lalu coba lagi.";
    return m;
  }

  // ---- profil ----
  function updateProfil(id, patch){ return sb.from("profiles").update(patch).eq("id", id); }
  async function listPegawai(){
    var r = await sb.from("profiles").select("*").order("nama");
    if(r.error) throw r.error; return r.data;
  }
  async function hapusPegawai(id){
    // Menghapus data profil + seluruh pengajuan cutinya (cascade). Akun login
    // (Supabase Auth) tetap ada — tak bisa dihapus dari sisi frontend tanpa
    // service key — tapi tanpa profil, akun itu tak bisa masuk lagi.
    var r = await sb.from("profiles").delete().eq("id", id);
    if(r.error) throw r.error; return true;
  }

  // ---- pengaturan ----
  var _pengaturan = null;
  async function getPengaturan(force){
    if(_pengaturan && !force) return _pengaturan;
    var r = await sb.from("pengaturan").select("*").eq("id",1).single();
    if(r.error) throw r.error;
    _pengaturan = r.data; return _pengaturan;
  }
  function simpanPengaturan(patch){ _pengaturan=null; return sb.from("pengaturan").update(patch).eq("id",1); }

  async function uploadLegal(file, jenis){ // jenis: 'ttd' | 'cap'
    var ext = (file.name.split(".").pop()||"png").toLowerCase();
    var path = jenis + "-" + Date.now() + "." + ext;
    var up = await sb.storage.from("legalitas").upload(path, file, { upsert:true });
    if(up.error) throw up.error;
    return sb.storage.from("legalitas").getPublicUrl(path).data.publicUrl;
  }

  // ---- pengajuan ----
  var SEL = "*, pemohon:profiles!pengajuan_pemohon_fkey(nip,nama,jabatan,unit,masa_kerja,ttd_path,ttd_pos)";
  async function pengajuanSaya(){
    // RLS mengizinkan pejabat membaca semua pengajuan -> saring ke milik sendiri.
    var u = (await sb.auth.getUser()).data.user;
    var r = await sb.from("pengajuan").select(SEL).eq("pemohon", u.id).order("created_at",{ascending:false});
    if(r.error) throw r.error; return r.data;
  }
  async function semuaPengajuan(){
    var r = await sb.from("pengajuan").select(SEL).order("created_at",{ascending:false});
    if(r.error) throw r.error; return r.data;
  }
  function catat(r, me, aksi, catatan){
    return (r && r.riwayat || []).concat([{ at: new Date().toISOString(), oleh: me.nama, role: me.role, aksi: aksi, catatan: catatan || "" }]);
  }

  // Pemohon (Pegawai/Kabid/Kadis) mengirim pengajuan. TTE sah dibubuhkan pada surat final
  // melalui layanan TTE Badung oleh Bagian Kepegawaian.
  async function buatPengajuan(me, f){
    if(!AWAL[me.role]) throw new Error("Peran ini tidak dapat mengajukan cuti.");
    var row = {
      pemohon: me.id, jalur: me.role, jenis: f.jenis, alasan: f.alasan.trim(),
      mulai: f.mulai, selesai: f.selesai, alamat: (f.alamat||"").trim(),
      telp: f.telp.trim(), sisa_n: +f.sisa_n||6, dokumen: f.dokumen||[],
      dokumen_tte: [], riwayat: catat(null, me, "Pengajuan dikirim pemohon"),
      status: AWAL[me.role], tgl_ajukan: todayISO(),
    };
    var r = await sb.from("pengajuan").insert(row).select(SEL).single();
    if(r.error) throw r.error; return r.data;
  }
  // Pemohon mengirim ulang pengajuan berstatus Perlu Revisi.
  async function revisiKirimUlang(old, me, f){
    var r = await sb.from("pengajuan").update({
      jenis: f.jenis, alasan: f.alasan.trim(), mulai: f.mulai, selesai: f.selesai,
      alamat: (f.alamat||"").trim(), telp: f.telp.trim(), sisa_n: +f.sisa_n||6,
      dokumen: (f.dokumen && f.dokumen.length) ? f.dokumen : old.dokumen,
      dokumen_tte: [], riwayat: catat(old, me, "Pengajuan diperbaiki dan dikirim ulang"),
      status: AWAL[old.jalur || me.role], catatan_revisi: "",
      kabid_keputusan: "", kadis_keputusan: "", sekda_keputusan: "", bupati_keputusan: "",
      updated_at: new Date().toISOString(),
    }).eq("id", old.id).select(SEL).single();
    if(r.error) throw r.error; return r.data;
  }

  // Keputusan pejabat (Kabid/Kadis/Sekda/Bupati). aksi: "setuju" | "revisi" | "tolak".
  // Setuju dari akun pejabat yang login (tercatat di riwayat); revisi/tolak wajib disertai keterangan.
  async function putuskan(r, me, aksi, catatan){
    var role = me.role, now = new Date().toISOString();
    if(!LANJUT[role] || r.status !== ANTREAN[role]) throw new Error("Pengajuan ini tidak berada di antrean Anda.");
    var patch = { updated_at: now };
    patch[role + "_oleh"] = me.id; patch[role + "_at"] = now;
    if(aksi === "setuju"){
      patch[role + "_keputusan"] = "Disetujui";
      patch.status = LANJUT[role];
      patch.riwayat = catat(r, me, "Disetujui " + ROLE_LABEL[role] + ", diteruskan: " + patch.status);
      // Barcode TTE + identitas pejabat dari profilnya sendiri ikut dicatat -> ditempel di surat.
      var last = patch.riwayat[patch.riwayat.length - 1];
      last.ttd = me.ttd_path || ""; last.nip = me.nip || ""; last.jabatan = me.jabatan || "";
    } else {
      if(!String(catatan || "").trim()) throw new Error("Keterangan wajib diisi.");
      patch[role + "_keputusan"] = aksi === "revisi" ? "Revisi" : "Ditolak";
      patch.status = aksi === "revisi" ? STATUS.REVISI : STATUS.TOLAK;
      patch.catatan_revisi = catatan.trim();
      patch.riwayat = catat(r, me, (aksi === "revisi" ? "Dikembalikan untuk revisi oleh " : "Ditolak oleh ") + ROLE_LABEL[role], catatan.trim());
    }
    var u = await sb.from("pengajuan").update(patch).eq("id", r.id).select(SEL).single();
    if(u.error) throw u.error; return u.data;
  }
  // Kepegawaian menandai data cuti sudah diinput manual ke SIMPEG -> Selesai.
  // Kepegawaian mengajukan surat final ke layanan TTE Badung (di luar sistem),
  // lalu mengunggah PDF ber-TTE hasilnya sebagai dokumen sah.
  async function unggahTteFinal(r, me, file){
    if(r.status !== STATUS.SETUJU) throw new Error("Terbitkan nomor surat terlebih dahulu.");
    var doc = await uploadDokumen(me.id, file);
    var item = { name: doc.name, path: doc.path, role: me.role, oleh: me.nama, at: new Date().toISOString() };
    var u = await sb.from("pengajuan").update({
      dokumen_tte: (r.dokumen_tte || []).concat([item]), updated_at: new Date().toISOString(),
      riwayat: catat(r, me, "PDF ber-TTE dari layanan TTE Badung diunggah"),
    }).eq("id", r.id).select(SEL).single();
    if(u.error) throw u.error; return u.data;
  }
  async function selesaikan(r, me){
    if(r.status !== STATUS.SETUJU) throw new Error("Terbitkan nomor surat terlebih dahulu.");
    if(!tteTerakhir(r)) throw new Error("Unggah dahulu PDF ber-TTE dari layanan TTE Badung.");
    var u = await sb.from("pengajuan").update({
      status: STATUS.SELESAI, simpeg_at: new Date().toISOString(), updated_at: new Date().toISOString(),
      riwayat: catat(r, me, "Diinput ke SIMPEG, administrasi selesai"),
    }).eq("id", r.id).select(SEL).single();
    if(u.error) throw u.error; return u.data;
  }
  async function hapusPengajuan(id){
    var r = await sb.from("pengajuan").delete().eq("id", id);
    if(r.error) throw r.error; return true;
  }
  async function setujuiTerbitkan(id, me){ // RPC atomik: naikkan counter + set nomor
    var r = await sb.rpc("terbitkan_cuti", { p_id: id });
    if(r.error) throw r.error;
    var d = await sb.from("pengajuan").select(SEL).eq("id", id).single();
    if(d.error) throw d.error;
    // Barcode TTE Kepegawaian (dari profil yang menerbitkan) disimpan di snapshot surat.
    if(me && me.ttd_path && d.data.template_snapshot){
      var snap = Object.assign({}, d.data.template_snapshot);
      snap.legal_pos = Object.assign({}, snap.legal_pos || {}, { kepeg_url: me.ttd_path, kepeg_nama: me.nama || "", kepeg_nip: me.nip || "" });
      var u = await sb.from("pengajuan").update({ template_snapshot: snap }).eq("id", id).select(SEL).single();
      if(u.error) throw u.error; return u.data;
    }
    return d.data;
  }
  function docUrl(path){ return sb.storage.from("dokumen").getPublicUrl(path).data.publicUrl; }
  async function uploadDokumen(uid, file){
    var ext=(file.name.split(".").pop()||"pdf").toLowerCase();
    var path = uid + "/" + Date.now() + "-" + Math.random().toString(36).slice(2,7) + "." + ext;
    var up = await sb.storage.from("dokumen").upload(path, file);
    if(up.error) throw up.error;
    return { name: file.name, path: path };
  }
  async function uploadTtdPegawai(uid, file){
    var ext=(file.name.split(".").pop()||"png").toLowerCase();
    var path = uid + "/ttd-" + Date.now() + "." + ext;
    var up = await sb.storage.from("dokumen").upload(path, file, { upsert:true });
    if(up.error) throw up.error;
    return sb.storage.from("dokumen").getPublicUrl(path).data.publicUrl;
  }

  window.DB = {
    configured: configured, sb: sb, STATUS: STATUS, badge: badge,
    AWAL: AWAL, ANTREAN: ANTREAN, LANJUT: LANJUT, ROLE_LABEL: ROLE_LABEL, dalamProses: dalamProses, tteTerakhir: tteTerakhir,
    putuskan: putuskan, selesaikan: selesaikan, revisiKirimUlang: revisiKirimUlang,
    fmtID:fmtID, todayISO:todayISO, addDays:addDays, hariCuti:hariCuti, esc:esc, initials:initials, rupiah:rupiah, BULAN:BULAN,
    login:login, logout:logout, tambahPegawai:tambahPegawai, currentProfile:currentProfile, onAuth:onAuth,
    lupaSandi:lupaSandi, gantiSandiPemulihan:gantiSandiPemulihan,
    updateProfil:updateProfil, listPegawai:listPegawai, hapusPegawai:hapusPegawai,
    getPengaturan:getPengaturan, simpanPengaturan:simpanPengaturan, uploadLegal:uploadLegal,
    pengajuanSaya:pengajuanSaya, semuaPengajuan:semuaPengajuan, buatPengajuan:buatPengajuan,
    hapusPengajuan:hapusPengajuan, setujuiTerbitkan:setujuiTerbitkan,
    uploadDokumen:uploadDokumen, unggahTteFinal:unggahTteFinal, uploadTtdPegawai:uploadTtdPegawai, docUrl:docUrl,
  };
})();

/* Tombol mata "lihat kata sandi" untuk setiap kolom kata sandi (semua halaman memuat db.js). */
(function () {
  var MATA = '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>';
  var CORET = MATA + '<path d="M3 3l18 18"/>';
  function ikon(p) {
    return '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + "</svg>";
  }
  document.querySelectorAll('input[type="password"]').forEach(function (inp) {
    var wrap = document.createElement("div");
    wrap.className = "pw-wrap";
    inp.parentNode.insertBefore(wrap, inp);
    wrap.appendChild(inp);
    var b = document.createElement("button");
    b.type = "button";
    b.className = "pw-eye";
    b.setAttribute("aria-label", "Tampilkan kata sandi");
    b.innerHTML = ikon(MATA);
    b.onclick = function () {
      var lihat = inp.type === "password";
      inp.type = lihat ? "text" : "password";
      b.innerHTML = ikon(lihat ? CORET : MATA);
      b.setAttribute("aria-label", lihat ? "Sembunyikan kata sandi" : "Tampilkan kata sandi");
    };
    wrap.appendChild(b);
  });
})();
