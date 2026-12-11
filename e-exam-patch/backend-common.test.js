// รัน: node backend-common.test.js — ทดสอบ backend-common.gs (eexamDb_, eexamLock_, eexamActiveSession_, eexamAudit_)
const vm = require('vm'), fs = require('fs'), assert = require('assert'), path = require('path');
assert.deepStrictEqual = (a, b) => assert.strictEqual(JSON.stringify(a), JSON.stringify(b));
const T = (name, fn) => { try { fn(); console.log('ok  -', name); } catch (e) { console.error('FAIL-', name, '\n   ', e.message); process.exitCode = 1; } };
class Sheet {
  constructor(rows) { this.cells = {}; this.last = 0; (rows || []).forEach((r, i) => r.forEach((v, j) => { this.cells[(i + 1) + ',' + (j + 1)] = v; })); this.last = (rows || []).length; }
  getLastRow() { return this.last; } getLastColumn() { let m = 0; for (const k in this.cells) m = Math.max(m, +k.split(',')[1]); return m; }
  getRange(r, c, nr = 1, nc = 1) { const sh = this; return { getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => sh.cells[(r + i) + ',' + (c + j)] ?? '')), setValues: v => { v.forEach((row, i) => row.forEach((x, j) => { sh.cells[(r + i) + ',' + (c + j)] = x; })); sh.last = Math.max(sh.last, r + nr - 1); } }; }
  appendRow(a) { this.last++; a.forEach((v, j) => { this.cells[this.last + ',' + (j + 1)] = v; }); } setFrozenRows() {}
}
function mk(sheets, props = {}, extra = {}) {
  const errors = [], ctx = Object.assign({ console: { log() {}, error: m => errors.push(m) },
    SpreadsheetApp: { getActive: () => ({ getSheetByName: n => sheets[n] || null, insertSheet: n => (sheets[n] = new Sheet([])) }), openById: id => ({ getSheetByName: n => (sheets['@' + id + n] || null), insertSheet() {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] ?? null }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    Utilities: { sleep() {}, formatDate: () => '11/12/2026 09:00', getUuid: () => 'uuid-1' } }, extra);
  vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(__dirname, 'backend-common.gs'), 'utf8'), ctx); return { ctx, errors };
}
const run = (c, code) => vm.runInContext(code, c);

T('Audit_Log จริง: เขียนตามชื่อหัว (ไม่ใช่ตามลำดับ) คอลัมน์อื่นว่าง, Entity_Key = ชนิด:รหัส, ไม่ทับแถวเดิม', () => {
  const real = new Sheet([['Id', 'Actor_Email', 'Action', 'Entity_Key', 'Detail', 'Created_At', 'Old_Value', 'New_Value', 'Reason'], ['old', 'x@x', 'a', 'k', 'd', 'c', '', '', '']]);
  const { ctx } = mk({ Audit_Log: real });
  run(ctx, "eexamAudit_({email:'admin@x.ac.th'}, 'reminders_sent', 'Session', '2/2569-MID', 'sent=8;failed=0')");
  const r = real.last; const cell = c => real.cells[r + ',' + c];
  assert.deepStrictEqual([r, cell(1), cell(2), cell(3), cell(4), cell(5), cell(6), cell(7) ?? ''], [3, 'uuid-1', 'admin@x.ac.th', 'reminders_sent', 'Session:2/2569-MID', 'sent=8;failed=0', '11/12/2026 09:00', '']);
  assert.strictEqual(real.cells['2,1'], 'old');
});
T('Audit_Log: หัวสลับลำดับก็ยังลงถูกคอลัมน์; หัวไม่ครบ → ไม่ล้มงานหลัก แต่บันทึก error; ไม่มีชีต → สร้างด้วยหัวจริง', () => {
  const sw = new Sheet([['Created_At', 'Detail', 'Entity_Key', 'Action', 'Actor_Email', 'Id']]); const a = mk({ Audit_Log: sw });
  run(a.ctx, "eexamAudit_({email:'u@x'}, 'act', 'E', '-', 'det')");
  assert.deepStrictEqual([1, 2, 3, 4, 5, 6].map(c => sw.cells['2,' + c]), ['11/12/2026 09:00', 'det', 'E', 'act', 'u@x', 'uuid-1']);
  const bad = new Sheet([['Id', 'Who']]); const b = mk({ Audit_Log: bad });
  assert.doesNotThrow(() => run(b.ctx, "eexamAudit_({email:'u@x'}, 'a', 'E', 'k', 'd')")); assert(/หัวตารางไม่ครบ/.test(b.errors.join()) && bad.last === 1);
  const sheets = {}; const c = mk(sheets); run(c.ctx, "eexamAudit_(null, 'act', 'E', 'k', 'd')");
  assert.deepStrictEqual([sheets.Audit_Log.cells['1,2'], sheets.Audit_Log.cells['2,2'], sheets.Audit_Log.cells['2,4']], ['Actor_Email', 'system', 'E:k']);
});
T('รอบที่เปิด: อ่านจาก Exam_Sessions (Status=open) ตามชื่อหัว', () => {
  const sh = new Sheet([['Session_ID', 'Term_ID', 'Status'], ['A', '1/1', 'paused'], ['B', '2/2', 'open']]);
  assert.deepStrictEqual(run(mk({ Exam_Sessions: sh }).ctx, 'eexamActiveSession_()'), { sessionId: 'B', termId: '2/2' });
  assert.strictEqual(run(mk({ Exam_Sessions: new Sheet([['Session_ID', 'Status'], ['A', 'paused']]) }).ctx, 'eexamActiveSession_()'), null);
});
T('ฐานข้อมูล: ใช้ DB_SPREADSHEET_ID เปิดด้วย ID (สคริปต์ standalone), ไม่ตั้งใช้ชีตที่ผูกอยู่, ไม่มีทั้งคู่ → error ชัดเจน', () => {
  assert.strictEqual(run(mk({}, { DB_SPREADSHEET_ID: 'abc' }).ctx, "eexamDb_().getSheetByName('X')"), null);
  assert.doesNotThrow(() => run(mk({}).ctx, 'eexamDb_()'));
  assert.throws(() => run(mk({}, {}, { SpreadsheetApp: { getActive: () => null } }).ctx, 'eexamDb_()'), /DB_SPREADSHEET_ID/);
});
T('ล็อก: ได้ล็อกแล้วปล่อยเสมอ แม้งานโยน error; ล็อกไม่ได้ครบทุกรอบ → error', () => {
  let released = 0, fails = 0; const lockApi = { LockService: { getScriptLock: () => ({ tryLock: () => (fails-- > 0 ? false : true), releaseLock() { released++; } }) } };
  const { ctx } = mk({}, {}, lockApi);
  assert.strictEqual(run(ctx, 'eexamLock_(function(){ return 7; })'), 7); assert.strictEqual(released, 1);
  assert.throws(() => run(ctx, "eexamLock_(function(){ throw new Error('boom'); })"), /boom/); assert.strictEqual(released, 2);
  fails = 99; assert.throws(() => run(ctx, 'eexamLock_(function(){ return 1; })'), /ประมวลผล/);
});
