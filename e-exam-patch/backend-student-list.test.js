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
    LockService: { getScriptLock: () => ({ tryLock: () => ctx.__lockFails-- <= 0 ? true : false, waitLock() {}, releaseLock() { ctx.__released++; } }) },
    Utilities: { sleep() { ctx.__slept++; }, formatDate: () => '10/12/2026 13:00' },
    __lockFails: 0, __released: 0, __slept: 0,
  };
  vm.createContext(ctx);
  for (const f of ['backend-common.gs', 'backend-student-list.gs']) vm.runInContext(fs.readFileSync(path.join(__dirname, f), 'utf8'), ctx);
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
T('buildStudentRows_: นับ invalid/duplicate/orphan, รับสกุลว่าง, สร้าง PK และ Created_*', () => {
  const { ctx } = freshContext(); ctx.SRC = SRC; ctx.KNOWN = KNOWN;
  const r = run(ctx, "buildStudentRows_(SRC,'2569-2','2026-12-01T00:00:00.000Z',KNOWN,'admin@x.ac.th')");
  assert.strictEqual(r.rows.length, 4); assert.strictEqual(r.invalid, 1); assert.strictEqual(r.duplicates, 1); assert.strictEqual(r.orphan, 1);
  assert.strictEqual(r.students, 4); assert.strictEqual(r.sections, 3);
  const o = r.rows[1];
  assert.deepStrictEqual([o.studentId, o.firstName, o.lastName, o.courseNo, o.secLec, o.secLab], ['660002', 'สมหญิง', '', '126101', '001', '000']);
  assert.strictEqual(o.studentRowId, 'STU-B20261201000000-00002');
  assert.strictEqual(new Set(r.rows.map(x => x.studentRowId)).size, 4);       // PK ไม่ซ้ำ
  assert.deepStrictEqual([o.Created_By, o.Updated_By, o.Created_At, o.Is_Deleted], ['admin@x.ac.th', 'admin@x.ac.th', '2026-12-01T00:00:00.000Z', '']);
});
T('buildStudentRows_: รับหัว COURESNO (สะกดตามไฟล์ opencourse) และ COURSENO', () => {
  const { ctx } = freshContext();
  ctx.S = [{ ID: '1', NAME: 'ก', COURESNO: '126101', SECLEC: '001', SECLAB: '000' }, { ID: '2', NAME: 'ข', COURSENO: '126101', SECLEC: '001', SECLAB: '000' }];
  assert.strictEqual(run(ctx, "buildStudentRows_(S,'t','2026-12-01T00:00:00Z').rows.length"), 2);
});
T('buildStudentRows_: กัน formula injection ในช่องข้อความอิสระ ไม่แตะรหัส/ตอน', () => {
  const { ctx } = freshContext();
  ctx.S = [{ ID: '1', NAME: '=HYPERLINK("http://x")', SNAME: '+1', COURSENO: '126101', SECLEC: '001', SECLAB: '000', MAJOR: '@SUM(1)', FAC_NAME: '-2' }];
  const r = run(ctx, "buildStudentRows_(S,'t','2026-12-01T00:00:00Z').rows[0]");
  assert.deepStrictEqual([r.firstName, r.lastName, r.major, r.facName], ["'=HYPERLINK(\"http://x\")", "'+1", "'@SUM(1)", "'-2"]);
  assert.strictEqual(run(ctx, "stuUnguard_(\"'=A1\")"), '=A1');
  assert.strictEqual(run(ctx, "stuUnguard_(\"'ปกติ\")"), "'ปกติ");            // ไม่ถอดถ้าไม่ใช่ที่เราใส่
});
T('buildStudentRows_: ปฏิเสธไฟล์ใหญ่เกินเพดาน และ termId ว่าง', () => {
  const { ctx } = freshContext();
  assert.throws(() => run(ctx, "buildStudentRows_(new Array(60001).fill({}),'t','n')"), /เกินเพดาน/);
  assert.throws(() => run(ctx, "buildStudentRows_([],'','n')"), /termId/);
});
T('replaceTermStudents_: soft delete เฉพาะภาคเดียว, แถวเก่าไม่หาย, ภาคอื่นไม่ถูกแตะ, ตอนขึ้นต้น 0 ยังเป็นข้อความ', () => {
  const { ctx, sheets } = freshContext(); ctx.SRC = SRC; ctx.KNOWN = KNOWN;
  ctx.A = run(ctx, "buildStudentRows_(SRC,'2569-2','2026-12-01T00:00:00Z',KNOWN,'a@x').rows");
  ctx.B = run(ctx, "buildStudentRows_([{ID:'1',NAME:'ก',COURSENO:'126101',SECLEC:'001',SECLAB:'000'}],'2569-1','2026-08-01T00:00:00Z').rows");
  run(ctx, "replaceTermStudents_('2569-1',B,'a@x','2026-08-01T00:00:00Z'); replaceTermStudents_('2569-2',A,'a@x','2026-12-01T00:00:00Z');");
  ctx.A2 = run(ctx, "buildStudentRows_(SRC.slice(0,1),'2569-2','2026-12-02T00:00:00Z',KNOWN,'b@x').rows");
  const w = run(ctx, "replaceTermStudents_('2569-2',A2,'b@x','2026-12-02T00:00:00Z')");   // ซิงก์ซ้ำด้วยข้อมูลน้อยลง
  assert.deepStrictEqual(w, { softDeleted: 4, written: 1 });
  const sh = sheets.Students, last = sh.getLastRow();
  assert.strictEqual(last, 1 + 1 + 4 + 1);                                   // header + ภาคเก่า + 4 แถวที่ถูกติดลบ + 1 ใหม่
  const col = n => { for (let c = 1; c <= sh.getLastColumn(); c++) if (sh.cells['1,' + c] === n) return c; };
  const cell = (r, n) => sh.cells[r + ',' + col(n)];
  const deleted = []; for (let r = 2; r <= last; r++) deleted.push(cell(r, 'termId') + ':' + (cell(r, 'Is_Deleted') || '-'));
  assert.deepStrictEqual(deleted, ['2569-1:-', '2569-2:TRUE', '2569-2:TRUE', '2569-2:TRUE', '2569-2:TRUE', '2569-2:-']);
  assert.strictEqual(cell(3, 'Updated_By'), 'b@x'); assert.strictEqual(cell(3, 'Created_By'), 'a@x');
  assert.strictEqual(cell(3, 'secLec'), '001');
  const ids = []; for (let r = 2; r <= last; r++) ids.push(cell(r, 'studentRowId')); assert.strictEqual(new Set(ids).size, ids.length);   // PK ไม่ชนข้ามรอบ
});
T('replaceTermStudents_: ทนต่อการสลับลำดับคอลัมน์ในชีต (อ้างด้วยชื่อหัว)', () => {
  const { ctx, sheets } = freshContext(); ctx.SRC = SRC; ctx.KNOWN = KNOWN;
  run(ctx, "etlPullStudents_('2569-2',KNOWN,'a@x')".replace("etlPullStudents_", "fetchOverloadStudents_ = function(){ return SRC; }; etlPullStudents_"));
  const sh = sheets.Students, W = sh.getLastColumn();
  for (let r = 1; r <= sh.getLastRow(); r++) { const a = sh.cells[r + ',2'], b = sh.cells[r + ',3']; sh.cells[r + ',2'] = b; sh.cells[r + ',3'] = a; }   // สลับ termId/studentId
  ctx.S2 = [{ ID: '777', NAME: 'ใหม่', COURSENO: '126101', SECLEC: '001', SECLAB: '000' }];
  const w = run(ctx, "replaceTermStudents_('2569-2', buildStudentRows_(S2,'2569-2','2026-12-03T00:00:00Z').rows,'c@x','2026-12-03T00:00:00Z')");
  assert.strictEqual(w.softDeleted, 4); assert.strictEqual(w.written, 1); assert.strictEqual(sh.getLastColumn(), W);
});
T('replaceTermStudents_: หัวตารางไม่ครบ → โยน error ชัดเจน (ไม่เขียนมั่ว)', () => {
  const { ctx, sheets } = freshContext(); ctx.SRC = SRC; ctx.KNOWN = KNOWN;
  run(ctx, "fetchOverloadStudents_ = function(){ return SRC; }; etlPullStudents_('2569-2',KNOWN,'a@x')");
  sheets.Students.cells['1,18'] = 'Deleted?';
  assert.throws(() => run(ctx, "etlPullStudents_('2569-2',KNOWN,'a@x')"), /หัวตารางไม่ครบ: Is_Deleted/);
});
T('lock: ล็อกไม่ได้ → ลองใหม่แบบ backoff แล้วโยน error, ปล่อย lock เมื่อสำเร็จ/ล้มเหลว', () => {
  const { ctx } = freshContext();
  ctx.__lockFails = 1;                                                      // ล้มเหลว 1 ครั้งแล้วได้ล็อก
  assert.strictEqual(run(ctx, "eexamLock_(function(){ return 42; })"), 42);
  assert.strictEqual(ctx.__slept, 1); assert.strictEqual(ctx.__released, 1);
  ctx.__lockFails = 99;
  assert.throws(() => run(ctx, "eexamLock_(function(){ return 1; })"), /กรุณาลองใหม่/);
  assert.strictEqual(ctx.__released, 1);                                    // ไม่ได้ล็อกก็ไม่ปล่อย
  ctx.__lockFails = 0;
  assert.throws(() => run(ctx, "eexamLock_(function(){ throw new Error('boom'); })"), /boom/);
  assert.strictEqual(ctx.__released, 2);                                    // ล้มกลางทางยังปล่อย (finally)
});
T('etlPullStudents_: ต้นทางว่าง → โยน error และข้อมูลเดิมไม่หาย/ไม่ถูก soft delete', () => {
  const { ctx, sheets } = freshContext(); ctx.SRC = SRC; ctx.KNOWN = KNOWN;
  run(ctx, "fetchOverloadStudents_ = function(){ return SRC; }; etlPullStudents_('2569-2',KNOWN,'a@x');");
  const before = JSON.stringify(sheets.Students.cells);
  run(ctx, "fetchOverloadStudents_ = function(){ return []; };");
  assert.throws(() => run(ctx, "etlPullStudents_('2569-2',KNOWN,'a@x')"), /ไม่แทนที่ข้อมูลเดิม/);
  assert.strictEqual(JSON.stringify(sheets.Students.cells), before);
});
T('etlPullStudents_: บันทึก Audit_Log โดยไม่มีข้อมูลส่วนบุคคล', () => {
  const { ctx, sheets } = freshContext(); ctx.SRC = SRC; ctx.KNOWN = KNOWN;
  const r = run(ctx, "fetchOverloadStudents_ = function(){ return SRC; }; etlPullStudents_('2569-2',KNOWN,'a@x')");
  assert.strictEqual(r.studentRows, 4); assert.strictEqual(r.replacedRows, 0);
  const au = sheets.Audit_Log; assert.strictEqual(au.cells['2,3'], 'students_synced'); assert.strictEqual(au.cells['2,2'], 'a@x');
  assert(/^LOG-\d+$/.test(au.cells['2,1']));
  ['660001', 'สมชาย', 'ใจดี'].forEach(p => assert(!JSON.stringify(au.cells).includes(p)));
});
T('purgeDeletedStudents_: ล้างเฉพาะแถว soft delete ที่เกินกำหนด', () => {
  const { ctx, sheets } = freshContext(); ctx.SRC = SRC; ctx.KNOWN = KNOWN;
  run(ctx, "fetchOverloadStudents_ = function(){ return SRC; }; etlPullStudents_('2569-2',KNOWN,'a@x');");
  ctx.N = run(ctx, "buildStudentRows_(SRC.slice(0,1),'2569-2','2026-12-02T00:00:00Z',KNOWN,'a@x').rows");
  run(ctx, "replaceTermStudents_('2569-2',N,'a@x', new Date(Date.now()-40*86400000).toISOString())");   // 4 แถวถูกลบเมื่อ 40 วันก่อน
  assert.strictEqual(run(ctx, "purgeDeletedStudents_(90,'a@x')").purged, 0);
  assert.strictEqual(run(ctx, "purgeDeletedStudents_(30,'a@x')").purged, 4);
  assert.strictEqual(sheets.Students.getLastRow(), 1 + 1);                  // header + 1 แถว active
});

function withSection(ctx, extra) {
  run(ctx, `
    fetchOverloadStudents_ = function(){ return SRC; };
    etlPullStudents_('2569-2', KNOWN, 'a@x');
    eexamActiveSession_ = function(){ return {sessionId:'MID-2569-2', termId:'2569-2'}; };
    getSectionByKey_ = function(sid,key){ return key==='S1' ? {courseNo:'126101',secLec:'001',secLab:'000',instructorEmails:['a@x.ac.th','co@x.ac.th'],responsibleEmail:'a@x.ac.th'} : null; };
    ${extra}`);
}
T('getSectionStudents: ผู้สอน/ผู้สอนร่วม/แอดมินดูได้ เรียงตามรหัส และ DTO มีเฉพาะ 5 ฟิลด์', () => {
  for (const [who, roles] of [['a@x.ac.th', []], ['co@x.ac.th', []], ['boss@x.ac.th', ['admin']]]) {
    const { ctx } = freshContext(); ctx.SRC = SRC; ctx.KNOWN = KNOWN;
    withSection(ctx, `requireUser_ = function(t){ return {email:'${who}',roles:${JSON.stringify(roles)}}; };`);
    const r = run(ctx, "getSectionStudents('tok','S1')");
    assert.deepStrictEqual(r.map(x => x.studentId), ['660001', '660002']);
    assert.strictEqual(r[1].name, 'สมหญิง');                                // สกุลว่างไม่มีช่องว่างเกิน
    assert.deepStrictEqual(Object.keys(r[0]).sort(), ['facName', 'major', 'name', 'registType', 'studentId']);
  }
});
T('getSectionStudents: ไม่ส่งแถวที่ soft delete และถอด guard ของชื่อที่ขึ้นต้น = ออกให้ผู้ใช้', () => {
  const { ctx } = freshContext(); ctx.SRC = SRC.concat([{ ID: '660009', NAME: '=1+1', SNAME: 'x', COURSENO: '126101', SECLEC: '001', SECLAB: '000' }]); ctx.KNOWN = KNOWN;
  withSection(ctx, "requireUser_ = function(){ return {email:'boss@x.ac.th',roles:['admin']}; };");
  assert.strictEqual(run(ctx, "getSectionStudents('tok','S1')").find(x => x.studentId === '660009').name, '=1+1 x');
  run(ctx, "fetchOverloadStudents_ = function(){ return SRC.slice(1,2); }; etlPullStudents_('2569-2',KNOWN,'a@x');");   // ซิงก์ใหม่เหลือ 1 คน
  assert.deepStrictEqual(run(ctx, "getSectionStudents('tok','S1')").map(x => x.studentId), ['660002']);
});
T('getSectionStudents: ผู้อื่น/ไม่มี token/ตอนไม่พบ ถูกปฏิเสธ และ Audit_Log ไม่รั่วข้อมูลส่วนบุคคล', () => {
  const { ctx, sheets } = freshContext(); ctx.SRC = SRC; ctx.KNOWN = KNOWN;
  withSection(ctx, "requireUser_ = function(t){ if(!t) throw new Error('UNAUTHENTICATED'); return {email:'other@x.ac.th',roles:['instructor']}; };");
  assert.throws(() => run(ctx, "getSectionStudents('tok','S1')"), /ไม่มีสิทธิ์/);
  assert.throws(() => run(ctx, "getSectionStudents('tok','NOPE')"), /ไม่พบ/);
  assert.throws(() => run(ctx, "getSectionStudents('','S1')"), /UNAUTHENTICATED/);
  assert.throws(() => run(ctx, "getSectionStudents('tok','')"), /ไม่ได้ระบุ/);
  const au = sheets.Audit_Log, actions = [];
  for (let r = 2; r <= au.getLastRow(); r++) actions.push(au.cells[r + ',3']);
  assert.deepStrictEqual(actions, ['students_synced', 'student_list_denied', 'student_list_not_found']);
  const dump = JSON.stringify(au.cells);
  ['660001', 'สมชาย', 'ใจดี'].forEach(p => assert(!dump.includes(p), 'audit leaked ' + p));
});
T('getSectionStudents: ตอนที่ไม่มีนักศึกษาคืน array ว่าง ไม่ error และ audit ผลสำเร็จ', () => {
  const { ctx, sheets } = freshContext(); ctx.SRC = SRC; ctx.KNOWN = KNOWN;
  withSection(ctx, "requireUser_ = function(){ return {email:'boss@x.ac.th',roles:['admin']}; }; getSectionByKey_ = function(){ return {courseNo:'126101',secLec:'009',secLab:'000',instructorEmails:[],responsibleEmail:''}; };");
  assert.deepStrictEqual(run(ctx, "getSectionStudents('tok','S9')"), []);
  assert.strictEqual(sheets.Audit_Log.cells[sheets.Audit_Log.getLastRow() + ',3'], 'student_list_view');
  assert(sheets.Audit_Log.cells[sheets.Audit_Log.getLastRow() + ',5'].endsWith('count=0'));
});
