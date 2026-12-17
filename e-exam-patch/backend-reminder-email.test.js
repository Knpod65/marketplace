// รัน: node backend-reminder-email.test.js — โหลด backend-student-list.gs + backend-sibling-answers.gs + backend-reminder-email.gs ใน vm พร้อม mock ของ Apps Script
const vm = require('vm'), fs = require('fs'), assert = require('assert'), path = require('path');
assert.deepStrictEqual = (a, b) => assert.strictEqual(JSON.stringify(a), JSON.stringify(b));
const T = (name, fn) => { try { fn(); console.log('ok  -', name); } catch (e) { console.error('FAIL-', name, '\n   ', e.message); process.exitCode = 1; } };

class Sheet {
  constructor(rows) { this.cells = {}; this.last = 0; (rows || []).forEach((r, i) => r.forEach((v, j) => { this.cells[(i + 1) + ',' + (j + 1)] = v; })); this.last = (rows || []).length; }
  getLastRow() { return this.last; } getLastColumn() { let m = 0; for (const k in this.cells) m = Math.max(m, +k.split(',')[1]); return m; }
  getRange(r, c, nr = 1, nc = 1) { const sh = this; return { getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => sh.cells[(r + i) + ',' + (c + j)] ?? '')),
    setValues: v => { v.forEach((row, i) => row.forEach((x, j) => { sh.cells[(r + i) + ',' + (c + j)] = x; })); sh.last = Math.max(sh.last, r + nr - 1); return this; }, setNumberFormat() { return this; }, clearContent() { return this; } }; }
  appendRow(a) { this.last++; a.forEach((v, j) => { this.cells[this.last + ',' + (j + 1)] = v; }); } setFrozenRows() {} hideSheet() {}
}
const HEAD = ['Section_Key', 'Session_ID', 'Course_Code', 'Sec', 'Lab', 'Course_Title', 'Status', 'Responsible_Email', 'Exam_Mode', 'Exam_Format', 'Schedule_Confirmed',
  'Requested_Exam_Date', 'Requested_Start_Time', 'Requested_End_Time', 'File_Mode', 'Shared_With_Sections', 'Special_Instructions', 'Submitted_At',
  'Student_Notes', 'Material_Notes', 'Bluebooks_Per_Student', 'A4_Per_Student', 'Other_Material_Label', 'Other_Material_Qty', 'Answer_Sheet_Type'];
const S = '2/2569-MID';
const R = (course, sec, lab, title, status, email, extra = {}) => Object.assign({ Section_Key: `${S}|${course}|${sec}|${lab}`, Session_ID: S, Course_Code: course, Sec: sec, Lab: lab,
  Course_Title: title, Status: status, Responsible_Email: email }, extra);
const CENTRAL = (d, a, b) => ({ Exam_Mode: 'central', Exam_Format: 'central', Schedule_Confirmed: 'เลือกวัน/เวลาเอง', Requested_Exam_Date: d, Requested_Start_Time: a, Requested_End_Time: b });
const DATA = [
  R('128305', '1', '0', 'Planning in Public Sector', 'submitted', 'worrapong.t@cmu.ac.th', Object.assign(CENTRAL('18/01/2027', '12:00', '15:00'), { File_Mode: 'self', Bluebooks_Per_Student: '45', A4_Per_Student: '0', Answer_Sheet_Type: 'not_use', Submitted_At: '10/12/2026 12:49' })),
  R('128306', '1', '0', 'Public Finance Administration', 'submitted', 'worrapong.t@cmu.ac.th', Object.assign(CENTRAL('19/01/2027', '12:00', '15:00'), { File_Mode: 'self', Bluebooks_Per_Student: '40', Submitted_At: '10/12/2026 12:51' })),
  R('128470', '0', '4', 'Cooperative Education <script>alert(1)</script>', 'confirmed', 'worrapong.t@cmu.ac.th'),
  R('128470', '0', '6', 'Cooperative Education', 'submitted', 'pojjana@cmu.ac.th', { Exam_Mode: 'no_exam', Exam_Format: 'no_exam', Submitted_At: '03/12/2026 20:58' }),
  R('128470', '0', '9', 'Cooperative Education', 'submitted', 'thitiwut@cmu.ac.th', { Exam_Mode: 'no_exam', Exam_Format: 'no_exam', Submitted_At: '02/12/2026 10:08' }),
  R('128470', '0', '5', 'Cooperative Education', 'confirmed', 'panom@cmu.ac.th'),
  R('128798', '0', '803', 'Independent Study', 'confirmed', 'worrapong.t@cmu.ac.th'),
  R('128798', '0', '804', 'Independent Study', 'submitted', 'udomchoke@cmu.ac.th', { Exam_Mode: 'no_exam', Submitted_At: '02/12/2026 09:33' }),
  R('128798', '0', '810', 'Independent Study', 'submitted', 'thitiwut@cmu.ac.th', { Exam_Mode: 'no_exam', Submitted_At: '02/12/2026 10:08' }),
  // อาจารย์ที่ค้างโดยไม่มีตอนอื่นกรอก และอาจารย์ที่ครบแล้ว
  R('126101', '1', '0', 'Intro IR', 'confirmed', 'sirada@cmu.ac.th'), R('126101', '2', '0', 'Intro IR', 'confirmed', 'benj@cmu.ac.th'),
  R('127202', '1', '0', 'Western Political Philosophy', 'submitted', 'wanpat@cmu.ac.th', Object.assign(CENTRAL('20/01/2027', '15:30', '18:30'), { File_Mode: 'later', Special_Instructions: 'ใช้พจนานุกรมได้', Submitted_At: '03/12/2026 07:45' })),
  R('999999', '1', '0', 'Other session', 'confirmed', 'old@cmu.ac.th', { Session_ID: '1/2569-MID' }),
];
function mk(opts = {}) {
  const sheets = { Exam_Responses: new Sheet([HEAD, ...DATA.map(r => HEAD.map(h => r[h] ?? ''))]), Users: new Sheet([['Email', 'Name', 'Role', 'Active'], ['worrapong.t@cmu.ac.th', 'ผศ.ดร.วรพงศ์ ตระการศิรินนท์', 'instructor', 'TRUE']]),
    Exam_Sessions: new Sheet([['Session_ID', 'Term_ID', 'Session_Type', 'Name', 'Open_At', 'Close_At', 'Status', 'Phase', 'Files_Close_At'], [S, '2/2569', 'MID', 'กลางภาค 2/69', opts.openAt ?? '01/12/2026 00:00', opts.closeAt ?? '13/12/2026 00:00', 'open', 'auto', '30/12/2026 00:00']]) };
  const props = Object.assign({}, opts.props || {}), mails = [], ctx = { console, SpreadsheetApp: { getActive: () => ({ getSheetByName: n => sheets[n] || null, insertSheet: n => (sheets[n] = new Sheet([])) }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = v; }, setProperties: o => Object.assign(props, o) }) },
    MailApp: { sendEmail: o => { if (opts.failFor && o.to === opts.failFor) throw new Error('boom'); mails.push(Object.assign({ via: 'MailApp' }, o)); }, getRemainingDailyQuota: () => opts.quota ?? 100 },
    GmailApp: { getAliases: () => opts.aliases ?? ['dept@x.ac.th'], sendEmail: (to, subject, body, o) => { if (opts.failFor && to === opts.failFor) throw new Error('boom'); mails.push(Object.assign({ via: 'GmailApp', to, subject, body }, o)); } },
    Utilities: { sleep() {}, formatDate: (d, tz, f) => ({ yyyyMMdd: '20261210', 'yyyy-MM-dd': '2026-12-10', 'HH:mm': '13:00' }[f] || '10/12/2026 13:00') },
    Session: { getActiveUser: () => ({ getEmail: () => 'admin@x.ac.th' }), getEffectiveUser: () => ({ getEmail: () => 'owner@gmail.com' }) } };
  vm.createContext(ctx);
  for (const f of (process.env.BUNDLE ? ['apps-script/EmailReminder.gs'] : ['backend-common.gs', 'backend-student-list.gs', 'backend-sibling-answers.gs', 'backend-sibling-api.gs', 'backend-reminder-email.gs'])) vm.runInContext(fs.readFileSync(path.join(__dirname, f), 'utf8'), ctx);
  vm.runInContext(`eexamActiveSession_ = function(){ return {sessionId:'${S}', termId:'2/2569'}; };`, ctx);
  return { ctx, sheets, props, mails };
}
const run = (c, code) => vm.runInContext(code, c);
const PROPS = { REM_APP_URL: 'https://script.google.com/macros/s/TEST/exec', REM_DEADLINE_TEXT: '11 ธันวาคม 2569', REM_ROUND_NAME: 'กลางภาค 2/2569', REM_CONTACT_EMAIL: 'atikant.s@cmu.ac.th', REM_FROM_ADDRESS: 'dept@x.ac.th' };

T('รายงานของอาจารย์: จำนวนรวม/เสร็จ/ค้าง และสรุปในวงเล็บของตอนที่เสร็จแล้ว', () => {
  const { ctx } = mk(); ctx.ROWS = DATA;
  const rep = run(ctx, `remBuildReport_(ROWS, '${S}', 'Worrapong.T@cmu.ac.th')`);
  assert.deepStrictEqual([rep.total, rep.doneCount, rep.pendingCount], [4, 2, 2]);
  assert.deepStrictEqual(rep.doneCourses.map(c => c.code), ['128305', '128306']);
  assert.deepStrictEqual(rep.doneCourses[0].groups[0].parts, ['สอบในตาราง', '18/01/2027 12:00–15:00 (เลือกเอง)', 'อาจารย์นำข้อสอบมาเอง', 'สมุดคำตอบ × 45 /คน']);
});
T('ตอนที่ยังไม่กรอก: แสดงเฉพาะตอนอื่นในวิชาเดียวกันที่กรอกในระบบแล้ว (ไม่นับตอนที่ยังค้าง/วิชาอื่น)', () => {
  const { ctx } = mk(); ctx.ROWS = DATA;
  const rep = run(ctx, `remBuildReport_(ROWS, '${S}', 'worrapong.t@cmu.ac.th')`);
  const [a, b] = rep.pendingCourses;
  assert.deepStrictEqual([a.code, a.labels, a.siblingGroups.map(g => [g.labels, g.parts])], ['128470', ['ตอน 4'], [[['ตอน 6', 'ตอน 9'], ['ไม่มีสอบ']]]]);   // panom (แล็บ 5) ยังค้าง จึงไม่โผล่
  assert.deepStrictEqual([b.code, b.labels, b.siblingGroups[0].labels], ['128798', ['ตอน 803'], ['ตอน 804', 'ตอน 810']]);
  const none = run(ctx, `remBuildReport_(ROWS, '${S}', 'sirada@cmu.ac.th')`);
  assert.deepStrictEqual([none.pendingCourses[0].siblingGroups.length, none.doneCount], [0, 0]);
});
T('HTML: 2 กล่อง (ข้อมูลทุกตอน + สรุปไฟล์) ข้อความขอความร่วมมือ ปุ่มลิงก์ ติดต่อ ฟอนต์ TH Sarabun และจัดด้วยตาราง align left', () => {
  const { ctx } = mk({ props: PROPS }); ctx.ROWS = DATA;
  const html = run(ctx, `(function(){ var plan = remPlan_(), st = remEffective_(remSettings_(), plan), rep = remBuildReport_(plan.rows, '${S}', 'worrapong.t@cmu.ac.th', plan.files); return remRenderHtml_(rep, st, remCtx_('worrapong.t@cmu.ac.th', plan, '10/12/2026 13:00 น.')); })()`);
  ['ข้อมูลการสอบของท่านในระบบ (4 ตอน)', 'สรุปไฟล์ข้อสอบ', 'ขอความร่วมมือท่านตรวจสอบข้อมูลการสอบ', 'เฉพาะตอนวิชาที่เลือกสอบกลางภาคตามตาราง (สอบ central) เท่านั้น',
   'ไม่ใช่วัน–เวลาสอบ', 'ภายใน <b>29 ธันวาคม 2569 เวลา 23:59 น.</b>', '<s><b>ตอน 4</b></s> <b>ตัดออก ไม่มีการจัดการสอบ</b> เนื่องจากไม่มีการกรอกข้อมูล', 'ท่านแนบไฟล์ข้อสอบครบทุกตอนที่ต้องส่งแล้ว',
   'href="https://script.google.com/macros/s/TEST/exec"', 'เข้าสู่ระบบ e-EXAM', 'หากต้องการเปลี่ยนแปลงข้อมูลส่วนใด หรือพบปัญหาเกี่ยวกับระบบ สามารถติดต่อได้ที่อีเมล <a href="mailto:atikant.s@cmu.ac.th"',
   "TH Sarabun New"].forEach(p => assert(html.includes(p), 'missing: ' + p));
  ['ตัวหนังสือสีแดง', 'ข้อมูลที่ระบบเห็น ณ', 'ภาพรวมของท่าน', 'ใครเป็นผู้กรอกข้อมูล', 'นับถอยหลัง', 'โปรดทราบ', 'ระบบจะใช้ข้อมูลตามตอนอื่น', 'ตอนที่กรอกเรียบร้อยแล้ว', 'ตอนที่ยังไม่ได้กรอก (', 'Noto Sans Thai'].forEach(p => assert(!html.includes(p), 'ต้องไม่มี: ' + p));
  assert(!html.includes('<script>') && html.includes('&lt;script&gt;'), 'ต้อง escape ชื่อวิชา');
  assert(html.includes('role="presentation"') && html.includes('text-align:left') && html.includes('align="left"') && !/<(div|p)[^>]*float/.test(html));
  assert(!/pojjana|thitiwut|udomchoke|panom/.test(html), 'ห้ามเห็นอีเมล/ตัวตนของผู้ตอบตอนอื่น');
  assert(html.split('<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;').length === 3, 'ต้องมีกล่องข้อมูลสองกล่องเท่านั้น');
});
T('อาจารย์ที่ไม่มีไฟล์ค้าง: หัวเรื่อง/กล่องบอกว่าครบ; ตอนที่ไม่ใช่ central ไม่ถูกนับว่าต้องแนบไฟล์', () => {
  const { ctx } = mk({ props: PROPS }); ctx.ROWS = DATA;
  const out = run(ctx, `(function(){ var st = remSettings_(), a = remBuildReport_(ROWS, '${S}', 'wanpat@cmu.ac.th', {}), b = remBuildReport_(ROWS, '${S}', 'thitiwut@cmu.ac.th', {});
    return { subjA: remSubject_(a, st), htmlA: remRenderHtml_(a, st, {name:'x'}), subjB: remSubject_(b, st), htmlB: remRenderHtml_(b, st, {name:'y'}), cntB: b.fileCounts }; })()`);
  assert(out.subjA.includes('ท่านยังไม่ได้แนบไฟล์ 1 ตอน') && out.htmlA.includes('ใช้พจนานุกรมได้') && out.htmlA.includes('ส่งไฟล์ข้อสอบภายหลัง'));
  assert(out.subjB.includes('ขอความร่วมมือตรวจสอบข้อมูลการสอบ') && !out.subjB.includes('ยังไม่ได้แนบ'));
  assert.deepStrictEqual(out.cntB, { uploaded: 0, exempt: 0, missing: 0 });
  assert(out.htmlB.includes('ท่านไม่มีตอนที่ต้องส่งไฟล์ข้อสอบในรอบนี้') && out.htmlB.includes('ไม่มีสอบ'));
});
T('รายชื่อผู้รับ: ไม่ซ้ำ ตัวพิมพ์เล็ก เฉพาะรอบที่เปิด', () => {
  const { ctx } = mk(); ctx.ROWS = DATA;
  assert.deepStrictEqual(run(ctx, `remRecipients_(ROWS, '${S}')`), ['benj@cmu.ac.th', 'panom@cmu.ac.th', 'pojjana@cmu.ac.th', 'sirada@cmu.ac.th', 'thitiwut@cmu.ac.th', 'udomchoke@cmu.ac.th', 'wanpat@cmu.ac.th', 'worrapong.t@cmu.ac.th']);
});
T('ส่ง: ต้องตั้งลิงก์/วันครบกำหนดก่อน, ต้องยืนยัน, กันส่งซ้ำในวันเดียวกัน, ตั้ง reply-to, ชื่อทักทายจาก Users', () => {
  const m0 = mk({ props: { REM_DEADLINE_TEXT: 'x' } });
  assert.throws(() => run(m0.ctx, 'sendRemindersToAll({confirm:true})'), /ยังไม่ได้ตั้งลิงก์เว็บ/);
  const m = mk({ props: PROPS });
  assert.throws(() => run(m.ctx, 'sendRemindersToAll()'), /ไม่มีกล่องยืนยัน/); assert.strictEqual(m.mails.length, 0);
  const r1 = run(m.ctx, 'sendRemindersToAll({confirm:true})');
  assert.deepStrictEqual([r1.sent, r1.failed, m.mails.length], [8, 0, 8]);
  const w = m.mails.find(x => x.to === 'worrapong.t@cmu.ac.th');
  assert(w.replyTo === 'atikant.s@cmu.ac.th' && w.htmlBody.includes('อาจารย์ <b>ผศ.ดร.วรพงศ์ ตระการศิรินนท์</b>') && w.body.includes('ติดต่อได้ที่ atikant.s@cmu.ac.th') && w.subject.includes('ขอความร่วมมือตรวจสอบข้อมูลการสอบ') && w.body.includes('~~ตอน 4~~ ตัดออก ไม่มีการจัดการสอบ') && !w.body.includes('โปรดทราบ'));
  const r2 = run(m.ctx, 'sendRemindersToAll({confirm:true})'); assert.strictEqual(r2.sent, 0); assert.strictEqual(m.mails.length, 8);          // ส่งซ้ำไม่ได้
  assert.strictEqual(run(m.ctx, 'sendRemindersToAll({confirm:true, force:true})').sent, 8);
  assert.strictEqual(m.sheets.Audit_Log.cells[m.sheets.Audit_Log.last + ',3'], 'reminders_sent');
});
T('ส่ง: เฉพาะที่ค้าง / โควตาไม่พอ / ผู้รับบางคนล้มเหลวต้องไม่หยุดคนอื่น และไม่บันทึกว่าส่งแล้ว', () => {
  const a = mk({ props: PROPS }); const ra = run(a.ctx, 'sendRemindersToAll({confirm:true, onlyPending:true})');
  assert.strictEqual(ra.sent, 5);                                           // ต้องดำเนินการ 5 คน: worrapong, panom, sirada, benj (มีตอนที่ไม่ได้กรอก) + wanpat (ยังไม่แนบไฟล์) · อีก 3 คนเป็นตอนไม่มีสอบ
  const b = mk({ props: PROPS, quota: 3 }); assert.throws(() => run(b.ctx, 'sendRemindersToAll({confirm:true})'), /โควตาอีเมลวันนี้ไม่พอ/);
  const c = mk({ props: PROPS, failFor: 'sirada@cmu.ac.th' }); const rc = run(c.ctx, 'sendRemindersToAll({confirm:true})');
  assert.deepStrictEqual([rc.sent, rc.failed, rc.failedEmails], [7, 1, ['sirada@cmu.ac.th']]);
  assert.strictEqual(JSON.parse(c.props.REM_SENT_TODAY).emails.indexOf('sirada@cmu.ac.th'), -1);        // ส่งซ้ำได้ภายหลัง
});

T('วันครบกำหนดมาจากระบบ (Close_At) ไม่ใช่ค่าที่พิมพ์เอง: 00:00 = สิ้นสุดวันก่อนหน้า, เวลาอื่นใช้ตามนั้น, อ่านไม่ได้ใช้ค่าสำรอง', () => {
  const info = (opts, id = S) => run(mk(opts).ctx, `remSessionInfo_('${id}')`);
  assert.deepStrictEqual(info({}), { openIso: '2026-12-01', lastDayIso: '2026-12-12', lastTime: '23:59', filesLastDayIso: '2026-12-29', filesLastTime: '23:59' });
  assert.deepStrictEqual(info({ closeAt: '11/12/2026 17:30' }), { openIso: '2026-12-01', lastDayIso: '2026-12-11', lastTime: '17:30', filesLastDayIso: '2026-12-29', filesLastTime: '23:59' });
  assert.deepStrictEqual(info({ closeAt: '' }), { openIso: '2026-12-01', lastDayIso: '', lastTime: '', filesLastDayIso: '2026-12-29', filesLastTime: '23:59' });
  assert.deepStrictEqual(info({}, 'NOPE'), { openIso: '', lastDayIso: '', lastTime: '', filesLastDayIso: '', filesLastTime: '' });
  const m = mk({ props: PROPS, closeAt: '' });                               // ไม่มี Close_At → ใช้ REM_DEADLINE_TEXT สำรอง
  assert.strictEqual(run(m.ctx, "(function(){ var p = remPlan_(); return remEffective_(remSettings_(), p).deadlineText; })()"), '11 ธันวาคม 2569');
  assert.strictEqual(run(mk({ props: PROPS }).ctx, "(function(){ var p = remPlan_(); return remEffective_(remSettings_(), p).deadlineText; })()"), '12 ธันวาคม 2569 เวลา 23:59 น.');
});
T('จำนวนวันค้าง / วันที่เหลือ: วันนี้ 10 ธ.ค., เปิดรอบ 1 ธ.ค., หมดวันที่ 12 ธ.ค.', () => {
  const { ctx } = mk();
  const plan = run(ctx, 'remPlan_()');
  assert.deepStrictEqual([plan.pendingDays, plan.openText, plan.daysLeft, plan.deadlineText], [9, '01/12/2026', 2, '12 ธันวาคม 2569 เวลา 23:59 น.']);
  const t = n => run(ctx, `remDaysLeftText_({daysLeft:${n}})`);
  assert.deepStrictEqual([t(2), t(1), t(0), t(-1), run(ctx, 'remDaysLeftText_({daysLeft:null})')], ['เหลืออีก 2 วัน', 'เหลืออีก 1 วัน (พรุ่งนี้เป็นวันสุดท้าย)', 'วันนี้เป็นวันสุดท้าย', 'เลยกำหนดแล้ว', '']);
  assert.strictEqual(run(ctx, "remDaysBetween_('2026-12-01','2026-12-10')"), 9); assert.strictEqual(run(ctx, "remDaysBetween_('2026-12-10','2026-12-01')"), 0);
  assert.strictEqual(run(ctx, "remDaysText_({pendingDays:0})"), '');                                   // เพิ่งเปิดรอบวันนี้ ไม่แสดง
  const late = run(mk({ closeAt: '10/12/2026 00:00' }).ctx, 'remPlan_().daysLeft'); assert.strictEqual(late, -1);   // สิ้นสุดวันที่ 9 → เลยมา 1 วัน
});
T('อาจารย์ที่ครบแล้วไม่เห็นข้อความค้างกี่วัน; ตอนวัน–เวลาตามตารางทะเบียนแสดงวันจริง (ถ้ามีแถวใน Schedules)', () => {
  const { ctx } = mk({ props: PROPS }); ctx.ROWS = DATA;
  const html = run(ctx, `(function(){ var plan = remPlan_(), st = remEffective_(remSettings_(), plan), rep = remBuildReport_(plan.rows, '${S}', 'wanpat@cmu.ac.th'); return remRenderHtml_(rep, st, remCtx_('wanpat@cmu.ac.th', plan, 'x')); })()`);
  assert(!html.includes('ค้างมาแล้ว') && !html.includes('เหลืออีก'));
  const parts = run(ctx, "remAnswerParts_({examMode:'central', date:'2027-01-21', start:'15:30', end:'18:30', scheduleSource:'registrar', fileMode:'later', materials:{}})");
  assert.strictEqual(parts[1], '21/01/2027 15:30–18:30 (ตามตารางทะเบียน)');
  assert.strictEqual(run(ctx, "remAnswerParts_({examMode:'central', date:'', fileMode:'', materials:{}})")[1], 'ยังไม่มีวัน–เวลาในระบบ');
});

T('ผู้ส่ง: ส่งจาก alias ที่ตั้งไว้เท่านั้น (ไม่ใช่บัญชีเจ้าของสคริปต์), ตั้ง Reply-To เป็นอีเมลติดต่อ', () => {
  const m = mk({ props: PROPS });
  run(m.ctx, 'sendRemindersToAll({confirm:true})');
  assert(m.mails.length === 8 && m.mails.every(x => x.via === 'GmailApp' && x.from === 'dept@x.ac.th' && x.replyTo === 'atikant.s@cmu.ac.th'));
  assert(!m.mails.some(x => x.via === 'MailApp' || /owner@gmail/.test(JSON.stringify(x))), 'ห้ามส่งจากบัญชีเจ้าของสคริปต์');
});
T('ผู้ส่ง: ไม่ตั้ง REM_FROM_ADDRESS → ปฏิเสธ (ไม่ส่งสักฉบับ), ยกเว้นสั่ง allowDefaultSender', () => {
  const { REM_FROM_ADDRESS, ...noFrom } = PROPS; const m = mk({ props: noFrom });
  assert.throws(() => run(m.ctx, 'sendRemindersToAll({confirm:true})'), /ยังไม่ได้ตั้งอีเมลผู้ส่ง/); assert.strictEqual(m.mails.length, 0);
  assert.strictEqual(run(m.ctx, 'sendRemindersToAll({confirm:true, allowDefaultSender:true})').sent, 8); assert(m.mails.every(x => x.via === 'MailApp'));
});
T('ผู้ส่ง: อีเมลที่ไม่ใช่ "Send mail as" → ปฏิเสธและบอกอีเมลที่ใช้ได้; เจ้าของบัญชีเองใช้ได้', () => {
  const bad = mk({ props: Object.assign({}, PROPS, { REM_FROM_ADDRESS: 'someone@else.com' }) });
  assert.throws(() => run(bad.ctx, 'sendRemindersToAll({confirm:true})'), /ไม่ได้ตั้งเป็น "Send mail as".*dept@x\.ac\.th/); assert.strictEqual(bad.mails.length, 0);
  assert.throws(() => run(bad.ctx, 'sendReminderTestToMe()'), /ไม่ได้ตั้งเป็น "Send mail as"/);
  const own = mk({ props: Object.assign({}, PROPS, { REM_FROM_ADDRESS: 'Owner@Gmail.com' }) });
  assert.strictEqual(run(own.ctx, 'sendRemindersToAll({confirm:true})').sent, 8);
});
T('ทดสอบส่งให้ตัวเอง: ใช้ผู้ส่งตัวจริง และส่งถึงผู้รันเท่านั้น (ไม่ส่งถึงอาจารย์ที่ใช้จำลอง)', () => {
  const m = mk({ props: Object.assign({}, PROPS, { REM_TEST_AS: 'worrapong.t@cmu.ac.th' }) });
  run(m.ctx, 'sendReminderTestToMe()');
  assert.strictEqual(m.mails.length, 1); assert.deepStrictEqual([m.mails[0].to, m.mails[0].from, m.mails[0].subject.startsWith('[ทดสอบ]')], ['admin@x.ac.th', 'dept@x.ac.th', true]);
  assert(!m.mails.some(x => x.to === 'worrapong.t@cmu.ac.th'));
});

/* ---------- กล่องใหม่: ที่มาของข้อมูล · นับถอยหลังไฟล์ · สถานะไฟล์ · ตอนที่ปิด/พักไว้ ---------- */
const MIX = [
  R('127100', '1', '0', 'Intro', 'submitted', 'mix@cmu.ac.th', Object.assign(CENTRAL('18/01/2027', '12:00', '15:00'), { File_Mode: 'later', Submitted_At: '05/12/2026 10:00' })),
  R('127100', '2', '0', 'Intro', 'submitted', 'mix@cmu.ac.th', Object.assign(CENTRAL('18/01/2027', '12:00', '15:00'), { File_Mode: 'later', Reviewed_By: 'system:auto-fill-from-siblings', Review_Reason: 'AUTO_FILL จาก ตอน 1 (15/12/2026 13:13)' })),
  R('127100', '3', '0', 'Intro', 'submitted', 'mix@cmu.ac.th', Object.assign(CENTRAL('19/01/2027', '12:00', '15:00'), { File_Mode: 'self', Reviewed_By: 'staff@x.ac.th', Review_Reason: 'STAFF_ENTRY ตามที่อาจารย์แจ้ง (17/12/2026 09:06)' })),
  R('127100', '4', '0', 'Intro', 'submitted', 'mix@cmu.ac.th', Object.assign(CENTRAL('19/01/2027', '12:00', '15:00'), { File_Mode: 'shared', Shared_With_Sections: 'ตอน 1' })),
  R('127100', '5', '0', 'Intro', 'submitted', 'mix@cmu.ac.th', { Exam_Mode: 'no_exam' }),
  R('127100', '6', '0', 'Intro', 'confirmed', 'mix@cmu.ac.th'),
  R('127100', '7', '0', 'Intro', 'submitted', 'mix@cmu.ac.th', Object.assign(CENTRAL('19/01/2027', '12:00', '15:00'), { File_Mode: 'later' })),
];
T('ที่มาของข้อมูล: อาจารย์กรอกเอง / เจ้าหน้าที่ / ระบบกรอกให้อ้างอิงตอนไหน', () => {
  const { ctx } = mk(); ctx.ROWS = MIX;
  const rep = run(ctx, `remBuildReport_(ROWS, '${S}', 'mix@cmu.ac.th', {})`);
  const c = rep.fillCourses[0];
  assert.deepStrictEqual(c.staff, ['ตอน 3']);
  assert.deepStrictEqual(c.system.map(g => [g.ref, g.labels]), [['จาก ตอน 1', ['ตอน 2']]]);
  assert.deepStrictEqual(c.instructor, ['ตอน 1', 'ตอน 4', 'ตอน 5', 'ตอน 7']);
});
T('สถานะไฟล์: อัปแล้ว / ไม่ต้องอัป (นำมาเอง, ใช้ร่วม) / ยังไม่ได้อัป (ส่งภายหลัง, ยังไม่กรอก); ตอนไม่มีสอบไม่นับ', () => {
  const { ctx } = mk(); ctx.ROWS = MIX; ctx.FILES = { [`${S}|127100|1|0`]: 2 };
  const rep = run(ctx, `remBuildReport_(ROWS, '${S}', 'mix@cmu.ac.th', FILES)`);
  const c = rep.fileCourses[0];
  assert.deepStrictEqual(c.uploaded.map(x => x.label), ['ตอน 1']);
  assert.deepStrictEqual(c.exempt.map(x => x.label), ['ตอน 3', 'ตอน 4']);
  assert.deepStrictEqual(c.missing.map(x => x.label), ['ตอน 2', 'ตอน 7']);                  // ตอน 6 ไม่ได้กรอก = ตัดออก ไม่นับเป็นไฟล์ค้าง
  assert.deepStrictEqual(rep.fileCounts, { uploaded: 1, exempt: 2, missing: 2 });
});
T('HTML: กล่องข้อมูลทุกตอนแสดงสีแดงเมื่อระบบกรอกให้/ยังไม่กรอก, กล่องไฟล์แยกตามตอน, ไม่มีกล่องนับถอยหลัง (เหลือ 19 วัน)', () => {
  const m = mk({ props: PROPS }); m.ctx.ROWS = MIX;
  const out = run(m.ctx, `(function(){ var plan = remPlan_(); var rep = remBuildReport_(ROWS, '${S}', 'mix@cmu.ac.th', {}); var st = remEffective_(remSettings_(), plan); var ctx = remCtx_('mix@cmu.ac.th', plan, 'x'); return {html: remRenderHtml_(rep, st, ctx), text: remRenderText_(rep, st, ctx), left: plan.filesDaysLeft, dl: plan.filesDeadlineText}; })()`);
  assert.strictEqual(out.left, 19); assert(out.dl.includes('29 ธันวาคม 2569'));
  for (const t of ['ข้อมูลการสอบของท่านในระบบ (7 ตอน)', 'ระบบกรอกให้ จาก ตอน 1', 'เจ้าหน้าที่บันทึกให้ตามที่ท่านแจ้ง', '<s><b>ตอน 6</b></s> <b>ตัดออก ไม่มีการจัดการสอบ</b>', 'สรุปไฟล์ข้อสอบ', 'ยังไม่ได้แนบไฟล์ (']) assert(out.html.includes(t), t);
  assert(/color:#c0211a;">• <b>ตอน 2<\/b> \(.*ระบบกรอกให้ จาก ตอน 1/.test(out.html), 'บรรทัดที่ระบบกรอกให้ต้องเป็นสีแดง');
  assert(!/color:#c0211a;">• <b>ตอน 1<\/b>/.test(out.html), 'ตอนที่อาจารย์กรอกเองต้องไม่เป็นสีแดง');
  assert(!out.html.includes('นับถอยหลัง') && !out.html.includes('ตอน 5</b> ยังไม่ได้แนบ'));
  assert(out.html.includes('(ไม่มีสอบ)') || out.html.includes('ไม่มีสอบ'));
  assert(out.text.includes('! ตอน 2') && out.text.includes('ระบบกรอกให้ จาก ตอน 1') && out.text.includes('! ~~ตอน 6~~ ตัดออก ไม่มีการจัดการสอบ เนื่องจากไม่มีการกรอกข้อมูล') && out.text.includes('[สรุปไฟล์ข้อสอบ]'));
});
T('ข้ามตอนที่ปิด (Section_Exclusions) และตอนที่พักไว้ (REM_HOLD): ไม่เป็นผู้รับ ไม่อยู่ในรายงาน', () => {
  const m = mk({ props: PROPS });
  m.sheets.Section_Exclusions = new Sheet([['Section_Key', 'Session_ID', 'Course_Code', 'Sec', 'Lab', 'Course_Title', 'Reason', 'Active', 'Excluded_By', 'Excluded_At', 'Restored_By', 'Restored_At'],
    [`${S}|126101|1|0`, S, '126101', '001', '000', '', 'ปิด', 'TRUE', 'a', 'b', '', ''], [`${S}|126101|2|0`, S, '126101', '002', '000', '', 'ปิด', 'TRUE', 'a', 'b', 'a', 'c']]);
  let plan = JSON.parse(run(m.ctx, `JSON.stringify((function(){ var p = remPlan_(); return {emails: p.emails, skipped: p.skipped}; })())`));
  assert(!plan.emails.includes('sirada@cmu.ac.th'));                   // 126101/001 ปิดแล้ว
  assert(plan.emails.includes('benj@cmu.ac.th'));                      // 126101/002 ถูกกู้คืนแล้ว
  const m2 = mk({ props: Object.assign({}, PROPS, { REM_HOLD: '127202,128470|0|006' }) });
  plan = JSON.parse(run(m2.ctx, `JSON.stringify((function(){ var p = remPlan_(); return {emails: p.emails, skipped: p.skipped}; })())`));
  assert(!plan.emails.includes('wanpat@cmu.ac.th'));                   // พักทั้งวิชา 127202
  assert(plan.skipped.some(x => x.key.includes('127202') && x.why === 'hold'));
  const m3 = mk({ props: Object.assign({}, PROPS, { REM_HOLD: 'none' }) });
  assert.strictEqual(run(m3.ctx, `remSkipFilter_([{Section_Key:'x|131307|701|000',Course_Code:'131307'}], [], remSettings_().hold).skipped.length`), 0);
  assert.strictEqual(run(mk({ props: PROPS }).ctx, `remSkipFilter_([{Section_Key:'x|131307|701|000',Course_Code:'131307'}], [], remSettings_().hold).skipped.length`), 1);  // ค่าเริ่มต้นพัก 131307
});

T('อาจารย์ใหม่ (REM_ASK_SCHEDULE): กล่องขอวัน–เวลา/รูปแบบการสอบอยู่บนสุด, ตอนที่ว่างเป็น "รอข้อมูลจากท่าน" ไม่ใช่ "ตัดออก", คนอื่นไม่มีกล่อง', () => {
  const m = mk({ props: Object.assign({}, PROPS, { REM_ASK_SCHEDULE: ' Sirada@cmu.ac.th ' }) }); m.ctx.ROWS = DATA;
  const out = run(m.ctx, `(function(){ var plan = remPlan_(), st = remEffective_(remSettings_(), plan);
    function one(e){ var rep = remBuildReport_(plan.rows, '${S}', e, plan.files), ctx = remCtx_(e, plan, 'x'); return { html: remRenderHtml_(rep, st, ctx), text: remRenderText_(rep, st, ctx), subj: remSubject_(rep, st, ctx) }; }
    return { a: one('sirada@cmu.ac.th'), b: one('benj@cmu.ac.th'), pv: previewReminders() }; })()`);
  for (const t of ['ขอความอนุเคราะห์: โปรดแจ้งข้อมูลการสอบของท่าน', 'วัน–เวลาสอบ</b> ที่ท่านได้ตกลงไว้กับนักศึกษา', 'สอบในตาราง ตามช่วงสอบที่มหาวิทยาลัยกำหนด', 'จัดสอบในคาบเรียนเอง', 'จัดสอบนอกเวลา', 'สอบออนไลน์', 'ไม่มีการสอบ',
    'จำนวนสมุดคำตอบ', 'เจ้าหน้าที่จะกรอกข้อมูลในระบบให้', 'ดำเนินการขั้นตอนอื่นๆ ได้ตามที่กำหนด', '<b>รอข้อมูลจากท่าน</b>']) assert(out.a.html.includes(t), t);
  assert(out.a.html.indexOf('ขอความอนุเคราะห์') < out.a.html.indexOf('ข้อมูลการสอบของท่านในระบบ') && !out.a.html.includes('ตัดออก ไม่มีการจัดการสอบ'));
  assert(out.a.subj.includes('ขอความอนุเคราะห์แจ้งวัน–เวลาและรูปแบบการสอบ') && out.a.text.includes('[ขอความอนุเคราะห์') && out.a.text.includes('รอข้อมูลจากท่าน'));
  assert(!out.b.html.includes('ขอความอนุเคราะห์') && out.b.html.includes('ตัดออก ไม่มีการจัดการสอบ') && !out.b.subj.includes('ขอความอนุเคราะห์'));
  assert(out.pv.includes('ขอข้อมูลการสอบ (REM_ASK_SCHEDULE) 1 คน'));
});

T('setupReminderSettings: ไม่เขียนทับค่าที่ตั้งไว้แล้ว และไม่ตั้งค่าว่างทับ (กันเผลอรันซ้ำ)', () => {
  const m = mk({ props: { REM_APP_URL: 'https://real/exec', REM_FROM_ADDRESS: 'dept@x.ac.th', REM_FROM_NAME: 'ชื่อเดิม' } });
  run(m.ctx, 'setupReminderSettings()');
  assert.deepStrictEqual([m.props.REM_APP_URL, m.props.REM_FROM_ADDRESS, m.props.REM_FROM_NAME], ['https://real/exec', 'dept@x.ac.th', 'ชื่อเดิม']);
  assert.strictEqual(m.props.REM_ROUND_NAME, 'กลางภาค 2/2569');                  // ค่าที่ยังไม่เคยตั้ง จึงเติมให้
  const e = mk({ props: {} }); run(e.ctx, 'setupReminderSettings()');
  assert(!('REM_FROM_ADDRESS' in e.props));                                      // ค่าว่างไม่ถูกตั้ง
});
