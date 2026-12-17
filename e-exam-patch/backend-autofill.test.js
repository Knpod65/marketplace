// รัน: node backend-autofill.test.js — โหลด backend-student-list/sibling/reminder/autofill .gs ใน vm พร้อม mock ของ Apps Script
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
const HEAD = ['Section_Key', 'Session_ID', 'Course_Code', 'Sec', 'Lab', 'Course_Title', 'Status', 'Responsible_Email', 'Confirmed_By', 'Submitted_At', 'Reviewed_By', 'Reviewed_At', 'Review_Reason', 'Updated_At',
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
    Session: { getActiveUser: () => ({ getEmail: () => 'admin@x.ac.th' }) } };
  vm.createContext(ctx);
  for (const f of ['backend-common.gs', 'backend-student-list.gs', 'backend-sibling-answers.gs', 'backend-sibling-api.gs', 'backend-reminder-email.gs', 'backend-autofill.gs']) vm.runInContext(fs.readFileSync(path.join(__dirname, f), 'utf8'), ctx);
  vm.runInContext(`eexamActiveSession_ = function(){ return {sessionId:'${S}', termId:'2/2569'}; };`, ctx);
  return { ctx, sheets };
}
const run = (c, code) => vm.runInContext(code, c);
const rowOf = (sheets, key) => { const sh = sheets.Exam_Responses; for (let r = 2; r <= sh.getLastRow(); r++) if (sh.cells[r + ',1'] === key) { const o = {}; HEAD.forEach((h, j) => { o[h] = sh.cells[r + ',' + (j + 1)] ?? ''; }); return o; } };
const snapshot = sheets => JSON.stringify(sheets.Exam_Responses.cells);

T('แผน: เสียงข้างมาก → การจัดสอบ → ตารางทะเบียน → ไม่จัดสอบ; ข้ามเมื่อตัดสินไม่ได้', () => {
  const { ctx } = mk(); ctx.ROWS = DATA;
  const plan = run(ctx, `afPlan_(ROWS, '${S}', {'${S}|400|1|000': {date:'21/01/2027', start:'15:30', end:'18:30'}, '${S}|800|1|000': {date:'20/01/2027', start:'12:00', end:'15:00'}})`);
  const by = Object.fromEntries(plan.fills.map(f => [f.course + '-' + f.label, f]));
  assert.deepStrictEqual(plan.fills.map(f => f.course + ':' + f.kind), ['100:copy', '300:arrangement', '400:copy', '500:no_exam', '600:no_exam', '800:copy', '700:copy']);
  assert.deepStrictEqual(by['100-ตอน 1'].from, ['ตอน 2', 'ตอน 3']);
  assert.strictEqual(by['100-ตอน 1'].values.Exam_Mode, 'no_exam'); assert.strictEqual(by['700-ตอน 1'].values.Requested_Exam_Date, '18/01/2027');
  assert.deepStrictEqual([by['300-ตอน 1'].values.Exam_Mode, by['300-ตอน 1'].values.File_Mode, by['300-ตอน 1'].values.Requested_Exam_Date, 'Shared_With_Sections' in by['300-ตอน 1'].values], ['central', 'later', '18/01/2027', false]);   // ไฟล์ร่วมไม่คัดลอก
  assert.deepStrictEqual([by['800-ตอน 1'].values.Exam_Mode, by['800-ตอน 1'].values.Requested_Exam_Date], ['online', '']);   // ตอนอื่นออนไลน์ → คัดลอกออนไลน์ แม้ตอนนี้มีวันในตารางทะเบียน (เช่น 140104)
  assert.deepStrictEqual(Object.keys(by['500-ตอน 1'].values), ['Exam_Mode', 'Exam_Format']);
  const why = Object.fromEntries(plan.skipped.map(s => [s.course + '-' + s.label, s.reason]));
  assert.deepStrictEqual(Object.keys(why), ['200-ตอน 1', '400-ตอน 3']);
  assert(/ไม่เหมือนกัน.*เท่ากัน/.test(why['200-ตอน 1']) && /ไม่มีวัน–เวลา/.test(why['400-ตอน 3']));
});
T('จริง: คำตอบเต็มเสมอเพราะต่างกันแค่ไฟล์ แต่การจัดสอบตรงกัน → เติมเฉพาะการจัดสอบ; 140104-like: ตอนอื่นออนไลน์ + ทะเบียนมีวัน → คัดลอกออนไลน์', () => {
  const { ctx } = mk();
  const REG = { Exam_Mode: 'central', Exam_Format: 'central', Schedule_Confirmed: 'ตามตารางทะเบียน', Requested_Exam_Date: '21/01/2027', Requested_Start_Time: '15:30', Requested_End_Time: '18:30' };
  const rows = [R('900', '4', 'confirmed', 'x@x'), R('900', '1', 'submitted', 'a@x', DONE(Object.assign({}, REG, { File_Mode: 'later' }))),
    R('900', '2', 'submitted', 'b@x', DONE(Object.assign({}, REG, { File_Mode: 'shared', Shared_With_Sections: 'เหมือนกันทุก section' }))),
    R('900', '5', 'submitted', 'c@x', DONE(Object.assign({}, REG, { File_Mode: 'shared', Shared_With_Sections: '1' }))),
    R('950', '5', 'confirmed', 'x@x'), R('950', '701', 'submitted', 'a@x', DONE({ Exam_Mode: 'online', Exam_Format: 'online' }))];
  ctx.ROWS = rows;
  const plan = run(ctx, `afPlan_(ROWS, '${S}', {'${S}|900|4|000': {date:'21/01/2027', start:'15:30', end:'18:30'}, '${S}|950|5|000': {date:'20/01/2027', start:'12:00', end:'15:00'}})`);
  assert.deepStrictEqual(plan.fills.map(f => f.course + ':' + f.kind), ['900:arrangement', '950:copy']);
  assert.deepStrictEqual([plan.fills[0].values.Requested_Exam_Date, plan.fills[0].values.File_Mode, plan.fills[0].groupSize], ['21/01/2027', 'later', 3]);
  assert.strictEqual(plan.fills[1].values.Exam_Mode, 'online');
  assert.strictEqual(plan.skipped.length, 0);
});
T('previewAutoFill และ apply ที่ไม่ได้สั่ง apply:true ไม่เขียนอะไรเลย', () => {
  const { ctx, sheets } = mk(); const before = snapshot(sheets);
  assert.strictEqual(run(ctx, 'previewAutoFill().fills'), 7);
  run(ctx, 'applyAutoFillFromSiblings()'); run(ctx, 'applyAutoFillFromSiblings({confirm:true})');
  assert.strictEqual(snapshot(sheets), before); assert.strictEqual(sheets.Audit_Log, undefined);
});
T('กั้น: ก่อนวันครบกำหนดไม่ทำ (ยกเว้น force), ต้องยืนยัน', () => {
  const early = mk({ today: '2026-12-12', time: '23:58' });
  assert.throws(() => run(early.ctx, 'applyAutoFillFromSiblings({apply:true, confirm:true})'), /ยังไม่ถึงวันครบกำหนด/);
  const onTime = mk({ today: '2026-12-12', time: '23:59' });                                  // เวลา 23:59 ยังไม่เลย
  assert.throws(() => run(onTime.ctx, 'applyAutoFillFromSiblings({apply:true, confirm:true})'), /ยังไม่ถึงวันครบกำหนด/);
  const late = mk({ today: '2026-12-13', time: '00:00' });
  assert.throws(() => run(late.ctx, 'applyAutoFillFromSiblings({apply:true})'), /ไม่มีกล่องยืนยัน/);
  assert.strictEqual(run(late.ctx, 'applyAutoFillFromSiblings({apply:true, confirm:true})').filled, 7);
});
T('เติมจริง: เขียนคำตอบ+เครื่องหมาย, ไม่แตะผู้รับผิดชอบ/บันทึกนักศึกษา/ตอนที่ข้าม, สำรองแถวเดิม, Audit_Log, รันซ้ำไม่ซ้ำซ้อน', () => {
  const { ctx, sheets } = mk({ today: '2026-12-13' });
  const originalOf = k => rowOf(sheets, k);
  const o100 = originalOf(`${S}|100|1|000`), o200 = originalOf(`${S}|200|1|000`);
  const r = run(ctx, 'applyAutoFillFromSiblings({apply:true, confirm:true})');
  assert.deepStrictEqual([r.filled, r.skipped, r.backup], [7, 2, 'AutoFillBackup_20261213_1300']);
  const f = rowOf(sheets, `${S}|100|1|000`);
  assert.deepStrictEqual([f.Status, f.Exam_Mode, f.Submitted_At, f.Reviewed_By, f.Draft_Step], ['submitted', 'no_exam', '13/12/2026 13:00', 'system:auto-fill-from-siblings', '7']);
  assert(f.Review_Reason.startsWith('AUTO_FILL จาก ตอน 2, ตอน 3'));
  assert.deepStrictEqual([f.Responsible_Email, f.Student_Notes, f.Confirmed_By, f.Section_Key], [o100.Responsible_Email, o100.Student_Notes, o100.Confirmed_By, o100.Section_Key]);
  const c7 = rowOf(sheets, `${S}|700|1|000`); assert.deepStrictEqual([DMY(c7.Requested_Exam_Date), c7.Requested_Start_Time, c7.File_Mode, c7.Bluebooks_Per_Student], ['18/01/2027', '12:00', 'self', '40']);
  assert.deepStrictEqual(rowOf(sheets, `${S}|200|1|000`), o200);                                                       // ตอนที่ข้ามไม่ถูกแตะ
  assert.strictEqual(rowOf(sheets, `${S}|100|2|000`).Reviewed_By, '');                                                 // ตอนที่ส่งแล้วไม่ถูกแตะ
  const bk = sheets.AutoFillBackup_20261213_1300; assert.strictEqual(bk.getLastRow(), 1 + 7); assert.strictEqual(bk.cells['2,7'], 'confirmed');
  const au = sheets.Audit_Log; assert.strictEqual(au.cells[au.last + ',3'], 'autofill_applied'); assert(au.cells[au.last + ',5'].includes('filled=7'));
  assert.strictEqual(run(ctx, 'applyAutoFillFromSiblings({apply:true, confirm:true})').filled, 0);                    // รันซ้ำ: ตอนที่เติมแล้วเป็น submitted
});
T('ย้อนกลับ: คืนแถวเดิมทั้งแถวจากชีตสำรอง และป้องกันชื่อชีต/หัวตารางไม่ตรง', () => {
  const { ctx, sheets } = mk({ today: '2026-12-13' }); const before = snapshot(sheets);
  const { backup } = run(ctx, 'applyAutoFillFromSiblings({apply:true, confirm:true})'); assert.notStrictEqual(snapshot(sheets), before);
  assert.strictEqual(run(ctx, `undoAutoFillFromSiblings('${backup}')`).restored, 7);
  assert.strictEqual(snapshot(sheets), before);
  assert.throws(() => run(ctx, "undoAutoFillFromSiblings('Exam_Responses')"), /ขึ้นต้นด้วย AutoFillBackup_/);
  sheets[backup].cells['1,3'] = 'Changed'; assert.throws(() => run(ctx, `undoAutoFillFromSiblings('${backup}')`), /หัวตารางของชีตสำรองไม่ตรง/);
});
T('หัวตารางไม่ครบ → error ชัดเจน; ไม่มีรอบที่เปิด → error', () => {
  const { ctx, sheets } = mk(); sheets.Exam_Responses.cells['1,13'] = 'Review_Reasonx';
  assert.throws(() => run(ctx, 'previewAutoFill()'), /หัวตารางไม่ครบ: Review_Reason/);
  const n = mk(); run(n.ctx, 'eexamActiveSession_ = function(){ return null; };'); assert.throws(() => run(n.ctx, 'previewAutoFill()'), /ไม่มีรอบสอบที่เปิดใช้งาน/);
});
T('ไม่มีตอนอื่นให้อิง + มีวันทะเบียน: อาจารย์กรอกวิชาอื่นแล้ว → ไม่จัดสอบ; ยังไม่กรอกอะไร → ตามตารางทะเบียน; ที่ระบบเติมเองไม่นับว่ากรอก', () => {
  const { ctx } = mk();
  const rows = [R('960', '1', 'confirmed', 'p@x'), R('961', '1', 'submitted', 'p@x', DONE(CUSTOM)),                    // p กรอกวิชา 961 แล้ว
    R('962', '1', 'confirmed', 'q@x'), R('963', '1', 'submitted', 'q@x', DONE(Object.assign({}, NOEXAM, { Reviewed_By: 'system:auto-fill-from-siblings' }))),   // q ถูกระบบเติมให้ ไม่นับ
    R('964', '1', 'confirmed', 'r@x'), R('965', '1', 'confirmed', 'r@x'),                                          // r ยังไม่กรอกอะไร
    R('966', '1', 'confirmed', 'P@X, z@x')];                                                                        // หลายอีเมล/ตัวพิมพ์ต่าง ใช้ได้
  ctx.ROWS = rows;
  const off = k => `'${S}|${k}|1|000': {date:'20/01/2027', start:'12:00', end:'15:00'}`;
  const plan = run(ctx, `afPlan_(ROWS, '${S}', {${['960', '962', '964', '965', '966'].map(off).join(',')}})`);
  const by = Object.fromEntries(plan.fills.map(f => [f.course, f.kind + ':' + f.values.Exam_Mode]));
  assert.deepStrictEqual(by, { '960': 'no_exam:no_exam', '962': 'registrar:central', '964': 'registrar:central', '965': 'registrar:central', '966': 'no_exam:no_exam' });
  assert(plan.fills.find(f => f.course === '960').reasonText.includes('กรอกวิชาอื่นแล้ว'));
});
T('กติการะดับวิชา: registrar = ใช้ตารางทะเบียนทุกตอน แม้อาจารย์กรอกวิชาอื่นแล้ว; mode:self_arranged = ทำตามตอนที่ตอบจัดสอบเอง ไม่ใช่ไม่มีสอบ', () => {
  const { ctx } = mk();
  const rows = [R('970', '1', 'confirmed', 'p@x'), R('970', '2', 'confirmed', 'q@x'), R('971', '1', 'submitted', 'p@x', DONE(CUSTOM)),
    R('980', '1', 'confirmed', 'x@x'), R('980', '2', 'submitted', 'a@x', DONE(NOEXAM)), R('980', '3', 'submitted', 'b@x', DONE({ Exam_Mode: 'self_arranged', Exam_Format: 'self_arranged', File_Mode: 'self', Bluebooks_Per_Student: '30' }))];
  ctx.ROWS = rows;
  const off = k => `'${S}|${k}|1|000': {date:'23/01/2027', start:'12:00', end:'15:00'}`;
  const plan = run(ctx, `afPlan_(ROWS, '${S}', {${off('970')}, '${S}|970|2|000': {date:'23/01/2027', start:'12:00', end:'15:00'}}, {'970': 'registrar', '980': 'mode:self_arranged'})`);
  const by = Object.fromEntries(plan.fills.map(f => [f.course + '-' + f.label, f]));
  assert.deepStrictEqual([by['970-ตอน 1'].kind, by['970-ตอน 1'].values.Requested_Exam_Date, by['970-ตอน 1'].values.File_Mode], ['registrar', '23/01/2027', 'later']);   // p กรอกวิชาอื่นแล้ว แต่กติกาวิชาชนะ
  assert.strictEqual(by['970-ตอน 2'].kind, 'registrar');
  assert.deepStrictEqual([by['980-ตอน 1'].kind, by['980-ตอน 1'].values.Exam_Mode, by['980-ตอน 1'].values.File_Mode, 'Bluebooks_Per_Student' in by['980-ตอน 1'].values], ['arrangement', 'self_arranged', 'later', false]);
  assert.strictEqual(plan.skipped.length, 0);
  // ค่าเริ่มต้นของโค้ดจริง: มีเฉพาะรหัสวิชา
  assert.deepStrictEqual(run(ctx, 'AF.RULES'), { '126330': 'registrar', '128310': 'mode:self_arranged' });
});
