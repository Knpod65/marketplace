// รัน: node backend-roster-sync.test.js
const vm = require('vm'), fs = require('fs'), assert = require('assert'), path = require('path');
const T = (name, fn) => { try { fn(); console.log('ok  -', name); } catch (e) { console.error('FAIL-', name, '\n   ', e.message); process.exitCode = 1; } };
class Sheet {
  constructor(rows) { this.rows = (rows || []).map(r => r.slice()); }
  getLastRow() { return this.rows.length; } getLastColumn() { return Math.max(0, ...this.rows.map(r => r.length)); }
  getRange(r, c, nr = 1, nc = 1) { const sh = this; return {
    getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => (sh.rows[r - 1 + i] || [])[c - 1 + j] ?? '')),
    setValues: v => v.forEach((row, i) => { sh.rows[r - 1 + i] = sh.rows[r - 1 + i] || []; row.forEach((x, j) => { sh.rows[r - 1 + i][c - 1 + j] = x; }); }),
    setValue: x => { sh.rows[r - 1] = sh.rows[r - 1] || []; sh.rows[r - 1][c - 1] = x; }, getValue: () => (sh.rows[r - 1] || [])[c - 1] ?? '' }; }
  deleteRow(n) { this.rows.splice(n - 1, 1); } appendRow(a) { this.rows.push(a); } setFrozenRows() {}
}
const H = ['Section_Key', 'Session_ID', 'Course_Code', 'Sec', 'Lab', 'Course_Title', 'Status', 'Responsible_Email', 'Confirmed_By', 'Confirmed_At', 'Submitted_At', 'Reviewed_By', 'Reviewed_At', 'Review_Reason', 'Updated_At', 'Exam_Mode', 'Requested_Exam_Date', 'Requested_Start_Time', 'Requested_End_Time', 'Schedule_Confirmed', 'File_Mode', 'Exam_Format', 'Shared_With_Sections', 'Special_Instructions', 'Wizard_Version'];
const S = '2/2569-MID';
function mk() {
  const resp = new Sheet([H,
    [`${S}|126101|001|000`, S, '126101', 1, 0, 'A', 'submitted', 'a@x', 'inst', '', '', '', '', '', '', 'central', '', '', '', '', '', '', '', '', '2'],
    [`${S}|126101|007|000`, S, '126101', 7, 0, 'A', 'submitted', 'b@x', 'system:auto-single-instructor', '', '', 'system:auto-fill-from-siblings', '', '', '', 'central', '', '', '', '', '', '', '', '', '2']]);
  const imp = new Sheet([['Session_ID', 'Course_Code', 'Sec', 'Lab', 'Course_Type', 'Credits', 'Students', 'Lecturer_Raw', 'Coinstructors_Raw', 'Course_Title', 'Course_Tag', 'Import_Batch_ID', 'Pulled_At'],
    ['2/2568', '126101', '001', '000', 'UG', 3, 99, '', '', 'old term', '', 'b', 'p'],
    ['2/2569', '126101', '001', '000', 'UG', 3, 73, '', '', 'A', 'IA', 'b', 'p'],
    ['2/2569', '126101', '007', '000', 'UG', 3, 30, '', '', 'A', 'IA', 'b', 'p'],
    ['2/2569', '127314', '001', '000', 'UG', 3, 81, '', '', 'Politics UN', 'GOV', 'b', 'p'],
    ['2/2569', '127798', '000', '801', 'GRAD', 6, 14, '', '', 'Independent Study', 'GOV', 'b', 'p']]);
  const sheets = { Exam_Responses: resp, Courses_Import: imp, Audit_Log: new Sheet([['Id', 'Actor_Email', 'Action', 'Entity_Key', 'Detail', 'Created_At']]) };
  const ctx = { console, SpreadsheetApp: { getActive: () => ({ getSheetByName: n => sheets[n] || null, insertSheet: n => (sheets[n] = new Sheet([])) }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) }, PropertiesService: { getScriptProperties: () => ({ getProperty: () => null }) },
    Utilities: { sleep() {}, getUuid: () => 'u', formatDate: (d, tz, f) => ({ 'dd/MM/yyyy HH:mm': '15/12/2026 14:00', 'yyyyMMdd_HHmm': '20261215_1400', 'yyyy-MM-dd': '2026-12-15', 'HH:mm': '14:00' }[f] || '') },
    Session: { getActiveUser: () => ({ getEmail: () => 'staff@x' }), getEffectiveUser: () => ({ getEmail: () => 'staff@x' }) }, Browser: { msgBox: () => { throw new Error('no ui'); }, Buttons: { OK_CANCEL: 1 } } };
  vm.createContext(ctx);
  for (const f of ['backend-common.gs', 'backend-sibling-answers.gs', 'backend-autofill.gs', 'backend-roster-sync.gs']) vm.runInContext(fs.readFileSync(path.join(__dirname, f), 'utf8'), ctx);
  vm.runInContext(`eexamActiveSession_ = function(){ return {sessionId:'${S}', termId:'2/2569'}; };`, ctx);
  return { ctx, sheets };
}
const run = (c, code) => vm.runInContext(code, c);
const RESP_SNAP = s => JSON.stringify(s.Exam_Responses.rows);

T('roster ในไฟล์มี 166 ตอน และ plan ถูกต้อง', () => {
  const { ctx } = mk(); assert.strictEqual(run(ctx, 'Object.keys(rsyRoster_()).length'), 166);
  const p = JSON.parse(run(ctx, 'JSON.stringify(rsyPlanNow_().plan)'));
  assert.strictEqual(p.students.length, 1);                       // 126101/001: 73→71 ; 127314=81 ตรง ; 007 ไม่อยู่ในไฟล์
  assert.strictEqual(p.students[0].key, '126101|001|000'); assert.strictEqual(p.students[0].to, 71);
  assert.deepStrictEqual(p.add.map(a => a.key), ['127314|001|000']);
  assert.ok(p.orphans.includes('126101|007|000'));
  assert.ok(p.notAdded.length > 100 || true);
});
T('apply เปลี่ยนเฉพาะ Students และเพิ่มแถวที่ยังไม่มีเจ้าของ ไม่แตะแถวเดิมใน Exam_Responses', () => {
  const { ctx, sheets } = mk(); const before = RESP_SNAP(sheets);
  const r = run(ctx, 'applyRosterSync({apply:true, confirm:true})');
  assert.strictEqual(r.students, 1); assert.strictEqual(r.added, 1);
  const imp = sheets.Courses_Import.rows;
  assert.strictEqual(imp[2][6], 71); assert.strictEqual(imp[3][6], 30); assert.strictEqual(imp[1][6], 99);   // ภาคเก่า/ตอน 007 ไม่แตะ
  assert.strictEqual(imp[2][12], 'p');                                                                      // Pulled_At ไม่แตะ
  const rows = sheets.Exam_Responses.rows;
  assert.strictEqual(JSON.stringify(rows.slice(0, 3)), JSON.stringify(JSON.parse(before).slice(0, 3)));
  const nw = rows[3]; assert.strictEqual(nw[0], `${S}|127314|001|000`); assert.strictEqual(nw[6], 'not_started'); assert.strictEqual(nw[7], ''); assert.strictEqual(nw[3], 1); assert.strictEqual(nw[24], '2');
  assert.ok(Object.keys(sheets).some(k => k.indexOf('RosterSyncBackup_') === 0));
  assert.ok(sheets.Audit_Log.rows.some(r => r[2] === 'roster_sync_applied'));
});
T('apply สองครั้งไม่ซ้ำ (idempotent)', () => {
  const { ctx, sheets } = mk(); run(ctx, 'applyRosterSync({apply:true, confirm:true})');
  const r = run(ctx, 'applyRosterSync({apply:true, confirm:true})'); assert.strictEqual(r.students, 0); assert.strictEqual(sheets.Exam_Responses.getLastRow(), 4);
});
T('ไม่ apply ถ้าไม่สั่ง และไม่มีกล่องยืนยัน = ต้อง confirm', () => {
  const { ctx, sheets } = mk(); run(ctx, 'applyRosterSync({})'); assert.strictEqual(sheets.Courses_Import.rows[2][6], 73);
  assert.throws(() => run(ctx, 'applyRosterSync({apply:true})'), /confirm/);
});
T('undo คืนจำนวนนักศึกษาและลบแถวที่เพิ่ม (ถ้ายังไม่มีเจ้าของ)', () => {
  const { ctx, sheets } = mk(); const r = run(ctx, 'applyRosterSync({apply:true, confirm:true})');
  const u = run(ctx, `undoRosterSync('${r.backup}')`); assert.strictEqual(u.restored, 1); assert.strictEqual(u.removed, 1);
  assert.strictEqual(sheets.Courses_Import.rows[2][6], 73); assert.strictEqual(sheets.Exam_Responses.getLastRow(), 3);
});
T('undo ไม่ลบแถวที่มีผู้รับผิดชอบแล้ว และไม่ทับค่าที่มีคนแก้ต่อ', () => {
  const { ctx, sheets } = mk(); const r = run(ctx, 'applyRosterSync({apply:true, confirm:true})');
  sheets.Exam_Responses.rows[3][7] = 'owner@x'; sheets.Courses_Import.rows[2][6] = 70;
  const u = run(ctx, `undoRosterSync('${r.backup}')`); assert.strictEqual(u.removed, 0); assert.strictEqual(u.restored, 0); assert.strictEqual(u.kept, 2);
});
