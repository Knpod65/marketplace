// รัน: node backend-student-list.test.js   (ไม่ต้องติดตั้งอะไร)  — โหลด backend-student-list.gs ใน vm พร้อม mock ของ Apps Script
const vm = require('vm'), fs = require('fs'), assert = require('assert'), path = require('path');

class Range {
  constructor(sh, r, c, nr, nc) { Object.assign(this, { sh, r, c, nr, nc }); }
  getValues() { const o = []; for (let i = 0; i < this.nr; i++) { const row = []; for (let j = 0; j < this.nc; j++) row.push(this.sh.cells[(this.r + i) + ',' + (this.c + j)] ?? ''); o.push(row); } return o; }
  setValues(v) { for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) { let x = v[i][j]; if (this.sh.textFmt[(this.r + i) + ',' + (this.c + j)] && typeof x === 'number') throw new Error('number written to text cell'); this.sh.cells[(this.r + i) + ',' + (this.c + j)] = x; } this.sh.last = Math.max(this.sh.last, this.r + this.nr - 1); return this; }
  setNumberFormat(f) { if (f === '@') for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) this.sh.textFmt[(this.r + i) + ',' + (this.c + j)] = true; return this; }
  clearContent() { for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) delete this.sh.cells[(this.r + i) + ',' + (this.c + j)]; this.sh.last = Math.min(this.sh.last, this.r - 1); return this; }
}
class Sheet {
  constructor() { this.cells = {}; this.last = 0; this.textFmt = {}; }
  getLastRow() { return this.last; } getLastColumn() { let m = 0; for (const k in this.cells) m = Math.max(m, +k.split(',')[1]); return m; }
  getRange(r, c, nr = 1, nc = 1) { return new Range(this, r, c, nr, nc); }
  appendRow(a) { this.last++; a.forEach((v, j) => this.cells[this.last + ',' + (j + 1)] = v); }
  setFrozenRows() {} hideSheet() {}
}
function freshContext() {
  const sheets = {};
  const ctx = {
    console,
    SpreadsheetApp: { getActive: () => ({ getSheetByName: n => sheets[n] || null, insertSheet: n => (sheets[n] = new Sheet()) }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'backend-student-list.gs'), 'utf8'), ctx);
  return { ctx, sheets };
}
const run = (c, code) => vm.runInContext(code, c);
// ค่าจาก vm มี prototype คนละ realm จึงเทียบผ่าน JSON
assert.deepStrictEqual = (a, b) => assert.strictEqual(JSON.stringify(a), JSON.stringify(b));
const T = (name, fn) => { try { fn(); console.log('ok  -', name); } catch (e) { console.error('FAIL-', name, '\n   ', e.message); process.exitCode = 1; } };

const SRC = [
  { ID: '660001', NAME: 'สมชาย', SNAME: 'ใจดี', COURSENO: 126101, SECLEC: '001', SECLAB: '000', TYPE_REGIST: 'S', MAJOR: 'IR', FAC_ID: '27', FAC_NAME: 'การเมือง' },
  { ID: '660002', NAME: 'สมหญิง', SNAME: '', COURSENO: '126101', SECLEC: 1, SECLAB: 0, TYPE_REGIST: 'S', MAJOR: '', FAC_ID: '27', FAC_NAME: 'การเมือง' },   // สกุลว่าง/ตอนเป็นตัวเลข
  { ID: '660001', NAME: 'สมชาย', SNAME: 'ใจดี', COURSENO: '126101', SECLEC: '001', SECLAB: '000' },                                                  // ซ้ำ
  { ID: '', NAME: 'x', COURSENO: '126101', SECLEC: '001', SECLAB: '000' },                                                                           // ไม่มีรหัส
  { ID: '660003', NAME: 'สมศรี', SNAME: 'เก่ง', COURSENO: '999999', SECLEC: '001', SECLAB: '000' },                                                  // ตอนกำพร้า
  { id: '660004', name: 'ตัวพิมพ์เล็ก', sname: 'ทดสอบ', courseno: '127100', seclec: '002', seclab: '000' },                                           // หัวคอลัมน์ตัวพิมพ์เล็ก
];
const KNOWN = { '126101|001|000': true, '126101|001|000x': true, '127100|002|000': true };

T('normalize: รหัสวิชา/ตอนเติมศูนย์, ไม่ตัดค่าที่ยาวกว่า', () => {
  const { ctx } = freshContext();
  assert.strictEqual(run(ctx, "stuSec_(1)"), '001'); assert.strictEqual(run(ctx, "stuSec_('0')"), '000');
  assert.strictEqual(run(ctx, "stuSec_('801')"), '801'); assert.strictEqual(run(ctx, "stuSec_(1.0)"), '001');
  assert.strictEqual(run(ctx, "stuCourse_(126101)"), '126101'); assert.strictEqual(run(ctx, "stuCourse_('1234')"), '001234');
});
T('buildStudentRows_: นับ invalid/duplicate/orphan และรับสกุลว่าง', () => {
  const { ctx } = freshContext(); ctx.SRC = SRC; ctx.KNOWN = KNOWN;
  const r = run(ctx, "buildStudentRows_(SRC,'2569-2','2026-12-01T00:00:00Z',KNOWN)");
  assert.strictEqual(r.rows.length, 4); assert.strictEqual(r.invalid, 1); assert.strictEqual(r.duplicates, 1); assert.strictEqual(r.orphan, 1);
  assert.strictEqual(r.students, 4); assert.strictEqual(r.sections, 3);
  assert.deepStrictEqual(r.rows[1].slice(1, 7), ['660002', 'สมหญิง', '', '126101', '001', '000']);
});
T('buildStudentRows_: ปฏิเสธไฟล์ใหญ่เกินเพดาน และ termId ว่าง', () => {
  const { ctx } = freshContext();
  assert.throws(() => run(ctx, "buildStudentRows_(new Array(60001).fill({}),'t','n')"), /เกินเพดาน/);
  assert.throws(() => run(ctx, "buildStudentRows_([],'','n')"), /termId/);
});
T('replaceTermStudents_: แทนเฉพาะภาคเดียว ภาคอื่นไม่หาย ตอนที่ขึ้นต้น 0 ยังเป็นข้อความ', () => {
  const { ctx, sheets } = freshContext(); ctx.SRC = SRC; ctx.KNOWN = KNOWN;
  const a = run(ctx, "buildStudentRows_(SRC,'2569-2','t1',KNOWN)").rows;
  const b = run(ctx, "buildStudentRows_([{ID:'1',NAME:'ก',COURSENO:'126101',SECLEC:'001',SECLAB:'000'}],'2569-1','t0')").rows;
  ctx.A = a; ctx.B = b;
  run(ctx, "replaceTermStudents_('2569-1',B); replaceTermStudents_('2569-2',A);");
  let w = run(ctx, "replaceTermStudents_('2569-2',A.slice(0,1))");   // ซิงก์ซ้ำด้วยข้อมูลน้อยลง
  assert.deepStrictEqual(w, { kept: 1, written: 1 });
  assert.strictEqual(sheets.Students.getLastRow(), 3);               // header + ภาคเก่า 1 + ภาคใหม่ 1
  assert.strictEqual(sheets.Students.cells['2,6'], '001');
});
T('etlPullStudents_: ต้นทางว่าง → โยน error และข้อมูลเดิมไม่หาย', () => {
  const { ctx, sheets } = freshContext(); ctx.SRC = SRC; ctx.KNOWN = KNOWN;
  run(ctx, "fetchOverloadStudents_ = function(){ return SRC; }; etlPullStudents_('2569-2',KNOWN);");
  const before = sheets.Students.getLastRow();
  run(ctx, "fetchOverloadStudents_ = function(){ return []; };");
  assert.throws(() => run(ctx, "etlPullStudents_('2569-2',KNOWN)"), /ไม่แทนที่ข้อมูลเดิม/);
  assert.strictEqual(sheets.Students.getLastRow(), before);
});

function withSection(ctx, extra) {
  run(ctx, `
    fetchOverloadStudents_ = function(){ return SRC; };
    etlPullStudents_('2569-2', KNOWN);
    getActiveSession_ = function(){ return {sessionId:'MID-2569-2', termId:'2569-2'}; };
    getSectionByKey_ = function(sid,key){ return key==='S1' ? {courseNo:'126101',secLec:'001',secLab:'000',instructorEmails:['a@x.ac.th','co@x.ac.th'],responsibleEmail:'a@x.ac.th'} : null; };
    ${extra}`);
}
T('getSectionStudents: ผู้สอน/ผู้สอนร่วม/แอดมินดูได้ และเรียงตามรหัส', () => {
  for (const [who, roles] of [['a@x.ac.th', []], ['co@x.ac.th', []], ['boss@x.ac.th', ['admin']]]) {
    const { ctx } = freshContext(); ctx.SRC = SRC; ctx.KNOWN = KNOWN;
    withSection(ctx, `requireUser_ = function(t){ return {email:'${who}',roles:${JSON.stringify(roles)}}; };`);
    const r = run(ctx, "getSectionStudents('tok','S1')");
    assert.deepStrictEqual(r.map(x => x.studentId), ['660001', '660002']);
    assert.strictEqual(r[1].name, 'สมหญิง');                         // สกุลว่างไม่มีช่องว่างเกิน
  }
});
T('getSectionStudents: ผู้อื่น/ไม่มี token/ตอนไม่พบ ถูกปฏิเสธ และมี audit โดยไม่มีข้อมูลส่วนบุคคล', () => {
  const { ctx, sheets } = freshContext(); ctx.SRC = SRC; ctx.KNOWN = KNOWN;
  withSection(ctx, "requireUser_ = function(t){ if(!t) throw new Error('UNAUTHENTICATED'); return {email:'other@x.ac.th',roles:['instructor']}; };");
  assert.throws(() => run(ctx, "getSectionStudents('tok','S1')"), /ไม่มีสิทธิ์/);
  assert.throws(() => run(ctx, "getSectionStudents('tok','NOPE')"), /ไม่พบ/);
  assert.throws(() => run(ctx, "getSectionStudents('','S1')"), /UNAUTHENTICATED/);
  assert.throws(() => run(ctx, "getSectionStudents('tok','')"), /ไม่ได้ระบุ/);
  const audit = sheets.Audit_StudentView, results = [];
  for (let r = 2; r <= audit.getLastRow(); r++) results.push(audit.cells[r + ',6']);
  assert.deepStrictEqual(results, ['denied', 'not_found']);
  const dump = JSON.stringify(audit.cells);
  ['660001', 'สมชาย', 'ใจดี'].forEach(p => assert(!dump.includes(p), 'audit leaked ' + p));
});
T('getSectionStudents: ตอนที่ไม่มีนักศึกษาคืน array ว่าง ไม่ error', () => {
  const { ctx } = freshContext(); ctx.SRC = SRC; ctx.KNOWN = KNOWN;
  withSection(ctx, "requireUser_ = function(){ return {email:'boss@x.ac.th',roles:['admin']}; }; getSectionByKey_ = function(){ return {courseNo:'126101',secLec:'009',secLab:'000',instructorEmails:[],responsibleEmail:''}; };");
  assert.deepStrictEqual(run(ctx, "getSectionStudents('tok','S9')"), []);
});
