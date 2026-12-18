// รัน: node backend-staff-entry.test.js — โหลด backend-student-list/sibling/reminder/autofill .gs ใน vm พร้อม mock ของ Apps Script
const vm = require('vm'), fs = require('fs'), assert = require('assert'), path = require('path');
assert.deepStrictEqual = (a, b) => assert.strictEqual(JSON.stringify(a), JSON.stringify(b));
const T = (name, fn) => { try { fn(); console.log('ok  -', name); } catch (e) { console.error('FAIL-', name, '\n   ', e.message); process.exitCode = 1; } };

class Sheet {
  constructor(rows) { this.cells = {}; this.last = 0; (rows || []).forEach((r, i) => r.forEach((v, j) => { this.cells[(i + 1) + ',' + (j + 1)] = v; })); this.last = (rows || []).length; }
  getLastRow() { return this.last; } getLastColumn() { let m = 0; for (const k in this.cells) m = Math.max(m, +k.split(',')[1]); return m; }
  getRange(r, c, nr = 1, nc = 1) { const sh = this; return { getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => sh.cells[(r + i) + ',' + (c + j)] ?? '')),
    setValues: v => { v.forEach((row, i) => row.forEach((x, j) => { sh.cells[(r + i) + ',' + (c + j)] = x; })); sh.last = Math.max(sh.last, r + nr - 1); }, setNumberFormat() {}, clearContent() {} }; }
  appendRow(a) { this.last++; a.forEach((v, j) => { this.cells[this.last + ',' + (j + 1)] = v; }); } setFrozenRows() {} hideSheet() {}
}
const HEAD = ['Section_Key', 'Session_ID', 'Course_Code', 'Sec', 'Lab', 'Course_Title', 'Status', 'Responsible_Email', 'Confirmed_By', 'Confirmed_At', 'Submitted_At', 'Reviewed_By', 'Reviewed_At', 'Review_Reason', 'Updated_At',
  'Exam_Mode', 'Exam_Format', 'Schedule_Confirmed', 'Requested_Exam_Date', 'Requested_Start_Time', 'Requested_End_Time', 'Schedule_Change_Reason', 'Student_Notes', 'Material_Source', 'Print_Sided', 'Staple_Mode', 'Page_Ranges',
  'Bluebooks_Per_Student', 'A4_Per_Student', 'Answer_Sheet_Type', 'Answer_Sheet_Send_For_Grading', 'Material_Notes', 'Draft_Step', 'Auto_Saved_At', 'Room_Type', 'Expected_Room_Count', 'Special_Accommodations',
  'Special_Instructions', 'File_Mode', 'Shared_With_Sections', 'Exam_Question_Type', 'Answer_Sheets_Needed', 'Spare_Percent'];
const S = '2/2569-MID';
const R = (c, sec, st, email, x = {}) => Object.assign({ Section_Key: `${S}|${c}|${sec}|000`, Session_ID: S, Course_Code: c, Sec: sec, Lab: '0', Course_Title: 'T' + c, Status: st, Responsible_Email: email, Confirmed_By: 'system:auto-single-instructor', Student_Notes: 'โน้ตนักศึกษา-' + sec }, x);
const DMY = v => Object.prototype.toString.call(v) === '[object Date]' ? String(v.getDate()).padStart(2, '0') + '/' + String(v.getMonth() + 1).padStart(2, '0') + '/' + v.getFullYear() : 'NOT-DATE:' + v;   // ช่องวันที่ในชีตต้องเป็น Date จริง ไม่ใช่ข้อความ
const CUSTOM = { Exam_Mode: 'central', Exam_Format: 'central', Schedule_Confirmed: 'เลือกวัน/เวลาเอง', Requested_Exam_Date: '18/01/2027', Requested_Start_Time: '12:00', Requested_End_Time: '15:00', File_Mode: 'self', Bluebooks_Per_Student: '40' };
const NOEXAM = { Exam_Mode: 'no_exam', Exam_Format: 'no_exam' };
const DONE = (x) => Object.assign({ Submitted_At: '05/12/2026 10:00', Draft_Step: '7' }, x);
const DATA = [
  // วิชา 100: ตอน 1 ค้าง; ตอน 2,3 ตอบ "ไม่มีสอบ" ตอน 4 ตอบสอบเอง → เสียงข้างมาก = ไม่มีสอบ
  R('100', '1', 'confirmed', 'me@x'), R('100', '2', 'submitted', 'a@x', DONE(NOEXAM)), R('100', '3', 'submitted', 'b@x', DONE(NOEXAM)), R('100', '4', 'submitted', 'c@x', DONE(CUSTOM)),
  // วิชา 200: เสมอกัน (1 ต่อ 1) → ข้าม
  R('200', '1', 'confirmed', 'me@x'), R('200', '2', 'submitted', 'a@x', DONE(NOEXAM)), R('200', '3', 'submitted', 'b@x', DONE(CUSTOM)),
  // วิชา 300: ตอนอื่นเลือกใช้ข้อสอบร่วม → ข้าม
  R('300', '1', 'confirmed', 'me@x'), R('300', '2', 'submitted', 'a@x', DONE(Object.assign({}, CUSTOM, { File_Mode: 'shared', Shared_With_Sections: '1, 2' }))),
  // วิชา 400: ตอนอื่นสอบตามตารางทะเบียน; ตอน 1 มีแถวใน Schedules, ตอน 3 ไม่มี → เติม/ข้าม
  R('400', '1', 'confirmed', 'me@x'), R('400', '3', 'confirmed', 'd@x'),
  R('400', '2', 'submitted', 'a@x', DONE({ Exam_Mode: 'central', Exam_Format: 'central', Schedule_Confirmed: 'ตามตารางทะเบียน', File_Mode: 'later' })),
  // วิชา 500: ไม่มีตอนไหนส่งเลย → ข้าม; วิชา 600: ตอนอื่นส่งแล้วแต่คนละรอบสอบ → ข้าม
  R('500', '1', 'confirmed', 'me@x'), R('600', '1', 'confirmed', 'me@x'), R('600', '2', 'submitted', 'z@x', DONE(Object.assign({}, NOEXAM, { Session_ID: '1/2569-MID', Section_Key: '1/2569-MID|600|2|000' }))),
  // วิชา 800: ตอน 1 อยู่ในตารางสอบทะเบียนแล้ว แต่ตอนอื่นตอบออนไลน์ → ข้าม
  R('800', '1', 'confirmed', 'me@x'), R('800', '2', 'submitted', 'a@x', DONE({ Exam_Mode: 'online', Exam_Format: 'online' })),
  // วิชา 700: ตอนเดียวที่ค้าง ตอนอื่นตอบ custom เหมือนกันสองตอน
  R('700', '1', 'confirmed', 'me@x'), R('700', '2', 'submitted', 'a@x', DONE(CUSTOM)), R('700', '3', 'submitted', 'b@x', DONE(CUSTOM)),
];
function mk(opts = {}) {
  const sheets = { Exam_Responses: new Sheet([HEAD, ...DATA.map(r => HEAD.map(h => r[h] ?? ''))]),
    Exam_Sessions: new Sheet([['Session_ID', 'Term_ID', 'Status', 'Open_At', 'Close_At'], [S, '2/2569', 'open', '01/12/2026 00:00', '13/12/2026 00:00']]),
    Schedules: new Sheet([['Id', 'Session_ID', 'Section_Key', 'Exam_Date', 'Start_Time', 'End_Time', 'Status'], ['1', S, `${S}|400|1|000`, '21/01/2027', '15:30', '18:30', 'confirmed_by_registrar'], ['2', S, `${S}|800|1|000`, '20/01/2027', '12:00', '15:00', 'confirmed_by_registrar']]) };
  const mails = [], ctx = { console, SpreadsheetApp: { getActive: () => ({ getSheetByName: n => sheets[n] || null, insertSheet: n => (sheets[n] = new Sheet([])) }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => null }) },
    Utilities: { sleep() {}, formatDate: (d, tz, f) => ({ 'yyyy-MM-dd': opts.today || '2026-12-13', 'HH:mm': opts.time || '13:00', 'dd/MM/yyyy HH:mm': '13/12/2026 13:00', 'yyyyMMdd_HHmm': '20261213_1300' }[f] || '') },
    Session: { getActiveUser: () => ({ getEmail: () => 'admin@x.ac.th' }), getEffectiveUser: () => ({ getEmail: () => 'admin@x.ac.th' }) } };
  vm.createContext(ctx);
  for (const f of ['backend-common.gs', 'backend-student-list.gs', 'backend-sibling-answers.gs', 'backend-sibling-api.gs', 'backend-reminder-email.gs', 'backend-autofill.gs', 'backend-staff-entry.gs']) vm.runInContext(fs.readFileSync(path.join(__dirname, f), 'utf8'), ctx);
  vm.runInContext(`eexamActiveSession_ = function(){ return {sessionId:'${S}', termId:'2/2569'}; };`, ctx);
  return { ctx, sheets };
}
const run = (c, code) => vm.runInContext(code, c);
const rowOf = (sheets, key) => { const sh = sheets.Exam_Responses; for (let r = 2; r <= sh.getLastRow(); r++) if (sh.cells[r + ',1'] === key) { const o = {}; HEAD.forEach((h, j) => { o[h] = sh.cells[r + ',' + (j + 1)] ?? ''; }); return o; } };
const snapshot = sheets => JSON.stringify(sheets.Exam_Responses.cells);


const ENTRIES = `(function(){ stfEntries_ = function(){ return [
  {course:'100', sec:'1', date:'2027-01-20', start:'12:00', end:'15:00', note:'ห้อง X'},
  {course:'400', sec:'1', date:'2027-01-21', start:'15:30', end:'18:30'},
  {course:'700', sec:'2', date:'2027-01-22', start:'12:00', end:'15:00'},
  {course:'999', sec:'1', date:'2027-01-22', start:'12:00', end:'15:00'},
  {course:'200', sec:'1', date:'2027-01-23', start:'12:00', end:'14:00', hold:'ยืนยันวัน'},
  {course:'100', sec:'2', date:'2027-01-20', start:'12:00', end:'15:00', bluebooks:'35'}
]; }; })();`;
T('แผน: ตามตารางทะเบียน/เลือกเอง, ข้ามไม่พบ/hold/อาจารย์ส่งเองแล้ว', () => {
  const { ctx } = mk(); run(ctx, ENTRIES);
  const p = run(ctx, `stfPlan_(stfEntries_(), ${JSON.stringify(DATA)}, '${S}', {'${S}|400|1|000': {date:'21/01/2027', start:'15:30', end:'18:30'}})`);
  const by = Object.fromEntries(p.changes.map(c => [c.course + '-' + c.label, c.values]));
  assert.strictEqual(by['100-ตอน 1'].Schedule_Confirmed, 'เลือกวัน/เวลาเอง');
  assert.strictEqual(by['100-ตอน 1'].Requested_Exam_Date, '20/01/2027');
  assert.strictEqual(by['100-ตอน 1'].File_Mode, 'later');
  assert.strictEqual(by['100-ตอน 1'].Special_Instructions, 'ห้อง X');
  assert.strictEqual(by['400-ตอน 1'].Schedule_Confirmed, 'ตามตารางทะเบียน');
  assert.strictEqual(by['100-ตอน 2'], undefined);                         // 100 ตอน 2 ส่งเองแล้ว
  const reasons = p.skipped.map(s => s.course + ':' + s.reason.slice(0, 7));
  assert.ok(reasons.some(r => r.startsWith('999:ไม่พบ')), reasons.join('|'));
  assert.ok(reasons.some(r => r.startsWith('200:พักไว้')));
  assert.ok(reasons.some(r => r.startsWith('100:อาจารย์')));
});
T('apply: ต้อง apply+confirm, ลงชื่อผู้รัน, สำรองแถว, audit, ไม่แตะแถวอื่น', () => {
  const { ctx, sheets } = mk(); run(ctx, ENTRIES);
  const before = snapshot(sheets);
  run(ctx, `applyStaffEntries()`); assert.strictEqual(snapshot(sheets), before);                  // ไม่ส่ง apply = แค่ดู
  assert.throws(() => run(ctx, `applyStaffEntries({apply:true})`), /confirm/);
  const res = run(ctx, `applyStaffEntries({apply:true, confirm:true})`);
  assert.strictEqual(res.saved, 2);
  const r = rowOf(sheets, `${S}|100|1|000`);
  assert.strictEqual(r.Status, 'submitted'); assert.strictEqual(r.Confirmed_By, 'admin@x.ac.th'); assert.strictEqual(r.Reviewed_By, 'admin@x.ac.th');
  assert.ok(r.Review_Reason.startsWith('STAFF_ENTRY')); assert.strictEqual(r.File_Mode, 'later'); assert.strictEqual(r.Responsible_Email, 'me@x');
  assert.strictEqual(r.Student_Notes, 'โน้ตนักศึกษา-1');                                           // ไม่แตะคอลัมน์อื่น
  assert.strictEqual(rowOf(sheets, `${S}|200|1|000`).Status, 'confirmed');                         // hold ไม่ถูกเขียน
  assert.strictEqual(rowOf(sheets, `${S}|100|4|000`).Exam_Mode, 'central');                        // แถวอื่นไม่เปลี่ยน
  assert.ok(sheets[res.backup] && sheets[res.backup].getLastRow() === 3);
  const au = sheets.Audit_Log; assert.ok(au && JSON.stringify(au.cells).includes('staff_entry_applied'));
});
T('undo: คืนแถวเดิมจากชีตสำรอง', () => {
  const { ctx, sheets } = mk(); run(ctx, ENTRIES);
  const before = JSON.stringify(rowOf(sheets, `${S}|100|1|000`));
  const res = run(ctx, `applyStaffEntries({apply:true, confirm:true})`);
  assert.notStrictEqual(JSON.stringify(rowOf(sheets, `${S}|100|1|000`)), before);
  run(ctx, `undoStaffEntries('${res.backup}')`);
  assert.strictEqual(JSON.stringify(rowOf(sheets, `${S}|100|1|000`)), before);
  assert.throws(() => run(ctx, `undoStaffEntries('Users')`), /ชีตสำรอง/);
});
T('รายการจริงใน stfEntries_: ไม่มีชื่อ/อีเมลบุคคล, 127341 เป็น dateOnly ไม่มี hold', () => {
  const { ctx } = mk(); const e = run(ctx, `stfEntries_()`);
  assert.ok(JSON.stringify(e).indexOf('@') < 0);
  assert.strictEqual(e.find(x => x.course === '127341').dateOnly, true);
  assert.strictEqual(e.filter(x => x.hold).length, 0);
});
T('เวลาใน Schedules เป็นชนิดเวลา (getValues ได้ Date ปี 1899) ต้องอ่านจากข้อความที่แสดง → ตรงทะเบียน', () => {
  const { ctx, sheets } = mk(); run(ctx, ENTRIES);
  const sh = sheets.Schedules, bad = new Date(1899, 11, 30, 11, 53, 0);
  const orig = sh.getRange.bind(sh);
  sh.getRange = (r, c, nr, nc) => { const g = orig(r, c, nr, nc); return { getValues: () => g.getValues().map(row => row.map((v, j) => (r > 1 && (c + j === 5 || c + j === 6)) ? bad : v)), getDisplayValues: () => g.getValues(), setValues: g.setValues }; };
  const m = run(ctx, `SIB_SCHED_ = null; sibScheduleMap_()`);
  assert.strictEqual(run(ctx, `sibTime_('${'12:00'}')`), '12:00');
  assert.strictEqual(m[`${S}|400|1|000`].start, '15:30');
  assert.strictEqual(run(ctx, `sibTime_(0.5)`), '12:00'); assert.strictEqual(run(ctx, `sibTime_('3:30 PM')`), '15:30');
});
T('dateOnly: ตอนที่อาจารย์ตอบเองแล้วเติมเฉพาะวัน–เวลา ไม่แตะสถานะ/รูปแบบสอบ/ไฟล์/ผู้ยืนยันเดิม', () => {
  const { ctx, sheets } = mk();
  run(ctx, `stfEntries_ = function(){ return [{course:'100', sec:'4', date:'2027-01-23', start:'12:00', end:'14:00', dateOnly:true, note:'นัดเพิ่ม'}]; };`);
  const before = rowOf(sheets, `${S}|100|4|000`);
  assert.strictEqual(before.Status, 'submitted');
  const res = run(ctx, `applyStaffEntries({apply:true, confirm:true})`); assert.strictEqual(res.saved, 1);
  const r = rowOf(sheets, `${S}|100|4|000`);
  assert.strictEqual(DMY(r.Requested_Exam_Date), '23/01/2027'); assert.strictEqual(r.Requested_End_Time, '14:00'); assert.strictEqual(r.Special_Instructions, 'นัดเพิ่ม');
  for (const k of ['Status', 'Exam_Mode', 'Exam_Format', 'File_Mode', 'Confirmed_By', 'Submitted_At', 'Bluebooks_Per_Student', 'Schedule_Confirmed']) assert.strictEqual(r[k], before[k], k);
  assert.strictEqual(r.Reviewed_By, 'admin@x.ac.th');
});
