// รัน: node backend-sibling-answers.test.js  — โหลด backend-student-list.gs (adapters) + backend-sibling-answers.gs ใน vm พร้อม mock ของ Apps Script
const vm = require('vm'), fs = require('fs'), assert = require('assert'), path = require('path');
assert.deepStrictEqual = (a, b) => assert.strictEqual(JSON.stringify(a), JSON.stringify(b));   // ค่าจาก vm คนละ realm
const T = (name, fn) => { try { fn(); console.log('ok  -', name); } catch (e) { console.error('FAIL-', name, '\n   ', e.message); process.exitCode = 1; } };

class Sheet {
  constructor(rows) { this.rows = rows; }
  getLastRow() { return this.rows.length; } getLastColumn() { return Math.max(...this.rows.map(r => r.length)); }
  getRange(r, c, nr = 1, nc = 1) { const rows = this.rows; return { getValues: () => rows.slice(r - 1, r - 1 + nr).map(x => Array.from({ length: nc }, (_, j) => x[c - 1 + j] ?? '')) }; }
}
const HEAD = ['Section_Key', 'Session_ID', 'Course_Code', 'Sec', 'Lab', 'Status', 'Responsible_Email', 'Exam_Mode', 'Exam_Format', 'Schedule_Confirmed',
  'Requested_Exam_Date', 'Requested_Start_Time', 'Requested_End_Time', 'File_Mode', 'Shared_With_Sections', 'Special_Instructions', 'Submitted_At',
  'Student_Notes', 'Material_Notes', 'Bluebooks_Per_Student', 'A4_Per_Student', 'Other_Material_Label', 'Other_Material_Qty', 'Answer_Sheet_Type'];
const row = o => HEAD.map(h => o[h] ?? '');
const DATA = [
  { Section_Key: '100|1', Session_ID: 'S1', Course_Code: '100', Sec: '1', Lab: '0', Status: 'confirmed', Responsible_Email: 'me@x.ac.th' },
  { Section_Key: '100|2', Session_ID: 'S1', Course_Code: '100', Sec: '2', Lab: '0', Status: 'submitted', Responsible_Email: 'bob.private@x.ac.th', Exam_Mode: 'central', Exam_Format: 'central',
    Schedule_Confirmed: 'เลือกวัน/เวลาเอง', Requested_Exam_Date: '20/12/2026', Requested_Start_Time: '9:00', Requested_End_Time: '12:00', File_Mode: 'later',
    Special_Instructions: 'ใช้เครื่องคิดเลขได้', Student_Notes: 'นศ. รหัส 660001 ขอสอบแยกห้อง', Bluebooks_Per_Student: '1', Submitted_At: '09/12/2026 15:30' },
  { Section_Key: '100|3', Session_ID: 'S1', Course_Code: '100', Sec: '3', Lab: '0', Status: 'submitted', Responsible_Email: 'carol@x.ac.th', Exam_Mode: 'no_exam', Submitted_At: '08/12/2026 10:00' },
  { Section_Key: '100|4', Session_ID: 'S1', Course_Code: '100', Sec: '4', Lab: '0', Status: 'confirmed', Responsible_Email: 'dave@x.ac.th', Exam_Mode: 'central', File_Mode: 'self' },   // ยังไม่ส่ง ต้องไม่โผล่
  { Section_Key: '100|L802', Session_ID: 'S1', Course_Code: '100', Sec: '0', Lab: '802', Status: 'submitted', Responsible_Email: 'erin@x.ac.th', Exam_Mode: 'other', Exam_Format: 'สอบในเวลาเรียน', File_Mode: 'shared', Shared_With_Sections: '1, 2', Special_Instructions: 'ไม่ควรแสดงสำหรับโหมดอื่น ๆ' },
  { Section_Key: '100|9', Session_ID: 'S0', Course_Code: '100', Sec: '9', Lab: '0', Status: 'submitted', Responsible_Email: 'old@x.ac.th', Exam_Mode: 'online' },   // คนละรอบสอบ
  { Section_Key: '200|1', Session_ID: 'S1', Course_Code: '200', Sec: '1', Lab: '0', Status: 'submitted', Responsible_Email: 'me@x.ac.th', Exam_Mode: 'online' },   // ของฉันแต่ตอบแล้ว
  { Section_Key: '200|2', Session_ID: 'S1', Course_Code: '200', Sec: '2', Lab: '0', Status: 'submitted', Responsible_Email: 'frank@x.ac.th', Exam_Mode: 'online' },
  { Section_Key: '300|1', Session_ID: 'S1', Course_Code: '300', Sec: '1', Lab: '0', Status: 'confirmed', Responsible_Email: 'me@x.ac.th' },
  { Section_Key: '300|2', Session_ID: 'S1', Course_Code: '300', Sec: '2', Lab: '0', Status: 'confirmed', Responsible_Email: 'gina@x.ac.th' },   // ไม่มีใครตอบ
  { Section_Key: '400|1', Session_ID: 'S1', Course_Code: '400', Sec: '1', Lab: '0', Status: 'confirmed', Responsible_Email: 'zed@x.ac.th' },    // ไม่ใช่ของฉัน
  { Section_Key: '400|2', Session_ID: 'S1', Course_Code: '400', Sec: '2', Lab: '0', Status: 'submitted', Responsible_Email: 'zed2@x.ac.th', Exam_Mode: 'online' },
];
function ctxWith(rows, head = HEAD, extra = {}) {
  const sheets = Object.assign({ Exam_Responses: new Sheet([head, ...rows.map(r => head.map(h => r[h] ?? ''))]) }, extra);
  const ctx = { console, SpreadsheetApp: { getActive: () => ({ getSheetByName: n => sheets[n] || null }) } };
  vm.createContext(ctx);
  for (const f of ['backend-common.gs', 'backend-student-list.gs', 'backend-sibling-answers.gs', 'backend-sibling-api.gs']) vm.runInContext(fs.readFileSync(path.join(__dirname, f), 'utf8'), ctx);
  vm.runInContext(`eexamActiveSession_ = function(){ return {sessionId:'S1', termId:'2569-2'}; };
    requireUser_ = function(t){ if(!t) throw new Error('UNAUTHENTICATED'); return {email: t, roles: []}; };`, ctx);
  return ctx;
}
const run = (c, code) => vm.runInContext(code, c);

T('แสดงเฉพาะตอนอื่นที่ส่งแล้วของวิชาเดียวกัน ในรอบเดียวกัน เฉพาะตอนของฉันที่ยังไม่ตอบ', () => {
  const m = run(ctxWith(DATA), "listSiblingAnswers('me@x.ac.th')");
  assert.deepStrictEqual(Object.keys(m), ['100|1']);                                   // 200|1 ตอบแล้ว, 300|1 ไม่มีคนตอบ, 400|* ไม่ใช่ของฉัน
  assert.deepStrictEqual(m['100|1'].map(x => x.label), ['ตอน 2', 'ตอน 3', 'ตอน 802']);   // ตอน 4 (ร่าง) และรอบ S0 ไม่โผล่
});
T('DTO: เลือกวันเอง / ไม่มีสอบ / อื่น ๆ + แชร์ไฟล์', () => {
  const [a, b, c] = run(ctxWith(DATA), "listSiblingAnswers('me@x.ac.th')")['100|1'];
  assert.deepStrictEqual([a.examMode, a.date, a.start, a.end, a.scheduleSource, a.fileMode, a.specialInstructions], ['central', '2026-12-20', '09:00', '12:00', 'custom', 'later', 'ใช้เครื่องคิดเลขได้']);
  assert.deepStrictEqual([a.materials.answerBooklet, a.materials.answerBookletQty, a.materials.none], [true, 1, false]);
  assert.deepStrictEqual([b.examMode, b.date, b.fileMode, b.materials.none], ['no_exam', '', '', true]);
  assert.deepStrictEqual([c.examMode, c.examFormatOther, c.fileMode, c.sharedSections, c.specialInstructions], ['other', 'สอบในเวลาเรียน', 'shared', '1, 2', '']);
});
T('ความเป็นส่วนตัว: ไม่ส่งอีเมล/ชื่อผู้ตอบ, Student_Notes, รหัสนักศึกษา', () => {
  const json = JSON.stringify(run(ctxWith(DATA), "listSiblingAnswers('me@x.ac.th')"));
  ['bob.private', 'carol@', 'erin@', '660001', 'ขอสอบแยกห้อง', '@x.ac.th'].forEach(p => assert(!json.includes(p), 'leaked ' + p));
  assert(!/Responsible_Email|Student_Notes|Section_Key/.test(json));
});
T('ผู้ใช้ที่ไม่มีตอนค้างได้ {} / ไม่มี token โยน UNAUTHENTICATED / ไม่มีรอบที่เปิดได้ {}', () => {
  const c = ctxWith(DATA);
  assert.deepStrictEqual(run(c, "listSiblingAnswers('nobody@x.ac.th')"), {});
  assert.throws(() => run(c, "listSiblingAnswers('')"), /UNAUTHENTICATED/);
  run(c, "eexamActiveSession_ = function(){ return null; };");
  assert.deepStrictEqual(run(c, "listSiblingAnswers('me@x.ac.th')"), {});
});
T('อีเมลไม่สนตัวพิมพ์ และสลับลำดับคอลัมน์ในชีตได้ (อ้างด้วยชื่อหัว)', () => {
  const head = HEAD.slice().reverse();
  const m = run(ctxWith(DATA.map(r => Object.assign({}, r, r.Responsible_Email === 'me@x.ac.th' ? { Responsible_Email: 'Me@X.ac.th' } : {})), head), "listSiblingAnswers('me@x.ac.th')");
  assert.deepStrictEqual(Object.keys(m), ['100|1']); assert.strictEqual(m['100|1'].length, 3);
});
T('หัวตารางไม่ครบ → error ชัดเจน', () => {
  const head = HEAD.filter(h => h !== 'Exam_Mode');
  assert.throws(() => run(ctxWith(DATA, head), "listSiblingAnswers('me@x.ac.th')"), /หัวตารางไม่ครบ: Exam_Mode/);
});
T('sibDate_/sibTime_: Date, dd/mm/yyyy, ISO, ค่าแปลก', () => {
  const c = ctxWith(DATA);
  assert.strictEqual(run(c, "sibDate_('5/1/2027')"), '2027-01-05'); assert.strictEqual(run(c, "sibDate_('2027-01-05T00:00:00Z')"), '2027-01-05');
  assert.strictEqual(run(c, "sibDate_(new Date(2027,0,5))"), '2027-01-05'); assert.strictEqual(run(c, "sibDate_('พรุ่งนี้')"), '');
  assert.strictEqual(run(c, "sibTime_('9:05:00')"), '09:05'); assert.strictEqual(run(c, "sibTime_('')"), '');
});

T('ป้ายตอนเรียกว่า "ตอน" เสมอ: ตอนปกติ / เฉพาะเลขแล็บ / มีทั้งสองเลข', () => {
  const c = ctxWith(DATA);
  assert.strictEqual(run(c, "sibLabel_({Sec:'2',Lab:'0'})"), 'ตอน 2'); assert.strictEqual(run(c, "sibLabel_({Sec:'0',Lab:'803'})"), 'ตอน 803');
  assert.strictEqual(run(c, "sibLabel_({Sec:'001',Lab:'002'})"), 'ตอน 1-2'); assert.strictEqual(run(c, "sibLabel_({Sec:'000',Lab:'004'})"), 'ตอน 4');
});
T('สอบในตารางแต่ไม่ได้เลือกวันเอง: ใช้วัน–เวลาจริงจากชีต Schedules (ไม่ใช่ข้อความกลาง ๆ) และไม่มีแถว = ว่าง', () => {
  const rows = [
    { Section_Key: 'K0', Session_ID: 'S1', Course_Code: '500', Sec: '1', Lab: '0', Status: 'confirmed', Responsible_Email: 'me@x.ac.th' },
    { Section_Key: 'K1', Session_ID: 'S1', Course_Code: '500', Sec: '2', Lab: '0', Status: 'submitted', Responsible_Email: 'a@x', Exam_Mode: 'central', Schedule_Confirmed: 'ตามตารางทะเบียน' },
    { Section_Key: 'K2', Session_ID: 'S1', Course_Code: '500', Sec: '3', Lab: '0', Status: 'submitted', Responsible_Email: 'b@x', Exam_Mode: 'central', Schedule_Confirmed: 'ตามตารางทะเบียน' }];
  const sched = new Sheet([['Id', 'Session_ID', 'Section_Key', 'Exam_Date', 'Start_Time', 'End_Time', 'Status'], ['1', 'S1', 'K1', '21/01/2027', '15:30', '18:30', 'confirmed_by_registrar']]);
  const [a, b] = run(ctxWith(rows, HEAD, { Schedules: sched }), "listSiblingAnswers('me@x.ac.th')")['K0'];
  assert.deepStrictEqual([a.date, a.start, a.end, a.scheduleSource], ['2027-01-21', '15:30', '18:30', 'registrar']);
  assert.deepStrictEqual([b.date, b.start, b.scheduleSource], ['', '', 'registrar']);
});
