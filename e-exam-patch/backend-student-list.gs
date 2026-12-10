/**
 * e-exam backend — รายชื่อนักศึกษาต่อตอน (Apps Script, V8)
 *
 * ครอบคลุม
 *   1) ซิงก์นักศึกษาจาก e-Overloadpay เข้าชีต Students  (etlPullStudents_ → เรียกจาก triggerEtlPull)
 *   2) getSectionStudents(token, sectionKey)             (หน้าบ้านเรียกผ่าน api('getSectionStudents', sectionKey))
 *   3) Audit_Log การเปิดดู/ซิงก์/ล้างข้อมูล (ไม่เก็บชื่อ/รหัสนักศึกษา)
 *
 * ทำตามมาตรฐานทางเทคนิคของ TA-Connect BLUEPRINT หัวข้อ 5: ทุกการเขียนผ่าน lock + backoff, อ่าน/เขียน batch,
 * อ้างคอลัมน์ด้วยชื่อหัว, Primary Key ข้อความ, Created_/Updated_ + soft delete (Is_Deleted), กัน formula injection,
 * ส่งกลับเฉพาะ DTO, บันทึก Audit_Log
 *
 * ไฟล์นี้ไม่รู้โครงภายในของ backend เดิม จึงรวมจุดเชื่อมต่อทั้งหมดไว้ที่บล็อก "ADAPTERS" ด้านล่าง
 * (requireUser_, getActiveSession_, getSectionByKey_, fetchOverloadStudents_) ที่เหลือเป็นโค้ดใช้งานได้เลย
 * และมีชุดทดสอบ backend-student-list.test.js (รันด้วย `node backend-student-list.test.js` โหลดไฟล์นี้ใน vm พร้อม mock ของ SpreadsheetApp/LockService) ครอบคลุมสิทธิ์ การ normalize และการแทนที่ทั้งภาค
 */

var STU = {
  SHEET: 'Students',
  AUDIT_SHEET: 'Audit_Log',
  // ลำดับหัวตารางตอนสร้างชีตใหม่ — โค้ดอื่นอ้างคอลัมน์ด้วย "ชื่อหัว" ผ่าน stuHeaderMap_ ไม่ใช้เลขตายตัว (blueprint 5.1)
  HEADERS: ['studentRowId', 'termId', 'studentId', 'firstName', 'lastName', 'courseNo', 'secLec', 'secLab',
            'registType', 'major', 'facId', 'facName', 'pulledAt',
            'Created_By', 'Created_At', 'Updated_By', 'Updated_At', 'Is_Deleted'],
  // คอลัมน์ที่ต้องเป็นข้อความล้วน (กัน 001 → 1 และวันที่ ISO ถูกแปลง)
  TEXT_COLS: ['studentRowId', 'termId', 'studentId', 'courseNo', 'secLec', 'secLab', 'registType', 'facId',
              'pulledAt', 'Created_At', 'Updated_At'],
  // คอลัมน์ข้อความอิสระ: ใส่ ' นำหน้าถ้าขึ้นต้นด้วย = + - @ (กัน formula injection, blueprint 5.2)
  FREE_TEXT_COLS: ['firstName', 'lastName', 'major', 'facName'],
  AUDIT_HEADERS: ['Audit_Id', 'At', 'Actor', 'Action', 'Entity', 'Entity_Id', 'Detail'],
  ALLOWED_ROLES: ['admin'],                              // role ที่ดูได้ทุกตอน (ผู้สอนของตอนนั้นดูได้เสมอ)
  MAX_ROWS: 60000,                                       // เพดานป้องกันไฟล์ผิดรูปแบบ
  LOCK_TRIES: 3, LOCK_WAIT_MS: 10000                     // withLock_: ลองใหม่แบบ backoff
};

/**
 * สเปรดชีตฐานข้อมูลของ e-EXAM — โปรเจกต์ Apps Script นี้เป็นแบบ standalone (ไม่ผูกกับชีต) จึงเปิดด้วย ID
 * ตั้ง Script Property ชื่อ DB_SPREADSHEET_ID (ถ้าไม่ตั้ง จะลองใช้ชีตที่ผูกอยู่ ซึ่งใช้กับสคริปต์แบบ container-bound)
 */
function eexamDb_() {
  var id = typeof PropertiesService !== 'undefined' ? PropertiesService.getScriptProperties().getProperty('DB_SPREADSHEET_ID') : '';
  var db = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActive();
  if (!db) throw new Error('ไม่พบสเปรดชีตฐานข้อมูล: ตั้ง Script Property DB_SPREADSHEET_ID');
  return db;
}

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

/** @return {{sessionId:string, termId:string}|null} รอบสอบที่เปิดใช้งานอยู่ (ชีต Exam_Sessions แถวที่ Status = open) */
function getActiveSession_() {
  var sh = eexamDb_().getSheetByName('Exam_Sessions');
  if (!sh || sh.getLastRow() < 2) return null;
  var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0], c = {};
  head.forEach(function (h, i) { c[String(h)] = i; });
  var rows = sh.getRange(2, 1, sh.getLastRow() - 1, head.length).getValues();
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i][c.Status]).toLowerCase() === 'open') return { sessionId: String(rows[i][c.Session_ID]), termId: String(rows[i][c.Term_ID]) };
  }
  return null;
}

/**
 * ตอน (วิชา–ตอน) ของรอบสอบ — อ่านจาก Exam_Responses (Section_Key รูปแบบ "2/2569-MID|128305|001|000")
 * ผู้รับผิดชอบ = Responsible_Email
 * ADAPT: ผู้สอนร่วมที่ไม่ได้เป็นผู้รับผิดชอบอยู่ใน Courses_Import (Coinstructors_Raw เป็นชื่อ ต้องจับคู่อีเมลผ่าน Contacts)
 *        ถ้าต้องการให้ผู้สอนร่วมดูรายชื่อนักศึกษาได้ ให้เติมอีเมลเหล่านั้นใน instructorEmails
 * @return {{courseNo:string, secLec:string, secLab:string, instructorEmails:string[], responsibleEmail:string}|null}
 */
function getSectionByKey_(sessionId, sectionKey) {
  var sh = eexamDb_().getSheetByName('Exam_Responses');
  if (!sh || sh.getLastRow() < 2) return null;
  var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0], c = {};
  head.forEach(function (h, i) { if (c[String(h)] === undefined) c[String(h)] = i; });
  var rows = sh.getRange(2, 1, sh.getLastRow() - 1, head.length).getValues();
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    if (String(r[c.Session_ID]) === String(sessionId) && String(r[c.Section_Key]) === String(sectionKey)) {
      var resp = stuLower_(r[c.Responsible_Email]);
      return { courseNo: stuCourse_(r[c.Course_Code]), secLec: stuSec_(r[c.Sec]), secLab: stuSec_(r[c.Lab]),
               instructorEmails: resp ? [resp] : [], responsibleEmail: resp };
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
    var low = values[i].map(stuLower_);
    if (low.indexOf('courseno') !== -1 || low.indexOf('couresno') !== -1) { headRow = i; break; }   // ไฟล์ opencourse/coinstruc สะกด COURESNO
  }
  if (headRow < 0) throw new Error('ไม่พบหัวตาราง COURSENO/COURESNO ในชีตรายชื่อนักศึกษา');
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

/** กัน formula injection: ค่าที่ขึ้นต้นด้วย = + - @ (หรือ tab/CR) ใส่ ' นำหน้า */
function stuGuard_(v) {
  var s = stuStr_(v);
  return /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
}
/** ถอด ' ที่ stuGuard_ ใส่ไว้ตอนอ่านกลับ (ถ้า Sheets เก็บเครื่องหมายไว้จริง) */
function stuUnguard_(v) {
  var s = stuStr_(v);
  return /^'[=+\-@\t\r]/.test(s) ? s.slice(1) : s;
}
function stuIsDeleted_(v) { return v === true || String(v).toUpperCase() === 'TRUE'; }

/** รหัสชุดซิงก์ เช่น B20261201083000 (ใช้สร้าง Primary Key ของแถว) */
function stuBatchId_(nowIso) { return 'B' + String(nowIso).replace(/[^0-9]/g, '').slice(0, 14); }

/**
 * แปลงแถวต้นทางเป็น object ตามชื่อหัวของชีต Students
 * @param {Object[]} sourceRows
 * @param {string} termId
 * @param {string} nowIso
 * @param {Object=} knownSectionKeys  set ของ "course|lec|lab" ของภาค (ใช้นับแถวกำพร้า) — ไม่ส่ง = ไม่ตรวจ
 * @param {string=} actor  อีเมลผู้สั่งซิงก์ (ค่าเริ่มต้น 'system')
 * @return {{rows:Object[], invalid:number, duplicates:number, orphan:number, students:number, sections:number}}
 */
function buildStudentRows_(sourceRows, termId, nowIso, knownSectionKeys, actor) {
  if (!termId) throw new Error('ต้องระบุ termId');
  if (sourceRows.length > STU.MAX_ROWS) throw new Error('จำนวนแถวนักศึกษาเกินเพดาน (' + STU.MAX_ROWS + ') ตรวจสอบไฟล์ต้นทาง');
  var by = stuStr_(actor) || 'system', batch = stuBatchId_(nowIso);
  var seen = {}, rows = [], invalid = 0, duplicates = 0, orphan = 0, ids = {}, secs = {};
  sourceRows.forEach(function (s) {
    var id = stuId_(stuPick_(s, 'ID')), course = stuCourse_(stuPick_(s, 'COURESNO') || stuPick_(s, 'COURSENO'));
    var lec = stuSec_(stuPick_(s, 'SECLEC')), lab = stuSec_(stuPick_(s, 'SECLAB'));
    var first = stuStr_(stuPick_(s, 'NAME'));
    if (!id || !course || !lec || !lab || !first) { invalid++; return; }          // SNAME ว่างได้ (พบจริง 169 แถว) ชื่อ/รหัส/ตอนว่างไม่ได้
    var key = id + '|' + course + '|' + lec + '|' + lab;
    if (seen[key]) { duplicates++; return; }
    seen[key] = true;
    var sk = stuSectionKey_(course, lec, lab);
    if (knownSectionKeys && !knownSectionKeys[sk]) orphan++;
    ids[id] = true; secs[sk] = true;
    rows.push({
      studentRowId: 'STU-' + batch + '-' + ('00000' + (rows.length + 1)).slice(-5),   // PK ข้อความ ไม่ซ้ำข้ามรอบซิงก์
      termId: termId, studentId: id,
      firstName: stuGuard_(first), lastName: stuGuard_(stuPick_(s, 'SNAME')),
      courseNo: course, secLec: lec, secLab: lab,
      registType: stuStr_(stuPick_(s, 'TYPE_REGIST')), major: stuGuard_(stuPick_(s, 'MAJOR')),
      facId: stuStr_(stuPick_(s, 'FAC_ID')), facName: stuGuard_(stuPick_(s, 'FAC_NAME')), pulledAt: nowIso,
      Created_By: by, Created_At: nowIso, Updated_By: by, Updated_At: nowIso, Is_Deleted: ''
    });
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
 * ชีต Students / Audit_Log
 * ===================================================================== */

/** withLock_ ตาม blueprint 5.1: ลองใหม่แบบ backoff, ปล่อย lock ใน finally เสมอ */
function stuWithLock_(fn, waitMs) {
  var lock = LockService.getScriptLock(), got = false;
  for (var i = 0; i < STU.LOCK_TRIES && !got; i++) {
    got = lock.tryLock(waitMs || STU.LOCK_WAIT_MS);
    if (!got && i < STU.LOCK_TRIES - 1) Utilities.sleep(250 * Math.pow(2, i));
  }
  if (!got) throw new Error('ระบบกำลังประมวลผลอยู่ กรุณาลองใหม่อีกครั้งในอีกสักครู่');
  try { return fn(); } finally { lock.releaseLock(); }
}

function stuSheet_(name, headers) {
  var ss = eexamDb_();
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, headers.length).setValues([headers]);
    sh.setFrozenRows(1);
    if (name === STU.SHEET && sh.hideSheet) sh.hideSheet();       // ซ่อนชีตข้อมูลส่วนบุคคล และจำกัดสิทธิ์แชร์ของสเปรดชีต
  }
  return sh;
}

/** แผนที่ ชื่อหัว → ดัชนีคอลัมน์ (0-based) อ่านจากแถวหัวจริง ทนต่อการสลับ/แทรกคอลัมน์ */
function stuHeaderMap_(sh) {
  var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0], map = {};
  head.forEach(function (h, i) { map[String(h)] = i; });
  var missing = STU.HEADERS.filter(function (h) { return map[h] === undefined; });
  if (missing.length) throw new Error('ชีต ' + STU.SHEET + ' หัวตารางไม่ครบ: ' + missing.join(', '));
  return map;
}

function stuObjToRow_(obj, map, width) {
  var row = new Array(width);
  for (var i = 0; i < width; i++) row[i] = '';
  Object.keys(obj).forEach(function (k) { if (map[k] !== undefined) row[map[k]] = obj[k]; });
  return row;
}

function stuRowToObj_(row, map) {
  var o = {};
  Object.keys(map).forEach(function (k) { o[k] = row[map[k]]; });
  return o;
}

/**
 * แทนที่ข้อมูลของ termId ทั้งภาคแบบ soft delete: แถว active เดิมของภาคนั้นถูกติด Is_Deleted=TRUE
 * แล้วเพิ่มแถวชุดใหม่ ภาคอื่นไม่ถูกแตะ (ทั้งหมดอยู่ใน lock เดียว)
 */
function replaceTermStudents_(termId, newRows, actor, nowIso) {
  return stuWithLock_(function () {
    var sh = stuSheet_(STU.SHEET, STU.HEADERS), map = stuHeaderMap_(sh), width = sh.getLastColumn();
    var by = stuStr_(actor) || 'system', at = nowIso || new Date().toISOString();
    var softDeleted = 0, last = sh.getLastRow();
    if (last > 1) {
      var data = sh.getRange(2, 1, last - 1, width).getValues();
      data.forEach(function (r) {
        if (String(r[map.termId]) === String(termId) && !stuIsDeleted_(r[map.Is_Deleted])) {
          r[map.Is_Deleted] = 'TRUE'; r[map.Updated_By] = by; r[map.Updated_At] = at; softDeleted++;
        }
      });
      if (softDeleted) sh.getRange(2, 1, data.length, width).setValues(data);
    }
    if (newRows.length) {
      var start = sh.getLastRow() + 1;
      STU.TEXT_COLS.forEach(function (c) { sh.getRange(start, map[c] + 1, newRows.length, 1).setNumberFormat('@'); });   // ต้องตั้งเป็นข้อความก่อนเขียน ไม่งั้น 001 → 1
      sh.getRange(start, 1, newRows.length, width).setValues(newRows.map(function (o) { return stuObjToRow_(o, map, width); }));
    }
    return { softDeleted: softDeleted, written: newRows.length };
  });
}

/** อ่านนักศึกษาของตอน (ไม่รวมแถวที่ soft delete) — คืน object ตามชื่อหัว */
function readSectionStudents_(termId, sec) {
  var sh = eexamDb_().getSheetByName(STU.SHEET);
  if (!sh || sh.getLastRow() < 2) return [];
  var map = stuHeaderMap_(sh), data = sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).getValues(), out = [];
  for (var i = 0; i < data.length; i++) {
    var r = data[i];
    if (String(r[map.termId]) === String(termId) && !stuIsDeleted_(r[map.Is_Deleted]) &&
        stuCourse_(r[map.courseNo]) === sec.courseNo && stuSec_(r[map.secLec]) === sec.secLec &&
        stuSec_(r[map.secLab]) === sec.secLab) out.push(stuRowToObj_(r, map));
  }
  return out;
}

/**
 * ล้างแถวที่ soft delete เกิน N วันออกจริง (PII retention) — เรียกด้วยมือโดยแอดมินเท่านั้น
 * ชื่อลงท้ายด้วย _ จึงไม่ถูกเรียกจากหน้าเว็บ (ไม่ต้องใส่ใน whitelist ของ apiCall)
 */
function purgeDeletedStudents_(olderThanDays, actor) {
  return stuWithLock_(function () {
    var sh = eexamDb_().getSheetByName(STU.SHEET);
    if (!sh || sh.getLastRow() < 2) return { purged: 0 };
    var map = stuHeaderMap_(sh), width = sh.getLastColumn(), cutoff = Date.now() - Math.max(0, +olderThanDays || 0) * 86400000;
    var data = sh.getRange(2, 1, sh.getLastRow() - 1, width).getValues();
    var keep = data.filter(function (r) {
      if (!stuIsDeleted_(r[map.Is_Deleted])) return true;
      var t = new Date(r[map.Updated_At]).getTime();
      return isNaN(t) || t > cutoff;
    });
    var purged = data.length - keep.length;
    if (purged) {
      sh.getRange(2, 1, data.length, width).clearContent();
      if (keep.length) sh.getRange(2, 1, keep.length, width).setValues(keep);
      auditLog_({ email: stuStr_(actor) || 'system' }, 'students_purged', STU.SHEET, '-', 'rows=' + purged);
    }
    return { purged: purged };
  });
}

/* =====================================================================
 * Audit_Log (ชีตกลางตาม blueprint) — ไม่เก็บชื่อ/รหัสนักศึกษา
 * ADAPT: ถ้า e-exam มีฟังก์ชัน audit กลางอยู่แล้ว ให้เปลี่ยนตัวนี้ไปเรียกของเดิม
 * ===================================================================== */
function auditLog_(user, action, entity, entityId, detail) {
  try {
    stuWithLock_(function () {
      var id = 'LOG-' + new Date().toISOString().replace(/[^0-9]/g, '').slice(0, 14) + ('0000' + Math.floor(Math.random() * 65536).toString(16)).slice(-4);
      stuSheet_(STU.AUDIT_SHEET, STU.AUDIT_HEADERS)
        .appendRow([id, new Date().toISOString(), user && user.email || 'system', action, entity, entityId, detail]);
    }, 5000);
  } catch (e) { /* audit ล้มเหลวต้องไม่ทำให้งานหลักล้ม แต่ต้องมีร่องรอย */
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
    auditLog_(user, 'student_list_not_found', 'Section', key, 'term=' + session.termId);
    throw new Error('ไม่พบวิชา–ตอนนี้ในรอบสอบที่เปิดอยู่');
  }
  if (!canViewStudents_(user, sec)) {
    auditLog_(user, 'student_list_denied', 'Section', key, 'term=' + session.termId);
    throw new Error('ไม่มีสิทธิ์ดูรายชื่อนักศึกษา');
  }

  var rows = readSectionStudents_(session.termId, sec);
  auditLog_(user, 'student_list_view', 'Section', key, 'term=' + session.termId + ';count=' + rows.length);

  return rows
    .sort(function (a, b) { return String(a.studentId) < String(b.studentId) ? -1 : String(a.studentId) > String(b.studentId) ? 1 : 0; })
    .map(function (r) {                                                   // DTO: เฉพาะฟิลด์ที่หน้าจอใช้ (ไม่ส่ง PK/Created_*/pulledAt)
      return {
        studentId: String(r.studentId),
        name: (stuUnguard_(r.firstName) + ' ' + stuUnguard_(r.lastName)).trim(),
        major: stuUnguard_(r.major),
        facName: stuUnguard_(r.facName),
        registType: stuStr_(r.registType)
      };
    });
}

/* =====================================================================
 * ซิงก์: เรียกจาก triggerEtlPull(termId) หลังดึงวิชา–ตอนเสร็จ
 * ===================================================================== */

/**
 * @param {string} termId
 * @param {Object=} knownSectionKeys  set ของ "course|lec|lab" ของภาคนี้ (จากชีตวิชา–ตอนที่เพิ่งซิงก์)
 * @param {string=} actorEmail        ผู้กดซิงก์ (ลง Created_By/Updated_By และ Audit_Log)
 * @return {{studentRows:number, studentCount:number, sectionsWithStudents:number, orphanStudentRows:number, invalidRows:number, duplicateRows:number, replacedRows:number}}
 *         ไม่มีชื่อ/รหัสนักศึกษา จึงเก็บลง import log ได้
 */
function etlPullStudents_(termId, knownSectionKeys, actorEmail) {
  var src = fetchOverloadStudents_(termId);
  var nowIso = new Date().toISOString();
  var built = buildStudentRows_(src, termId, nowIso, knownSectionKeys, actorEmail);
  if (!built.rows.length) throw new Error('ไม่พบข้อมูลนักศึกษาของภาค ' + termId + ' ในต้นทาง ไม่แทนที่ข้อมูลเดิม');
  var w = replaceTermStudents_(termId, built.rows, actorEmail, nowIso);   // เขียนสำเร็จเท่านั้นจึง soft delete ชุดเดิม (ผิดพลาดกลางทางข้อมูลเดิมไม่หาย)
  var result = { studentRows: built.rows.length, studentCount: built.students, sectionsWithStudents: built.sections,
                 orphanStudentRows: built.orphan, invalidRows: built.invalid, duplicateRows: built.duplicates, replacedRows: w.softDeleted };
  auditLog_({ email: stuStr_(actorEmail) || 'system' }, 'students_synced', 'Term', termId,
            'rows=' + result.studentRows + ';students=' + result.studentCount + ';replaced=' + result.replacedRows);
  return result;
}

/* ตัวอย่างการเรียกใน triggerEtlPull เดิม (หลังเขียนวิชา–ตอนเสร็จ):
 *
 *   var known = {};
 *   sectionsOfTerm.forEach(function (s) { known[stuSectionKey_(s.courseNo, s.secLec, s.secLab)] = true; });
 *   var stu = etlPullStudents_(termId, known, user.email);
 *   result.studentRows = stu.studentRows;  result.studentCount = stu.studentCount;
 *   result.sectionsWithStudents = stu.sectionsWithStudents;  result.orphanStudentRows = stu.orphanStudentRows;
 *
 * และเพิ่ม 'getSectionStudents' ในรายการฟังก์ชันที่ apiCall อนุญาต (ถ้ามี whitelist)
 */
