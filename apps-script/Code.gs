/**
 * Gerbang Sheet untuk Portal Pre/Post Test CX IAS PASTI.
 * Deploy sebagai Web app (Execute as: Me, Access: Anyone). Sheet tetap privat.
 * Script Properties: APPS_SCRIPT_SECRET (sama dengan env Vercel).
 * BELUM diuji terhadap Sheet nyata: jalankan setup() lalu uji di salinan Sheet + form dulu.
 */
var TAB_PRE = 'PRE TEST PASTI - TALLY';   // nama tab yang ditulis Tally
var TAB_POST = 'POST TEST PASTI - TALLY'; // nama tab yang ditulis Tally
var TAB_PROGRESS = 'Progress';
var TAB_VALIDASI = 'Validasi';
var PROGRESS_COLS = ['nip', 'nama', 'nama_norm', 'unit', 'station', 'kode_cabang', 'hp', 'mulai_at', 'materi_at', 'jti_pre', 'jti_post'];
var ACTIONS = ['get', 'create', 'materi', 'tally', 'cari'];

function setup() {
  var ss = SpreadsheetApp.getActive();
  var p = ss.getSheetByName(TAB_PROGRESS) || ss.insertSheet(TAB_PROGRESS);
  if (p.getLastRow() === 0) p.appendRow(PROGRESS_COLS);
  p.getRange(1, 1, p.getMaxRows(), 1).setNumberFormat('@'); // NIP sebagai teks
  p.getRange(1, 7, p.getMaxRows(), 1).setNumberFormat('@'); // HP sebagai teks (nol di depan tetap)
  if (!ss.getSheetByName(TAB_VALIDASI)) ss.insertSheet(TAB_VALIDASI);
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('rebuildValidasi').timeBased().everyMinutes(5).create();
}

function doPost(e) {
  try {
    var req = JSON.parse(e.postData.contents);
    var secret = PropertiesService.getScriptProperties().getProperty('APPS_SCRIPT_SECRET');
    if (!secret || !verify_(req, secret)) return out_({ ok: false });
    if (ACTIONS.indexOf(req.aksi) < 0) return out_({ ok: false });
    var lock = LockService.getScriptLock();
    if (req.aksi === 'cari') return out_({ ok: true, data: related_(req.payload.nip) });
    if (req.aksi === 'tally' || req.aksi === 'get') {
      return out_({ ok: true, data: req.aksi === 'get' ? getProgress_(req.payload.nip) : tally_(req.payload.nip) });
    }
    if (!lock.tryLock(10000)) return out_({ ok: false, busy: true });
    try {
      if (req.aksi === 'create') return out_({ ok: true, data: create_(req.payload) });
      if (req.aksi === 'materi') return out_({ ok: true, data: materi_(req.payload) });
    } finally { lock.releaseLock(); }
  } catch (err) { return out_({ ok: false }); }
}

function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function verify_(req, secret) {
  if (Math.abs(Date.now() - Number(req.ts)) > 60000) return false;
  var body = JSON.stringify({ aksi: req.aksi, payload: req.payload });
  var raw = Utilities.computeHmacSha256Signature(req.ts + '.' + body, secret);
  var hex = raw.map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
  return hex === req.sig;
}

function progressSheet_() { return SpreadsheetApp.getActive().getSheetByName(TAB_PROGRESS); }

function rowToObj_(r) {
  return {
    nip: String(r[0]), nama: r[1], namaNorm: r[2], unit: r[3], station: r[4], kodeCabang: r[5], hp: String(r[6]),
    mulaiAt: String(r[7]), materiAt: r[8] ? String(r[8]) : undefined, jtiPre: r[9], jtiPost: r[10] || undefined
  };
}

function findRow_(nip) {
  var s = progressSheet_(), n = s.getLastRow();
  if (n < 2) return 0;
  var col = s.getRange(2, 1, n - 1, 1).getValues();
  for (var i = 0; i < col.length; i++) if (String(col[i][0]) === String(nip)) return i + 2;
  return 0;
}

function getProgress_(nip) {
  var row = findRow_(nip);
  return row ? rowToObj_(progressSheet_().getRange(row, 1, 1, PROGRESS_COLS.length).getValues()[0]) : null;
}

// No Pegawai berkerabat: yang pendek (min. 6 digit) adalah ekor dari yang panjang.
function related_(nip) {
  var s = progressSheet_(), n = s.getLastRow(), x = String(nip), out = [];
  if (n < 2) return out;
  var vals = s.getRange(2, 1, n - 1, PROGRESS_COLS.length).getValues();
  vals.forEach(function (r) {
    var y = String(r[0]);
    if (y === x) return;
    var sh = y.length <= x.length ? y : x, lo = y.length <= x.length ? x : y;
    if (sh.length >= 6 && lo.length > sh.length && lo.slice(-sh.length) === sh) out.push(rowToObj_(r));
  });
  return out;
}

function create_(p) {
  var existing = getProgress_(p.identity.nip);
  if (existing) return existing; // pertama menang
  var i = p.identity;
  progressSheet_().appendRow([String(i.nip), i.nama, p.namaNorm, i.unit, i.station, i.kodeCabang || '', String(i.hp), new Date().toISOString(), '', p.jtiPre, '']);
  return getProgress_(i.nip);
}

function materi_(p) {
  var row = findRow_(p.nip);
  if (!row) throw new Error('tidak ada');
  var s = progressSheet_();
  if (!s.getRange(row, 9).getValue()) {
    s.getRange(row, 9).setValue(new Date().toISOString());
    s.getRange(row, 11).setValue(p.jtiPost);
  }
  return getProgress_(p.nip);
}

// Baris Tally dihitung sah bila No Pegawai dan token sama dengan baris Progress.
function tallyRows_(tab) {
  var s = SpreadsheetApp.getActive().getSheetByName(tab);
  if (!s || s.getLastRow() < 2) return [];
  var v = s.getDataRange().getValues(), h = v[0];
  var iNip = h.indexOf('nip') >= 0 ? h.indexOf('nip') : h.indexOf('No Pegawai'), iTok = h.indexOf('token'), iSkor = h.indexOf('Skor');
  return v.slice(1).map(function (r) { return { nip: String(r[iNip]).replace(/\s/g, ''), token: String(r[iTok] || ''), skor: iSkor >= 0 ? Number(r[iSkor]) : undefined }; });
}

function tally_(nip) {
  var p = getProgress_(nip);
  if (!p) return { pre: false, post: false };
  var pre = tallyRows_(TAB_PRE).filter(function (r) { return r.nip === String(nip) && r.token === p.jtiPre; })[0];
  var post = p.jtiPost ? tallyRows_(TAB_POST).filter(function (r) { return r.nip === String(nip) && r.token === p.jtiPost; })[0] : null;
  return { pre: !!pre, post: !!post, skorPre: pre ? pre.skor : undefined, skorPost: post ? post.skor : undefined };
}

function neutral_(v) { v = String(v == null ? '' : v); return /^[=+\-@\t\r]/.test(v) ? "'" + v : v; }

/** Tab Validasi: status tiap NIP; sel dinetralkan karena tab Tally tidak tepercaya. */
function rebuildValidasi() {
  var ss = SpreadsheetApp.getActive(), s = ss.getSheetByName(TAB_VALIDASI);
  var pre = tallyRows_(TAB_PRE), post = tallyRows_(TAB_POST);
  var prog = {}, nips = {};
  var ps = progressSheet_();
  if (ps.getLastRow() > 1) ps.getRange(2, 1, ps.getLastRow() - 1, PROGRESS_COLS.length).getValues().forEach(function (r) { var o = rowToObj_(r); prog[o.nip] = o; nips[o.nip] = 1; });
  pre.concat(post).forEach(function (r) { nips[r.nip] = 1; });
  var rows = [['nip', 'nama', 'pre_ada', 'post_ada', 'jti_sah_pre', 'jti_sah_post', 'jti_ganda', 'status']];
  Object.keys(nips).forEach(function (n) {
    var p = prog[n], pr = pre.filter(function (r) { return r.nip === n; }), po = post.filter(function (r) { return r.nip === n; });
    var okPre = !!p && pr.some(function (r) { return r.token === p.jtiPre; });
    var okPost = !!p && !!p.jtiPost && po.some(function (r) { return r.token === p.jtiPost; });
    var ganda = pr.length > 1 || po.length > 1;
    var status = !p ? 'di luar alur' : ganda ? 'jti ganda' : (okPre && okPost) ? 'lengkap' : okPre ? 'pre saja' : okPost ? 'post saja' : (pr.length || po.length) ? 'di luar alur' : 'belum';
    rows.push([neutral_(n), neutral_(p ? p.nama : ''), pr.length > 0, po.length > 0, okPre, okPost, ganda, status]);
  });
  s.clearContents();
  s.getRange(1, 1, rows.length, rows[0].length).setValues(rows);
}
