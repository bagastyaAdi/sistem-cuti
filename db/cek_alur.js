// Cek cepat alur persetujuan 3 jalur (tanpa Supabase): node db/cek_alur.js
global.window = { CUTI_CONFIG: {}, supabase: null };
global.document = { querySelectorAll: () => [] }; // db.js memasang tombol "lihat sandi" saat dimuat
require("../assets/db.js");
const DB = window.DB, S = DB.STATUS, assert = require("assert");

// Ikuti antrean dari status awal jalur sampai Kepegawaian.
function jalan(jalur) {
  const urut = [], next = { [S.MENUNGGU_KABID]: "kabid", [S.MENUNGGU_KADIS]: "kadis", [S.MENUNGGU_SEKDA]: "sekda", [S.MENUNGGU_BUPATI]: "bupati" };
  let st = DB.AWAL[jalur];
  while (next[st]) { const role = next[st]; assert.strictEqual(DB.ANTREAN[role], st); urut.push(role); st = DB.LANJUT[role]; }
  assert.strictEqual(st, DB.ANTREAN.kepegawaian);
  return urut.concat("kepegawaian").join(" > ");
}
assert.strictEqual(jalan("pegawai"), "kabid > kadis > kepegawaian");
assert.strictEqual(jalan("kabid"), "kadis > kepegawaian");
assert.strictEqual(jalan("kadis"), "sekda > bupati > kepegawaian");
assert.strictEqual(DB.AWAL.sekda, undefined);
console.log("alur OK");
