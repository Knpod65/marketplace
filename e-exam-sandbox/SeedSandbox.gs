/**
 * SeedSandbox.gs — ข้อมูลสมมติสำหรับ "e-EXAM SANDBOX" (สำเนาแยกของ e-EXAM ที่มีชีตข้อมูลใหม่เปล่าของตัวเอง)
 * ห้ามวางไฟล์นี้ในโปรเจกต์ e-EXAM จริง ฟังก์ชันจะปฏิเสธเองถ้าไม่ได้ตั้ง SANDBOX_MODE หรือชีตข้อมูลมีข้อมูลที่ไม่ใช่ของสมมติ
 *
 * Script Properties ที่ต้องตั้งในโปรเจกต์ sandbox:
 *   SANDBOX_MODE           = true
 *   SANDBOX_ADMIN_EMAIL    = อีเมลที่คุณรับรหัส OTP ได้ (จะเป็นแอดมินทดสอบ)
 *   SANDBOX_TEACHER_EMAIL  = อีเมลที่คุณรับรหัส OTP ได้อีกอัน (จะเป็นอาจารย์ทดสอบ) — ใช้อีเมลเดียวกับแอดมินก็ได้
 * ข้อมูลทั้งหมดเป็นของสมมติ (วิชา TEST…, นักศึกษา T…) รันซ้ำได้ ไม่สร้างแถวซ้ำ
 */
/** กันรันผิดโปรเจกต์โดยไม่ต้องฝัง ID ของจริง: ชีตข้อมูลที่มีแถวซึ่ง "ไม่ใช่ข้อมูลสมมติของ sandbox" = ของจริง หยุดทันที */
function assertSandboxWorkbookIsEmptyOrSandbox_() {
  var importSheets = ['Courses_Import', 'Registrations_Import', 'Students_Import'];
  importSheets.forEach(function (name) {
    var sh = getTargetSpreadsheet_().getSheetByName(name);
    if (!sh || sh.getLastRow() < 2) return;
    var headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (h) { return String(h).trim(); });
    var bi = headers.indexOf('Import_Batch_ID');
    var vals = sh.getRange(2, 1, sh.getLastRow() - 1, headers.length).getValues();
    for (var i = 0; i < vals.length; i++) {
      if (bi === -1 || String(vals[i][bi]).trim() !== 'SANDBOX') throw new Error('หยุด: ชีต ' + name + ' มีข้อมูลที่ไม่ใช่ข้อมูลสมมติของ sandbox — นี่น่าจะเป็นชีตข้อมูลจริง');
    }
  });
}

function seedSandbox() {
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty('SANDBOX_MODE') !== 'true') throw new Error('หยุด: ไม่ได้ตั้ง SANDBOX_MODE=true (กันรันผิดโปรเจกต์)');
  var ss = getTargetSpreadsheet_();
  assertSandboxWorkbookIsEmptyOrSandbox_();   // ตรวจก่อนเขียนอะไรทั้งสิ้น
  setupSystem();   // สร้างชีตว่างครบทุกแท็บของ sandbox (ปลอดภัย รันซ้ำได้)

  var admin = String(props.getProperty('SANDBOX_ADMIN_EMAIL') || '').trim().toLowerCase();
  var teacher = String(props.getProperty('SANDBOX_TEACHER_EMAIL') || admin).trim().toLowerCase();
  if (!admin) throw new Error('ยังไม่ได้ตั้ง SANDBOX_ADMIN_EMAIL');

  var tz = Session.getScriptTimeZone() || 'Asia/Bangkok', now = new Date();
  var day = function (n) { return Utilities.formatDate(new Date(now.getTime() + n * 86400000), tz, 'yyyy-MM-dd'); };
  var iso = function (n) { return new Date(now.getTime() + n * 86400000).toISOString(); };
  var TERM = '2/2569', ROUND = TERM + '-MID', LAB = '000', stamp = now.toISOString();

  // ---- ผู้ใช้ + รายชื่อบุคลากร (บัญชีของคุณเองเท่านั้น) ----
  var users = [{ Email: admin, Name: 'แอดมินทดสอบ', Role: teacher === admin ? 'admin,instructor' : 'admin', Active: 'TRUE', Created_At: stamp, Updated_At: stamp }];
  var contacts = [{ Email: admin, Name: 'แอดมินทดสอบ', Unit: 'ทดสอบ', Mobile: '', Type: 'faculty' }];
  if (teacher !== admin) {
    users.push({ Email: teacher, Name: 'อาจารย์ทดสอบ', Role: 'instructor', Active: 'TRUE', Created_At: stamp, Updated_At: stamp });
    contacts.push({ Email: teacher, Name: 'อาจารย์ทดสอบ', Unit: 'ทดสอบ', Mobile: '', Type: 'faculty' });
  }
  upsertRows_('Users', 'Users', users, ['Email']);
  upsertRows_('Contacts', 'Contacts', contacts, ['Email']);

  // ---- รอบสอบ + ปฏิทินวันสอบ (วันนี้ + 14..20 วัน) ----
  upsertRows_('Exam_Sessions', 'Exam_Sessions', [{ Session_ID: ROUND, Term_ID: TERM, Session_Type: 'MID', Name: 'รอบทดสอบ (SANDBOX)', Open_At: iso(-1),
    Close_At: iso(10), Status: 'open', Created_At: stamp, Updated_At: stamp, Phase: 'auto', Files_Close_At: iso(28) }], ['Session_ID']);
  props.setProperty(ACTIVE_EXAM_SESSION_ID_PROPERTY, ROUND);
  var dates = []; for (var d = 14; d <= 20; d++) dates.push(day(d));
  upsertConfig_('EXAM_CENTRAL_DATES_JSON', JSON.stringify(dates));
  upsertConfig_('EXAM_CENTRAL_RANGES_JSON', JSON.stringify([{ start: dates[0], end: dates[dates.length - 1] }]));

  // ---- วิชา-ตอนสมมติ: TEST101 มีตารางสอบทางการ, TEST202/TEST303 ยังไม่มี (เลือกวันเอง) ----
  var sections = [['TEST101', '001', 40, 'วิชาทดสอบ ก'], ['TEST101', '002', 35, 'วิชาทดสอบ ก'], ['TEST202', '001', 20, 'วิชาทดสอบ ข'], ['TEST303', '001', 12, 'วิชาทดสอบ ค']];
  upsertRows_('Courses_Import', 'Courses_Import', sections.map(function (s) {
    return { Session_ID: TERM, Course_Code: s[0], Sec: s[1], Lab: LAB, Course_Type: 'UG', Credits: '3', Students: s[2], Lecturer_Raw: 'อาจารย์ทดสอบ',
      Coinstructors_Raw: '', Course_Title: s[3], Course_Tag: '', Import_Batch_ID: 'SANDBOX', Pulled_At: stamp };
  }), ['Session_ID', 'Course_Code', 'Sec', 'Lab']);
  upsertRows_('Registrations_Import', 'Registrations_Import', sections.map(function (s) {
    return { Session_ID: TERM, Course_Code: s[0], Sec: s[1], Lab: LAB, Instructor_Key_Raw: teacher, Instructor_Name_Raw: 'อาจารย์ทดสอบ', Students_Count: s[2],
      Co_Teach_Fraction: 1, Source_Role: 'Lecturer', Course_Tag: '', Resolved_Email: teacher, Resolved_Unit: 'ทดสอบ', Resolved_Type: 'faculty',
      Match_Method: 'email', Import_Batch_ID: 'SANDBOX', Pulled_At: stamp };
  }), ['Session_ID', 'Course_Code', 'Sec', 'Lab']);
  upsertRows_('Schedules', 'Schedules', sections.slice(0, 2).map(function (s, i) {
    return { Id: 'SANDBOX-' + s[0] + '-' + s[1], Session_ID: ROUND, Section_Key: sectionKey_(ROUND, s[0], s[1], LAB), Exam_Date: dates[i], Start_Time: '12:00',
      End_Time: '15:00', Status: 'confirmed_by_registrar', Locked_By: '', Locked_At: '' };
  }), ['Id']);

  // ---- นักศึกษาสมมติ (รหัส T0000001…) ----
  var students = [], n = 0;
  sections.forEach(function (s) {
    for (var k = 0; k < 3; k++) { n++; students.push({ Session_ID: TERM, Student_ID: 'T' + ('0000000' + n).slice(-7), Name: 'นักศึกษาทดสอบ ' + n, SName: 'ทดสอบ ' + n,
      Course_Code: s[0], Sec: s[1], Lab: LAB, Type_Regist: 'R', Major: 'สาขาทดสอบ', Import_Batch_ID: 'SANDBOX', Pulled_At: stamp }); }
  });
  upsertRows_('Students_Import', 'Students_Import', students, ['Session_ID', 'Student_ID', 'Course_Code', 'Sec', 'Lab']);

  return { ok: true, sandboxWorkbook: ss.getUrl(), admin: admin, teacher: teacher, round: ROUND, examDates: dates, sections: sections.length, students: students.length };
}

/** เขียนแถวตามหัวคอลัมน์จริงของชีต: ถ้ามีแถวคีย์เดียวกันอยู่แล้วจะอัปเดต ไม่ซ้ำ */
function upsertRows_(sheetKey, schemaName, objects, keyFields) {
  var sheet = getOrCreateTargetSheet_(TARGET_SHEETS[schemaKeyForName_(schemaName)] || schemaName, TARGET_SCHEMAS[schemaName]);
  var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(function (h) { return String(h).trim(); });
  var last = sheet.getLastRow(), existing = {};
  if (last > 1) {
    var vals = sheet.getRange(2, 1, last - 1, headers.length).getDisplayValues();
    vals.forEach(function (r, i) { existing[keyFields.map(function (f) { return String(r[headers.indexOf(f)]).trim(); }).join('|')] = i + 2; });
  }
  objects.forEach(function (o) {
    var row = toSheetRow_(headers, headers.map(function (h) { return o[h] === undefined ? '' : o[h]; }));
    var k = keyFields.map(function (f) { return String(o[f]).trim(); }).join('|');
    if (existing[k]) sheet.getRange(existing[k], 1, 1, headers.length).setValues([row]);
    else { sheet.getRange(sheet.getLastRow() + 1, 1, 1, headers.length).setValues([row]); }
  });
}

function upsertConfig_(key, value) {
  var sheet = getOrCreateTargetSheet_(TARGET_SHEETS.CONFIG, TARGET_SCHEMAS.Config);
  var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(function (h) { return String(h).trim(); });
  var rows = sheet.getLastRow() > 1 ? sheet.getRange(2, 1, sheet.getLastRow() - 1, headers.length).getValues() : [];
  var ki = headers.indexOf('Key'), vi = headers.indexOf('Value');
  for (var i = 0; i < rows.length; i++) if (String(rows[i][ki]) === key) { sheet.getRange(i + 2, vi + 1).setValue(value); return; }
  var row = headers.map(function (h) { return h === 'Key' ? key : h === 'Value' ? value : h === 'Updated_By' ? 'sandbox' : ''; });
  sheet.getRange(sheet.getLastRow() + 1, 1, 1, headers.length).setValues([row]);
}
