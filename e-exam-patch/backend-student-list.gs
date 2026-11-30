/**
 * e-exam backend — รายชื่อนักศึกษาต่อตอน (Apps Script, V8)
 *
 * ครอบคลุม
 *   1) ซิงก์นักศึกษาจาก e-Overloadpay เข้าชีต Students  (etlPullStudents_ → เรียกจาก triggerEtlPull)
 *   2) getSectionStudents(token, sectionKey)             (หน้าบ้านเรียกผ่าน api('getSectionStudents', sectionKey))
 *   3) Audit log การเปิดดูรายชื่อ (ไม่เก็บชื่อ/รหัสนักศึกษา)
 *
 * ไฟล์นี้ไม่รู้โครงภายในของ backend เดิม จึงรวมจุดเชื่อมต่อทั้งหมดไว้ที่บล็อก "ADAPTERS" ด้านล่าง
 * (requireUser_, getActiveSession_, getSectionByKey_, fetchOverloadStudents_) ที่เหลือเป็นโค้ดใช้งานได้เลย
 * และมีชุดทดสอบ backend-student-list.test.js (รันด้วย `node backend-student-list.test.js` โหลดไฟล์นี้ใน vm พร้อม mock ของ SpreadsheetApp/LockService) ครอบคลุมสิทธิ์ การ normalize และการแทนที่ทั้งภาค
 */

var STU = {
  SHEET: 'Students',
  AUDIT_SHEET: 'Audit_StudentView',
  HEADERS: ['termId', 'studentId', 'firstName', 'lastName', 'courseNo', 'secLec', 'secLab',
            'registType', 'major', 'facId', 'facName', 'pulledAt'],
  AUDIT_HEADERS: ['at', 'email', 'termId', 'sectionKey', 'count', 'result'],
  TEXT_COLS: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],   // ทุกคอลัมน์เป็นข้อความ กันรหัส/ตอนที่ขึ้นต้นด้วย 0 ถูกแปลงเป็นตัวเลข
  ALLOWED_ROLES: ['admin'],                              // role ที่ดูได้ทุกตอน (ผู้สอนของตอนนั้นดูได้เสมอ)
  MAX_ROWS: 60000                                        // เพดานป้องกันไฟล์ผิดรูปแบบ
};

/* =====================================================================
 * ADAPTERS — ปรับ 4 ฟังก์ชันนี้ให้ตรงกับ backend จริง (ค่าเริ่มต้นเป็นตัวอย่างที่ใช้งานได้ถ้าโครงตรงตามหมายเหตุ)
 * ===================================================================== */

/**
 * ตรวจ token แล้วคืนผู้ใช้ — ต้องโยน Error('UNAUTHENTICATED') เมื่อ token ไม่ถูกต้อง/หมดอายุ
 * (หน้าบ้านดักข้อความนี้เพื่อ logout)
 * @return {{email:string, roles:string[]}}
 */
function requireUser_(token) {
  var raw = token ? CacheService.getScriptCache().get('sess:' + token) : null;   // ADAPT: ใช้ตัวตรวจ session เดิมของระบบ
  if (!raw) throw new Error('UNAUTHENTICATED');
  var u = JSON.parse(raw);
  return { email: String(u.email || '').toLowerCase(), roles: u.roles || [] };
}

/** @return {{sessionId:string, termId:string}|null} รอบสอบที่เปิดใช้งานอยู่ */
function getActiveSession_() {
  var sh = SpreadsheetApp.getActive().getSheetByName('Sessions');                 // ADAPT: ชีต/คอลัมน์รอบสอบเดิม
  if (!sh || sh.getLastRow() < 2) return null;
  var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  var rows = sh.getRange(2, 1, sh.getLastRow() - 1, head.length).getValues();
  var iActive = head.indexOf('active'), iId = head.indexOf('sessionId'), iTerm = head.indexOf('termId');
  for (var i = 0; i < rows.length; i++) {
    if (rows[i][iActive] === true || String(rows[i][iActive]).toLowerCase() === 'true') {
      return { sessionId: String(rows[i][iId]), termId: String(rows[i][iTerm]) };
    }
  }
  return null;
}

/**
 * ตอน (วิชา–ตอน) ของรอบสอบ รวมผู้สอนทุกคน (ผู้สอนร่วมด้วย)
 * @return {{courseNo:string, secLec:string, secLab:string, instructorEmails:string[], responsibleEmail:string}|null}
 */
function getSectionByKey_(sessionId, sectionKey) {
  var sh = SpreadsheetApp.getActive().getSheetByName('Sections');                 // ADAPT: ชีตวิชา–ตอนเดิม
  if (!sh || sh.getLastRow() < 2) return null;
  var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  var rows = sh.getRange(2, 1, sh.getLastRow() - 1, head.length).getValues();
  var c = {}; head.forEach(function (h, i) { c[h] = i; });
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    if (String(r[c.sessionId]) === String(sessionId) && String(r[c.sectionKey]) === String(sectionKey)) {
      return {
        courseNo: stuCourse_(r[c.courseNo]), secLec: stuSec_(r[c.secLec]), secLab: stuSec_(r[c.secLab]),
        instructorEmails: String(r[c.instructorEmails] || '').split(',').map(stuLower_).filter(Boolean),
        responsibleEmail: stuLower_(r[c.responsibleEmail])
      };
    }
  }
  return null;
}

/**
 * ดึงแถวนักศึกษาของภาคจาก e-Overloadpay (ไฟล์ studentfacofregistall ที่นำเข้าไว้แล้ว)
 * ต้องคืน array ของ object ที่มีคีย์ตามหัวตารางต้นทาง: ID, NAME, SNAME, COURSENO, SECLEC, SECLAB,
 * TYPE_REGIST, MAJOR, FAC_ID, FAC_NAME  (ชื่อคีย์ไม่สนตัวพิมพ์เล็ก/ใหญ่)
 * ค่าเริ่มต้น: อ่านจากสเปรดชีต e-Overloadpay ที่กำหนดใน Script Properties
 *   OVERLOAD_SPREADSHEET_ID, OVERLOAD_STUDENTS_SHEET   (ADAPT ถ้า e-Overloadpay เปิดเป็น API)
 */
function fetchOverloadStudents_(termId) {
  var props = PropertiesService.getScriptProperties();
  var ss = SpreadsheetApp.openById(props.getProperty('OVERLOAD_SPREADSHEET_ID'));
  var sh = ss.getSheetByName(props.getProperty('OVERLOAD_STUDENTS_SHEET') || 'StudentFacOfRegistAll');
  if (!sh) throw new Error('ไม่พบชีตรายชื่อนักศึกษาใน e-Overloadpay');
  var values = sh.getDataRange().getValues();
  var headRow = -1;
  for (var i = 0; i < Math.min(values.length, 5); i++) {                 // ไฟล์ต้นทางมีแถวชื่อรายงานก่อนหัวตาราง
    if (values[i].map(stuLower_).indexOf('courseno') !== -1) { headRow = i; break; }
  }
  if (headRow < 0) throw new Error('ไม่พบหัวตาราง COURSENO ในชีตรายชื่อนักศึกษา');
  var head = values[headRow];
  var out = [];
  for (var r = headRow + 1; r < values.length; r++) {
    var o = {}; head.forEach(function (h, k) { o[String(h)] = values[r][k]; });
    out.push(o);
  }
  return out;                                                              // termId ใช้กรองถ้าไฟล์ต้นทางรวมหลายภาค (ไฟล์ 2/2569 มีภาคเดียว)
}

/* =====================================================================
 * ฟังก์ชัน normalize (ไม่แตะ Spreadsheet)
 * ===================================================================== */

function stuStr_(v) { return v === null || v === undefined ? '' : String(v).trim(); }
function stuLower_(v) { return stuStr_(v).toLowerCase(); }
/** รหัสวิชา 6 หลัก (เติม 0 นำหน้าถ้าเป็นตัวเลขสั้นกว่า 6) */
function stuCourse_(v) {
  var s = stuStr_(v).replace(/\.0+$/, '');
  return /^\d+$/.test(s) && s.length < 6 ? ('000000' + s).slice(-6) : s;
}
/** ตอน 3 หลัก ("1" → "001", "0" → "000") */
function stuSec_(v) {
  var s = stuStr_(v).replace(/\.0+$/, '');
  return /^\d+$/.test(s) && s.length < 3 ? ('000' + s).slice(-3) : s;
}
function stuId_(v) { return stuStr_(v).replace(/\.0+$/, ''); }

function stuSectionKey_(courseNo, secLec, secLab) { return courseNo + '|' + secLec + '|' + secLab; }

/** เข้าถึงคอลัมน์ต้นทางแบบไม่สนตัวพิมพ์ */
function stuPick_(row, name) {
  if (row[name] !== undefined) return row[name];
  var want = name.toLowerCase();
  for (var k in row) if (Object.prototype.hasOwnProperty.call(row, k) && String(k).toLowerCase() === want) return row[k];
  return '';
}

/**
 * แปลงแถวต้นทางเป็นแถวของชีต Students
 * @param {Object[]} sourceRows
 * @param {string} termId
 * @param {string} nowIso
 * @param {Object=} knownSectionKeys  set ของ "course|lec|lab" ที่มีในภาค (ใช้นับแถวกำพร้า) — ไม่ส่ง = ไม่ตรวจ
 * @return {{rows:Array[], invalid:number, duplicates:number, orphan:number, students:number, sections:number}}
 */
function buildStudentRows_(sourceRows, termId, nowIso, knownSectionKeys) {
  if (!termId) throw new Error('ต้องระบุ termId');
  if (sourceRows.length > STU.MAX_ROWS) throw new Error('จำนวนแถวนักศึกษาเกินเพดาน (' + STU.MAX_ROWS + ') ตรวจสอบไฟล์ต้นทาง');
  var seen = {}, rows = [], invalid = 0, duplicates = 0, orphan = 0, ids = {}, secs = {};
  sourceRows.forEach(function (s) {
    var id = stuId_(stuPick_(s, 'ID')), course = stuCourse_(stuPick_(s, 'COURSENO'));
    var lec = stuSec_(stuPick_(s, 'SECLEC')), lab = stuSec_(stuPick_(s, 'SECLAB'));
    var first = stuStr_(stuPick_(s, 'NAME'));
    if (!id || !course || !lec || !lab || !first) { invalid++; return; }          // SNAME ว่างได้ (พบจริง 169 แถว) ชื่อ/รหัส/ตอนว่างไม่ได้
    var key = id + '|' + course + '|' + lec + '|' + lab;
    if (seen[key]) { duplicates++; return; }
    seen[key] = true;
    var sk = stuSectionKey_(course, lec, lab);
    if (knownSectionKeys && !knownSectionKeys[sk]) orphan++;
    ids[id] = true; secs[sk] = true;
    rows.push([termId, id, first, stuStr_(stuPick_(s, 'SNAME')), course, lec, lab,
               stuStr_(stuPick_(s, 'TYPE_REGIST')), stuStr_(stuPick_(s, 'MAJOR')),
               stuStr_(stuPick_(s, 'FAC_ID')), stuStr_(stuPick_(s, 'FAC_NAME')), nowIso]);
  });
  return { rows: rows, invalid: invalid, duplicates: duplicates, orphan: orphan,
           students: Object.keys(ids).length, sections: Object.keys(secs).length };
}

/** สิทธิ์ดูรายชื่อ: role ที่อนุญาต, ผู้สอน (รวมผู้สอนร่วม) หรือผู้รับผิดชอบของตอนนั้น */
function canViewStudents_(user, sec) {
  var me = stuLower_(user.email);
  if (!me) return false;
  if ((user.roles || []).some(function (r) { return STU.ALLOWED_ROLES.indexOf(r) !== -1; })) return true;
  if (sec.responsibleEmail && stuLower_(sec.responsibleEmail) === me) return true;
  return (sec.instructorEmails || []).some(function (e) { return stuLower_(e) === me; });
}

/* =====================================================================
 * ชีต Students / Audit
 * ===================================================================== */

function stuSheet_(name, headers) {
  var ss = SpreadsheetApp.getActive();
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, headers.length).setValues([headers]);
    sh.setFrozenRows(1);
    if (name === STU.SHEET) sh.hideSheet && sh.hideSheet();             // ซ่อนชีตข้อมูลส่วนบุคคล และตั้งสิทธิ์แชร์ของสเปรดชีตให้เหมาะสม
  }
  return sh;
}

/** แทนที่ข้อมูลของ termId ทั้งภาคในธุรกรรมเดียว (ล็อกสคริปต์) แถวของภาคอื่นไม่ถูกแตะ */
function replaceTermStudents_(termId, newRows) {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sh = stuSheet_(STU.SHEET, STU.HEADERS);
    var width = STU.HEADERS.length;
    var kept = [];
    if (sh.getLastRow() > 1) {
      kept = sh.getRange(2, 1, sh.getLastRow() - 1, width).getValues()
        .filter(function (r) { return String(r[0]) !== String(termId); });
    }
    var all = kept.concat(newRows);
    if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, width).clearContent();
    if (all.length) {
      var range = sh.getRange(2, 1, all.length, width);
      range.setNumberFormat('@');                                       // ต้องตั้งเป็นข้อความก่อนเขียน ไม่งั้น 001 → 1
      range.setValues(all);
    }
    return { kept: kept.length, written: newRows.length };
  } finally {
    lock.releaseLock();
  }
}

function readSectionStudents_(termId, sec) {
  var sh = SpreadsheetApp.getActive().getSheetByName(STU.SHEET);
  if (!sh || sh.getLastRow() < 2) return [];
  var width = STU.HEADERS.length;
  var data = sh.getRange(2, 1, sh.getLastRow() - 1, width).getValues();
  var out = [];
  for (var i = 0; i < data.length; i++) {
    var r = data[i];
    if (String(r[0]) === String(termId) && stuCourse_(r[4]) === sec.courseNo &&
        stuSec_(r[5]) === sec.secLec && stuSec_(r[6]) === sec.secLab) out.push(r);
  }
  return out;
}

/** บันทึกใคร/ตอนไหน/กี่คน/ผลลัพธ์ — ไม่มีชื่อหรือรหัสนักศึกษา */
function auditStudentView_(user, termId, sectionKey, count, result) {
  try {
    stuSheet_(STU.AUDIT_SHEET, STU.AUDIT_HEADERS)
      .appendRow([new Date().toISOString(), user.email, termId, sectionKey, count, result]);
  } catch (e) { /* audit ล้มเหลวต้องไม่ทำให้การใช้งานหลักล้ม แต่ไม่ควรเงียบเกินไป */
    console.error('audit failed: ' + e.message);
  }
}

/* =====================================================================
 * API: getSectionStudents
 * ===================================================================== */

/**
 * @param {string} token
 * @param {string} sectionKey  คีย์ตอนตามที่หน้าบ้านถือ (s.sectionKey)
 * @return {{studentId:string, name:string, major:string, facName:string, registType:string}[]}
 */
function getSectionStudents(token, sectionKey) {
  var user = requireUser_(token);
  var key = stuStr_(sectionKey);
  if (!key) throw new Error('ไม่ได้ระบุวิชา–ตอน');

  var session = getActiveSession_();
  if (!session) throw new Error('ยังไม่มีรอบสอบที่เปิดใช้งาน');

  var sec = getSectionByKey_(session.sessionId, key);
  if (!sec) {
    auditStudentView_(user, session.termId, key, 0, 'not_found');
    throw new Error('ไม่พบวิชา–ตอนนี้ในรอบสอบที่เปิดอยู่');
  }
  if (!canViewStudents_(user, sec)) {
    auditStudentView_(user, session.termId, key, 0, 'denied');
    throw new Error('ไม่มีสิทธิ์ดูรายชื่อนักศึกษา');
  }

  var rows = readSectionStudents_(session.termId, sec);
  auditStudentView_(user, session.termId, key, rows.length, 'ok');

  return rows
    .sort(function (a, b) { return String(a[1]) < String(b[1]) ? -1 : String(a[1]) > String(b[1]) ? 1 : 0; })
    .map(function (r) {
      return {
        studentId: String(r[1]),
        name: (stuStr_(r[2]) + ' ' + stuStr_(r[3])).trim(),
        major: stuStr_(r[8]),
        facName: stuStr_(r[10]),
        registType: stuStr_(r[7])
      };
    });
}

/* =====================================================================
 * ซิงก์: เรียกจาก triggerEtlPull(termId) หลังดึงวิชา–ตอนเสร็จ
 * ===================================================================== */

/**
 * @param {string} termId
 * @param {Object=} knownSectionKeys  set ของ "course|lec|lab" ของภาคนี้ (จากชีตวิชา–ตอนที่เพิ่งซิงก์)
 * @return {{studentRows:number, studentCount:number, sectionsWithStudents:number, orphanStudentRows:number, invalidRows:number, duplicateRows:number}}
 *         ไม่มีชื่อ/รหัสนักศึกษา จึงเก็บลง import log ได้
 */
function etlPullStudents_(termId, knownSectionKeys) {
  var src = fetchOverloadStudents_(termId);
  var built = buildStudentRows_(src, termId, new Date().toISOString(), knownSectionKeys);
  if (!built.rows.length) throw new Error('ไม่พบข้อมูลนักศึกษาของภาค ' + termId + ' ในต้นทาง ไม่แทนที่ข้อมูลเดิม');
  replaceTermStudents_(termId, built.rows);                             // เขียนสำเร็จเท่านั้นจึงแทนที่ (ข้อผิดพลาดก่อนหน้านี้ไม่ทำให้ข้อมูลเดิมหาย)
  return { studentRows: built.rows.length, studentCount: built.students, sectionsWithStudents: built.sections,
           orphanStudentRows: built.orphan, invalidRows: built.invalid, duplicateRows: built.duplicates };
}

/* ตัวอย่างการเรียกใน triggerEtlPull เดิม (หลังเขียนวิชา–ตอนเสร็จ):
 *
 *   var known = {};
 *   sectionsOfTerm.forEach(function (s) { known[stuSectionKey_(s.courseNo, s.secLec, s.secLab)] = true; });
 *   var stu = etlPullStudents_(termId, known);
 *   result.studentRows = stu.studentRows;  result.studentCount = stu.studentCount;
 *   result.sectionsWithStudents = stu.sectionsWithStudents;  result.orphanStudentRows = stu.orphanStudentRows;
 *
 * และเพิ่ม 'getSectionStudents' ในรายการฟังก์ชันที่ apiCall อนุญาต (ถ้ามี whitelist)
 */
