/**
 * Publish.gs — Phase 3b-1: "ตัวเผยแพร่" เตรียมแถวสำหรับ PUB_Search.exam_seat_public จาก v_exam_seat_public ของ Core
 * ส่วนบนเป็นฟังก์ชันล้วน (ทดสอบใน Node) ส่วนล่างเป็นอะแดปเตอร์ Apps Script
 * ตอนนี้มีเฉพาะ dry-run ที่เขียนลง "สำเนา" ของ PUB เท่านั้น — ไม่เขียนไฟล์ PUB จริง (เป็นของขั้น 3b-5 ที่ต้องอนุมัติแยก)
 */
var PUB_COLUMNS = ['student_id', 'student_name', 'course_code', 'sec', 'exam_date', 'exam_date_th', 'start_time', 'end_time',
  'room_code', 'room_name', 'exam_round_id', 'round_label'];

function pubRowKey_(r) {
  return [r.student_id, r.course_code, r.sec, r.exam_date, r.start_time, r.room_code].map(function (x) { return String(x === undefined || x === null ? '' : x).trim(); }).join('|');
}

/**
 * viewRows: แถวของ v_exam_seat_public · existing: แถวปัจจุบันของ PUB (หรือ [])
 * opts.roundLabel (บังคับ): เผยแพร่เฉพาะรอบนี้ (PUB มีรอบเดียวตาม ตั้งค่า!B1)
 * คืน { ok, errors[], warnings[], round, header, rows (อาร์เรย์ 2 มิติ), stats }  — ไม่ใส่ข้อมูลส่วนบุคคลใน errors/warnings
 */
function planPublish(viewRows, existing, opts) {
  opts = opts || {}; existing = existing || [];
  var errors = [], warnings = [];
  var label = String(opts.roundLabel || '').trim();
  if (!label) errors.push('ต้องระบุ roundLabel (รอบที่จะเผยแพร่)');
  var labels = {};
  viewRows.forEach(function (r) { labels[r.round_label] = (labels[r.round_label] || 0) + 1; });
  if (label && !labels[label]) errors.push('ไม่มีแถวของรอบ "' + label + '" ใน Core (มีรอบ: ' + Object.keys(labels).join(', ') + ')');
  var rows = label ? viewRows.filter(function (r) { return r.round_label === label; }) : [];

  var seen = {}, dup = 0, blank = 0;
  rows.forEach(function (r) {
    if (!String(r.student_id || '').trim() || !String(r.course_code || '').trim() || !String(r.exam_date || '').trim() || !String(r.room_name || '').trim()) blank++;
    var k = pubRowKey_(r); if (seen[k]) dup++; seen[k] = 1;
  });
  if (blank) errors.push('มี ' + blank + ' แถวที่ขาดรหัสนักศึกษา/วิชา/วันที่/ห้อง');
  if (dup) errors.push('มี ' + dup + ' แถวซ้ำ (นักศึกษา+วิชา+ตอน+วัน+เวลา+ห้อง)');

  var exRound = existing.filter(function (r) { return !label || String(r.round_label || '').trim() === label; });
  if (exRound.length >= 20 && rows.length < exRound.length * 0.5) {
    errors.push('แถวใหม่ ' + rows.length + ' น้อยกว่า 50% ของ PUB เดิม ' + exRound.length + ' — ไม่เผยแพร่');
  }
  rows = rows.slice().sort(function (a, b) {
    var ka = [a.exam_date, a.start_time, a.course_code, a.sec, a.room_code, a.student_id], kb = [b.exam_date, b.start_time, b.course_code, b.sec, b.room_code, b.student_id];
    for (var i = 0; i < ka.length; i++) { if (ka[i] < kb[i]) return -1; if (ka[i] > kb[i]) return 1; }
    return 0;
  });
  var oldBy = {}; exRound.forEach(function (r) { oldBy[pubRowKey_(r)] = r; });
  var added = 0, changed = 0, same = 0, newKeys = {};
  rows.forEach(function (r) {
    var k = pubRowKey_(r); newKeys[k] = 1; var o = oldBy[k];
    if (!o) { added++; return; }
    var diff = PUB_COLUMNS.some(function (c) { return String(o[c] === undefined ? '' : o[c]).trim() !== String(r[c] === undefined ? '' : r[c]).trim(); });
    if (diff) changed++; else same++;
  });
  var removed = Object.keys(oldBy).filter(function (k) { return !newKeys[k]; }).length;
  if (removed) warnings.push('จะมีแถวที่หายจาก PUB เดิม ' + removed + ' แถว');
  if (changed) warnings.push('จะมีแถวที่ค่าเปลี่ยน ' + changed + ' แถว');
  var otherRounds = Object.keys(labels).filter(function (l) { return l !== label; });
  if (otherRounds.length) warnings.push('Core มีรอบอื่นที่ไม่ถูกเผยแพร่: ' + otherRounds.join(', '));

  return {
    ok: errors.length === 0, errors: errors, warnings: warnings, round: label, header: PUB_COLUMNS.slice(),
    rows: rows.map(function (r) { return PUB_COLUMNS.map(function (c) { return r[c] === undefined || r[c] === null ? '' : String(r[c]); }); }),
    stats: { total: rows.length, added: added, changed: changed, unchanged: same, removed: removed }
  };
}

/* ───────────── อะแดปเตอร์ Apps Script (ไม่ถูกเรียกในเทสต์ Node) ───────────── */

/**
 * Dry-run: อ่านมุมมองจาก Core + เทียบกับ PUB จริง (อ่านอย่างเดียว) แล้วเขียนผลลง "สำเนา" PUB เท่านั้น
 * ต้องตั้ง Script Property: PUB_COPY_ID (ไฟล์สำเนา — ต้องไม่ใช่ไฟล์ PUB จริง), PUB_ROUND_LABEL (เช่น 'กลางภาค 2/2569')
 */
function dryRunPublishPub() {
  return withLock_(function () {
    var live = prop_('SRC_PUB_ID'), copy = prop_('PUB_COPY_ID'), label = prop_('PUB_ROUND_LABEL');
    if (copy === live) throw new Error('PUB_COPY_ID ต้องไม่ใช่ไฟล์ PUB จริง (SRC_PUB_ID)');
    var view = readSheetDisplay_(coreFile_('v_exam_seat_public').getSheetByName('v_exam_seat_public'), PUB_COLUMNS);
    var liveSh = SpreadsheetApp.openById(live).getSheetByName('exam_seat_public');
    var existing = liveSh ? readSheetDisplay_(liveSh, PUB_REQUIRED_HEADERS) : [];
    var plan = planPublish(view, existing, { roundLabel: label });
    var out = { ok: plan.ok, round: plan.round, errors: plan.errors, warnings: plan.warnings, stats: plan.stats, wroteCopy: false };
    if (plan.ok) {
      var ss = SpreadsheetApp.openById(copy), sh = ss.getSheetByName('exam_seat_public') || ss.insertSheet('exam_seat_public');
      sh.clearContents();
      sh.getRange(1, 1, 1, plan.header.length).setValues([plan.header]);
      sh.getRange(2, 1, plan.rows.length, plan.header.length).setNumberFormat('@').setValues(plan.rows);
      var cfg = ss.getSheetByName('ตั้งค่า') || ss.insertSheet('ตั้งค่า');
      cfg.getRange('B1').setValue(plan.round);
      out.wroteCopy = true;
    }
    Logger.log(JSON.stringify(out, null, 1));
    return out;
  });
}

if (typeof module !== 'undefined' && module.exports) { module.exports = { planPublish: planPublish, PUB_COLUMNS: PUB_COLUMNS }; }
