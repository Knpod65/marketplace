/**
 * e-EXAM — EmailReminder.gs (ไฟล์เดียว วางเป็นไฟล์ใหม่ในโปรเจกต์ Apps Script)
 * สร้างอัตโนมัติด้วย build-email-bundle.js จาก: backend-common.gs, backend-sibling-answers.gs, backend-reminder-email.gs
 * ห้ามแก้ไฟล์นี้ตรง ๆ — แก้ที่ไฟล์ต้นทางแล้วสร้างใหม่
 * ชื่อระดับบนสุดทุกตัวขึ้นต้นด้วย eexam / sib / rem (หรือเป็นฟังก์ชันที่กดรัน) จึงไม่ชนกับโค้ดเดิมของโปรเจกต์
 */

// ======================================================================
// backend-common.gs
// ======================================================================
/**
 * e-exam backend — ฟังก์ชันกลางที่ชื่อไม่ชนกับโค้ดเดิม (ทุกชื่อขึ้นต้นด้วย eexam)
 *   eexamDb_()             เปิดสเปรดชีตฐานข้อมูล (Script Property DB_SPREADSHEET_ID; ไม่ตั้ง = ชีตที่ผูกกับสคริปต์)
 *   eexamLock_(fn)         ล็อกสคริปต์ + ลองใหม่แบบ backoff, ปล่อย lock ใน finally เสมอ
 *   eexamActiveSession_()  รอบสอบที่เปิดอยู่ (ชีต Exam_Sessions แถวที่ Status = open)
 *   eexamAudit_(...)       บันทึก Audit_Log ตามหัวตารางจริง: Id, Actor_Email, Action, Entity_Key, Detail, Created_At, ...
 */
var EEXAM = { AUDIT_SHEET: 'Audit_Log', AUDIT_HEADERS: ['Id', 'Actor_Email', 'Action', 'Entity_Key', 'Detail', 'Created_At', 'Old_Value', 'New_Value', 'Reason'],
              LOCK_TRIES: 3, LOCK_WAIT_MS: 10000, TZ: 'Asia/Bangkok' };

function eexamDb_() {
  var id = typeof PropertiesService !== 'undefined' ? PropertiesService.getScriptProperties().getProperty('DB_SPREADSHEET_ID') : '';
  var db = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActive();
  if (!db) throw new Error('ไม่พบสเปรดชีตฐานข้อมูล: ตั้ง Script Property DB_SPREADSHEET_ID');
  return db;
}

function eexamLock_(fn, waitMs) {
  var lock = LockService.getScriptLock(), got = false;
  for (var i = 0; i < EEXAM.LOCK_TRIES && !got; i++) {
    got = lock.tryLock(waitMs || EEXAM.LOCK_WAIT_MS);
    if (!got && i < EEXAM.LOCK_TRIES - 1) Utilities.sleep(250 * Math.pow(2, i));
  }
  if (!got) throw new Error('ระบบกำลังประมาณผลอยู่ กรุณาลองใหม่อีกครั้งในอีกสักครู่'.replace('ประมาณผล', 'ประมวลผล'));
  try { return fn(); } finally { lock.releaseLock(); }
}

function eexamActiveSession_() {
  var sh = eexamDb_().getSheetByName('Exam_Sessions');
  if (!sh || sh.getLastRow() < 2) return null;
  var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0], c = {};
  head.forEach(function (h, i) { c[String(h)] = i; });
  if (c.Status === undefined || c.Session_ID === undefined) return null;
  var rows = sh.getRange(2, 1, sh.getLastRow() - 1, head.length).getValues();
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i][c.Status]).toLowerCase() === 'open') return { sessionId: String(rows[i][c.Session_ID]), termId: c.Term_ID !== undefined ? String(rows[i][c.Term_ID]) : '' };
  }
  return null;
}

/** ไม่เขียนชื่อ/รหัสนักศึกษาลง Detail — ใส่เฉพาะจำนวน/รหัสรอบ. ล้มเหลวต้องไม่ทำให้งานหลักล้ม แต่ต้องมีร่องรอยใน log */
function eexamAudit_(user, action, entity, entityId, detail) {
  try {
    eexamLock_(function () {
      var db = eexamDb_(), sh = db.getSheetByName(EEXAM.AUDIT_SHEET);
      if (!sh) { sh = db.insertSheet(EEXAM.AUDIT_SHEET); sh.getRange(1, 1, 1, EEXAM.AUDIT_HEADERS.length).setValues([EEXAM.AUDIT_HEADERS]); sh.setFrozenRows(1); }
      var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0], at = {};
      head.forEach(function (h, i) { at[String(h)] = i; });
      var missing = ['Id', 'Actor_Email', 'Action', 'Entity_Key', 'Detail', 'Created_At'].filter(function (h) { return at[h] === undefined; });
      if (missing.length) throw new Error('Audit_Log หัวตารางไม่ครบ: ' + missing.join(', '));
      var row = new Array(head.length); for (var i = 0; i < row.length; i++) row[i] = '';
      row[at.Id] = typeof Utilities.getUuid === 'function' ? Utilities.getUuid() : 'LOG-' + new Date().getTime() + Math.floor(Math.random() * 1000);
      row[at.Actor_Email] = user && user.email || 'system'; row[at.Action] = action;
      row[at.Entity_Key] = entityId && entityId !== '-' ? entity + ':' + entityId : entity; row[at.Detail] = detail;
      row[at.Created_At] = Utilities.formatDate(new Date(), EEXAM.TZ, 'dd/MM/yyyy HH:mm');
      sh.appendRow(row);
    }, 5000);
  } catch (e) { console.error('audit failed: ' + e.message); }
}

// ======================================================================
// backend-sibling-answers.gs
// ======================================================================
/**
 * e-exam backend — "ตอนอื่นในวิชาเดียวกันตอบไว้ว่าอย่างไร" (Apps Script, V8)
 *
 * ผู้สอนที่ตอนของตัวเองยังไม่ได้ตอบ จะเห็นคำตอบที่ส่งแล้วของตอนอื่นในวิชาเดียวกัน ได้แก่
 *   รูปแบบการสอบ · วัน–เวลา · รูปแบบการส่งไฟล์ · รายละเอียดอื่น ๆ (หมายเหตุ คำสั่งพิเศษ อุปกรณ์เสริม)
 *
 *   listSiblingAnswers(token) → { "<sectionKey ของฉันที่ยังไม่ตอบ>": [ DTO ของตอนอื่นที่ตอบแล้ว, ... ], ... }
 *   (เรียกครั้งเดียวตอนเปิดหน้าหลัก แล้วหน้าบ้านเก็บไว้ ไม่ต้องยิงทีละตอน)
 *
 * ข้อกำหนดความเป็นส่วนตัว (ตรวจในชุดทดสอบ)
 *   - เห็นเฉพาะตอนใน "วิชาเดียวกัน ในรอบสอบที่เปิดอยู่" และเฉพาะเมื่อมีตอนของตัวเองที่ยังไม่ตอบในวิชานั้น
 *   - ไม่ส่งชื่อ/อีเมลผู้ตอบ ไม่ส่งชื่อไฟล์ ส่งแค่จำนวนไฟล์
 *   - อ่านเฉพาะตอนที่สถานะ submitted (ร่างที่ยังไม่ส่งไม่ถูกเปิดเผย)
 *
 * ไฟล์นี้เป็นไลบรารีล้วน (ไม่เรียก requireUser_) — API ที่หน้าเว็บเรียกอยู่ใน backend-sibling-api.gs
 * พึ่ง eexamDb_ (backend-common.gs)
 * อ้างคอลัมน์ด้วย "ชื่อหัว" ตามมาตรฐาน TA-Connect BLUEPRINT ข้อ 5.1
 */

var SIB = {
  SHEET: 'Exam_Responses',
  DONE_STATUS: 'submitted',
  // หัวที่ต้องมี ถ้าขาดจะโยน error ชัดเจนแทนการอ่านผิดคอลัมน์
  REQUIRED: ['Section_Key', 'Session_ID', 'Course_Code', 'Sec', 'Lab', 'Status', 'Responsible_Email', 'Exam_Mode',
             'Exam_Format', 'Schedule_Confirmed', 'Requested_Exam_Date', 'Requested_Start_Time', 'Requested_End_Time',
             'File_Mode', 'Shared_With_Sections', 'Special_Instructions', 'Submitted_At']
};

/* =====================================================================
 * ADAPTERS — ปรับให้ตรงระบบจริง
 * ===================================================================== */

/** ตอนของฉัน = ตอนที่ฉันเป็นผู้รับผิดชอบ  (ADAPT: ถ้า listMySections นับผู้สอนร่วมด้วย ให้ใช้ชุดเดียวกัน) */
function sibIsMine_(row, myEmail) {
  return sibLower_(row.Responsible_Email) === myEmail;
}

/**
 * วัน–เวลาสอบ "ตามตารางทางการ" ของตอน — อ่านจากชีต Schedules (Section_Key, Exam_Date, Start_Time, End_Time)
 * ใช้เมื่อผู้สอนเลือก "สอบในตาราง" และไม่ได้เลือกวัน/เวลาเอง ถ้าไม่มีแถวของตอนนั้น คืนค่าว่าง (อีเมล/หน้าเว็บจะบอกว่า "ยังไม่มีวัน–เวลาในระบบ")
 * เก็บแผนที่ไว้ต่อหนึ่งการเรียก (รีเซ็ตที่จุดเข้า listSiblingAnswers / remPlan_)
 */
var SIB_SCHED_ = null;
function sibScheduleMap_() {
  if (SIB_SCHED_) return SIB_SCHED_;
  var map = {}, sh = eexamDb_().getSheetByName('Schedules');
  if (sh && sh.getLastRow() > 1) {
    var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0], c = {};
    head.forEach(function (h, i) { c[String(h)] = i; });
    if (c.Section_Key !== undefined && c.Exam_Date !== undefined && c.Start_Time !== undefined && c.End_Time !== undefined) {
      var rng = sh.getRange(2, 1, sh.getLastRow() - 1, head.length), vals = rng.getValues();
      var disp = typeof rng.getDisplayValues === 'function' ? rng.getDisplayValues() : vals;     // เวลาในชีตเป็นชนิดเวลา → getValues ได้ Date ปี 1899 อ่านผิด จึงใช้ข้อความที่แสดงสำหรับเวลา
      vals.forEach(function (r, i) {
        map[sibStr_(r[c.Section_Key])] = { date: r[c.Exam_Date], start: disp[i][c.Start_Time], end: disp[i][c.End_Time] };   // แถวหลังสุดชนะ
      });
    }
  }
  SIB_SCHED_ = map;
  return map;
}
function sibOfficialSlot_(row) {
  return sibScheduleMap_()[sibStr_(row.Section_Key)] || { date: '', start: '', end: '' };
}

/** อุปกรณ์เสริมของตอน (ADAPT: ถ้าระบบเก็บเป็น JSON ของตัวช่วยกรอก ให้แปลงจากนั้น) */
function sibMaterials_(row) {
  var bb = Number(row.Bluebooks_Per_Student || 0), a4 = Number(row.A4_Per_Student || 0);
  var other = sibStr_(row.Other_Material_Label);
  var m = { none: false, scratchPaper: a4 > 0, scratchPaperQty: a4 > 0 ? a4 : '',
            answerBooklet: bb > 0, answerBookletQty: bb > 0 ? bb : '',
            bubbleSheet: /bubble/i.test(sibStr_(row.Answer_Sheet_Type)), other: !!other,
            otherLabel: other, otherQty: sibStr_(row.Other_Material_Qty) };
  m.none = !(m.scratchPaper || m.answerBooklet || m.bubbleSheet || m.other);
  return m;
}

/**
 * หมายเหตุรายละเอียดอื่น ๆ ของตอน (ADAPT: คอลัมน์ที่ตัวช่วยกรอกเก็บ "หมายเหตุ")
 * ค่าเริ่มต้นใช้ Material_Notes และ *ไม่ใช้ Student_Notes* เพราะอาจมีข้อมูลส่วนบุคคลของนักศึกษา
 */
function sibNote_(row) {
  return sibStr_(row.Material_Notes);
}

/** จำนวนไฟล์ข้อสอบที่แนบแล้วของตอน (ADAPT: นับจาก Exam_Materials) */
function sibFileCount_(row) {
  return 0;
}

/* =====================================================================
 * ฟังก์ชันล้วน (ไม่แตะ Spreadsheet)
 * ===================================================================== */

function sibStr_(v) { return v === null || v === undefined ? '' : String(v).trim(); }
function sibLower_(v) { return sibStr_(v).toLowerCase(); }
function sibNum_(v) { var s = sibStr_(v).replace(/^0+(?=\d)/, ''); return s === '' ? '0' : s; }

/** รับ Date / 'dd/mm/yyyy' / 'yyyy-mm-dd' → 'yyyy-mm-dd' (ว่าง = ''). ไม่เดาถ้ารูปแบบไม่รู้จัก */
/**
 * ค่าที่จะเขียนลงช่องวันที่ในชีต: "dd/mm/yyyy" → Date จริง
 * (ชีตที่ตั้ง locale เป็นสหรัฐอเมริกาจะไม่แปลง "23/01/2027" ให้เอง ค่าจึงเป็นข้อความ แล้วหน้าเว็บส่งกลับไปบันทึกไม่ผ่านเพราะรูปแบบวันไม่ใช่ yyyy-mm-dd)
 */
function sibDateCell_(v) {
  var m = String(v === null || v === undefined ? '' : v).trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return v;
  var d = new Date(+m[3], +m[2] - 1, +m[1]);
  return d.getFullYear() === +m[3] && d.getMonth() === +m[2] - 1 && d.getDate() === +m[1] ? d : v;
}

function sibDate_(v) {
  if (v === null || v === undefined || v === '') return '';
  if (Object.prototype.toString.call(v) === '[object Date]') {
    if (isNaN(v.getTime())) return '';
    var z = function (n) { return ('0' + n).slice(-2); };
    return v.getFullYear() + '-' + z(v.getMonth() + 1) + '-' + z(v.getDate());
  }
  var s = sibStr_(v), m;
  if ((m = s.match(/^(\d{4})-(\d{2})-(\d{2})/))) return m[1] + '-' + m[2] + '-' + m[3];
  if ((m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/))) return m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
  return '';
}
function sibTime_(v) {
  if (typeof v === 'number' && v >= 0 && v < 1) { var t = Math.round(v * 1440); return ('0' + Math.floor(t / 60)).slice(-2) + ':' + ('0' + (t % 60)).slice(-2); }   // เศษส่วนของวัน
  var m = sibStr_(v).match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*([AaPp][Mm])?/);
  if (!m) return '';
  var h = +m[1];
  if (m[3]) { var pm = m[3].toLowerCase() === 'pm'; h = (h % 12) + (pm ? 12 : 0); }
  return ('0' + h).slice(-2) + ':' + m[2];
}

/**
 * ป้ายตอน — เรียกว่า "ตอน" เสมอ (ตรงกับหน้าเว็บ)
 *   ตอนปกติ → "ตอน 2" · วิชาที่มีเฉพาะเลขแล็บ (Sec = 0 เช่น สหกิจ/ค้นคว้าอิสระ) → "ตอน 803" · มีทั้งสองเลข → "ตอน 1-2"
 */
function sibLabel_(row) {
  var sec = sibNum_(row.Sec), lab = sibNum_(row.Lab);
  if (lab === '0') return 'ตอน ' + sec;
  if (sec === '0') return 'ตอน ' + lab;
  return 'ตอน ' + sec + '-' + lab;
}

/** แปลงแถวคำตอบเป็น DTO ที่ส่งให้หน้าบ้าน — เลือกเฉพาะฟิลด์ที่หน้าจอใช้ */
function sibDto_(row) {
  var mode = sibStr_(row.Exam_Mode);
  var central = mode === 'central';
  var custom = central && sibStr_(row.Schedule_Confirmed) === 'เลือกวัน/เวลาเอง';
  var slot = { date: '', start: '', end: '' }, source = '';
  if (central) {
    if (custom) {
      slot = { date: sibDate_(row.Requested_Exam_Date), start: sibTime_(row.Requested_Start_Time), end: sibTime_(row.Requested_End_Time) };
      source = 'custom';
    } else {
      var o = sibOfficialSlot_(row) || {};
      slot = { date: sibDate_(o.date), start: sibTime_(o.start), end: sibTime_(o.end) };
      source = 'registrar';
    }
  }
  var fileMode = sibStr_(row.File_Mode);
  if (['self', 'later', 'shared'].indexOf(fileMode) === -1) fileMode = '';
  return {
    label: sibLabel_(row),
    examMode: mode,
    examFormatOther: mode === 'other' ? sibStr_(row.Exam_Format) : '',
    date: slot.date, start: slot.start, end: slot.end, scheduleSource: source,
    fileMode: fileMode,
    sharedSections: fileMode === 'shared' ? sibStr_(row.Shared_With_Sections) : '',
    fileCount: Number(sibFileCount_(row)) || 0,
    note: sibNote_(row),
    specialInstructions: mode === 'other' ? '' : sibStr_(row.Special_Instructions),
    materials: sibMaterials_(row),
    submittedAt: sibStr_(row.Submitted_At)
  };
}

/**
 * สร้างแผนที่คำตอบของตอนอื่น
 * @param {Object[]} rows        แถว Exam_Responses (object ตามชื่อหัว) ทั้งชีต
 * @param {string}   sessionId   รอบสอบที่เปิดอยู่
 * @param {string}   myEmail     อีเมลผู้ขอ (ตัวพิมพ์เล็ก)
 */
function sibBuildMap_(rows, sessionId, myEmail) {
  var inSession = rows.filter(function (r) { return sibStr_(r.Session_ID) === sibStr_(sessionId); });
  var doneByCourse = {};
  inSession.forEach(function (r) {
    if (sibStr_(r.Status) !== SIB.DONE_STATUS) return;
    var c = sibStr_(r.Course_Code);
    (doneByCourse[c] = doneByCourse[c] || []).push(r);
  });
  var out = {};
  inSession.forEach(function (r) {
    if (!sibIsMine_(r, myEmail) || sibStr_(r.Status) === SIB.DONE_STATUS) return;   // เฉพาะตอนของฉันที่ยังไม่ตอบ
    var others = (doneByCourse[sibStr_(r.Course_Code)] || []).filter(function (o) { return sibStr_(o.Section_Key) !== sibStr_(r.Section_Key); });
    if (others.length) {
      out[sibStr_(r.Section_Key)] = others
        .slice().sort(function (a, b) { return sibSortKey_(a) < sibSortKey_(b) ? -1 : 1; })
        .map(sibDto_);
    }
  });
  return out;
}
/** เรียงตอนปกติตามเลขตอนก่อน แล้วตามด้วยแล็บตามเลขแล็บ */
function sibSortKey_(r) {
  var lab = sibNum_(r.Lab);
  return lab !== '0' ? '1|' + ('0000' + lab).slice(-4) : '0|' + ('0000' + sibNum_(r.Sec)).slice(-4);
}

/* =====================================================================
 * API
 * ===================================================================== */

function sibReadRows_() {
  var sh = eexamDb_().getSheetByName(SIB.SHEET);
  if (!sh || sh.getLastRow() < 2) return [];
  var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0], idx = {};
  head.forEach(function (h, i) { if (idx[String(h)] === undefined) idx[String(h)] = i; });   // หัวซ้ำ (เช่น Other_Material_Label) ใช้ตัวแรก
  var missing = SIB.REQUIRED.filter(function (h) { return idx[h] === undefined; });
  if (missing.length) throw new Error('ชีต ' + SIB.SHEET + ' หัวตารางไม่ครบ: ' + missing.join(', '));
  return sh.getRange(2, 1, sh.getLastRow() - 1, head.length).getValues().map(function (r) {
    var o = {}; Object.keys(idx).forEach(function (k) { o[k] = r[idx[k]]; }); return o;
  });
}

// ======================================================================
// backend-reminder-email.gs
// ======================================================================
/**
 * e-exam backend — อีเมลสรุป/เตือนอาจารย์ทุกคน (Apps Script, V8)
 *
 * อีเมลหนึ่งฉบับต่ออาจารย์หนึ่งคน (ผู้รับผิดชอบตอน) มี 3 กล่อง + ปุ่มเข้าเว็บ:
 *   1) ค้างรับผิดชอบกี่ตอน (จากทั้งหมดกี่ตอน)
 *   2) ตอนที่กรอกเสร็จแล้ว แยกตามวิชา พร้อมสรุปในวงเล็บ (รูปแบบการสอบ · วัน–เวลา · รูปแบบการส่งไฟล์ · รายละเอียดอื่น ๆ)
 *      เพื่อให้อาจารย์ทวนว่าตรงกับที่ระบบเห็นหรือไม่
 *   3) ตอนที่ยังไม่ได้กรอก แยกตามวิชา พร้อมวงเล็บแสดงคำตอบของ "ตอนอื่นในวิชาเดียวกันที่กรอกในระบบแล้ว" เท่านั้น
 *      + ข้อความ: ถึงวันครบกำหนดแล้วยังไม่กรอก ระบบจะใช้ตามตอนอื่นในวิชานั้นที่กรอกเสร็จแล้ว
 *   4) ที่มาของข้อมูลที่กรอกแล้ว: อาจารย์กรอกเอง / เจ้าหน้าที่บันทึกให้ / ระบบกรอกให้โดยอ้างอิงจากตอนไหน
 *   5) นับถอยหลังถึงวันครบกำหนดส่งไฟล์ข้อสอบ (Exam_Sessions.Files_Close_At)
 *   6) สถานะไฟล์ข้อสอบรายวิชา/ตอน: อัปโหลดแล้ว · ไม่ต้องอัป (นำมาเอง/ใช้ร่วมกับตอนอื่น) · ยังไม่ได้อัป (นับจาก Exam_Materials สถานะ uploaded)
 *   ข้ามตอนที่ปิดแล้ว (Section_Exclusions Active=TRUE) และตอนที่พักไว้ (Script Property REM_HOLD — รหัสวิชา หรือ รหัส|ตอน|แล็บ คั่นด้วยจุลภาค; 'none' = ไม่พักอะไร)
 *   ท้ายอีเมล: ติดต่อเรื่องสอบที่อีเมลผู้ดูแล (ค่าเริ่มต้น atikant.s@cmu.ac.th)
 *
 * ฟังก์ชันให้กดรันในตัวแก้ไข Apps Script
 *   setupReminderSettings()    ตั้งค่า (ลิงก์เว็บ วันครบกำหนด ฯลฯ) ลง Script Properties ครั้งเดียว — แก้ค่าในฟังก์ชันก่อนรัน
 *   previewReminders()         ดูแผน (ไม่ส่ง): จำนวนผู้รับ ตอนค้าง โควตาที่เหลือ
 *   sendReminderTestToMe()     ส่งตัวอย่างของอาจารย์คนหนึ่งให้ "ตัวเอง" เท่านั้น (ตั้ง REM_TEST_AS ก่อน)
 *   sendRemindersToAll()       ส่งให้อาจารย์ทุกคน (ยืนยันก่อนส่ง, กันส่งซ้ำในวันเดียวกัน, ตรวจโควตา, บันทึก Audit_Log)
 *
 * พึ่ง eexamDb_, eexamAudit_, eexamLock_, eexamActiveSession_ (backend-common.gs) และ sibBuildMap_, sibDto_ (backend-sibling-answers.gs)
 * ไม่มีค่าที่ผูกตายตัวในโค้ด: ทุกค่าอ่านจาก Script Properties (REM_*)
 * REM_ASK_SCHEDULE = อีเมลอาจารย์ (คั่นด้วย ,) ที่ยังไม่มีข้อมูลการสอบเลย (เช่น อาจารย์ใหม่) → อีเมลมีกล่องบนสุดขอให้แจ้งวัน–เวลาและรูปแบบการสอบ
 */

var REM = {
  PROPS: { appUrl: 'REM_APP_URL', deadlineText: 'REM_DEADLINE_TEXT', roundName: 'REM_ROUND_NAME',
           contactEmail: 'REM_CONTACT_EMAIL', fromName: 'REM_FROM_NAME', fromAddress: 'REM_FROM_ADDRESS', testAs: 'REM_TEST_AS', hold: 'REM_HOLD', askSchedule: 'REM_ASK_SCHEDULE' },
  DEFAULTS: { appUrl: '', deadlineText: '', roundName: '', contactEmail: 'atikant.s@cmu.ac.th', fromName: 'ระบบ e-EXAM', fromAddress: '', testAs: '', hold: '131307', askSchedule: '' },
  TZ: 'Asia/Bangkok',
  SENT_PROP: 'REM_SENT_TODAY',   // JSON {date:'yyyyMMdd', emails:[...]} กันส่งซ้ำในวันเดียวกัน
  PAUSE_MS: 300
};

/* =====================================================================
 * ADAPTER
 * ===================================================================== */

/** ชื่อที่ใช้ทักทาย (ADAPT: อ่านจากชีต Users คอลัมน์ Name; ไม่พบใช้ส่วนหน้าของอีเมล) */
function remDisplayName_(email) {
  try {
    var sh = eexamDb_().getSheetByName('Users');
    if (sh && sh.getLastRow() > 1) {
      var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0], iE = head.indexOf('Email'), iN = head.indexOf('Name');
      var rows = sh.getRange(2, 1, sh.getLastRow() - 1, head.length).getValues();
      for (var i = 0; i < rows.length; i++) if (iE >= 0 && iN >= 0 && sibLower_(rows[i][iE]) === sibLower_(email) && sibStr_(rows[i][iN])) return sibStr_(rows[i][iN]);
    }
  } catch (e) { /* ใช้ชื่อสำรอง */ }
  return sibStr_(email).split('@')[0];
}

/* =====================================================================
 * ตั้งค่า (Script Properties — ไม่ฝังในโค้ด)
 * ===================================================================== */

function remSettings_() {
  var out = {}, props = typeof PropertiesService !== 'undefined' ? PropertiesService.getScriptProperties() : null;
  Object.keys(REM.DEFAULTS).forEach(function (k) {
    var v = props ? props.getProperty(REM.PROPS[k]) : null;
    out[k] = v !== null && v !== undefined && v !== '' ? v : REM.DEFAULTS[k];
  });
  return out;
}

/** รันครั้งเดียวหลังแก้ค่าด้านล่างให้ถูก */
function setupReminderSettings() {
  var values = {
    REM_APP_URL: 'https://script.google.com/macros/s/ใส่-ID-ของเว็บแอป/exec',   // ลิงก์เว็บแอป e-EXAM ที่ deploy แล้ว
    // วันครบกำหนดอ่านจากระบบ (Exam_Sessions.Close_At) เอง ไม่ต้องตั้ง — REM_DEADLINE_TEXT ใช้เป็นค่าสำรองเท่านั้น
    REM_ROUND_NAME: 'กลางภาค 2/2569',
    REM_CONTACT_EMAIL: 'atikant.s@cmu.ac.th',
    REM_FROM_NAME: 'ระบบ e-EXAM คณะรัฐศาสตร์และรัฐประศาสนศาสตร์ มช.',
    REM_FROM_ADDRESS: ''   // ใส่อีเมลผู้ส่งของหน่วยงาน (ต้องเป็น "Send mail as" ของบัญชีเจ้าของสคริปต์) เว้นว่าง = ระบบปฏิเสธการส่ง
  };
  // เติมเฉพาะค่าที่ยังว่าง — ไม่เขียนทับค่าที่ตั้งไว้แล้ว (กันเผลอรันซ้ำแล้วลิงก์เว็บ/อีเมลผู้ส่งหาย) และไม่ตั้งค่าว่างทับของเดิม
  var props = PropertiesService.getScriptProperties(), set = {}, kept = [];
  Object.keys(values).forEach(function (k) {
    var cur = props.getProperty(k);
    if (cur !== null && cur !== undefined && cur !== '') kept.push(k);
    else if (values[k] !== '') set[k] = values[k];
  });
  if (Object.keys(set).length) props.setProperties(set, false);
  console.log('ตั้งค่าใหม่: ' + (Object.keys(set).join(', ') || '(ไม่มี)') + ' · คงค่าเดิม: ' + (kept.join(', ') || '(ไม่มี)'));
}

/* =====================================================================
 * ฟังก์ชันล้วน (ไม่แตะ Spreadsheet/อีเมล — ทดสอบด้วย node ได้)
 * ===================================================================== */

function remEsc_(s) {
  return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
function remFmtDate_(iso) {
  var m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? m[3] + '/' + m[2] + '/' + m[1] : '';
}

var REM_FORMAT_LABEL = { central: 'สอบในตาราง', online: 'สอบออนไลน์', no_exam: 'ไม่มีสอบ', self_arranged: 'สอบนอกตาราง', unscheduled: 'สอบนอกตาราง' };

/** ข้อความในวงเล็บ: รูปแบบการสอบ · วัน–เวลา · รูปแบบการส่งไฟล์ · รายละเอียดอื่น ๆ (ตัดส่วนที่ว่างออก) */
function remAnswerParts_(d) {
  var parts = [];
  parts.push(d.examMode === 'other' ? (d.examFormatOther || 'อื่น ๆ') : (REM_FORMAT_LABEL[d.examMode] || 'ยังไม่ได้ระบุรูปแบบ'));
  if (d.examMode === 'central') {
    if (d.date) parts.push(remFmtDate_(d.date) + (d.start ? ' ' + d.start + (d.end ? '–' + d.end : '') : '') +
      (d.scheduleSource === 'custom' ? ' (เลือกเอง)' : d.scheduleSource === 'registrar' ? ' (ตามตารางทะเบียน)' : ''));
    else parts.push('ยังไม่มีวัน–เวลาในระบบ');
  }
  if (d.examMode !== 'no_exam') {
    if (d.fileMode === 'self') parts.push('อาจารย์นำข้อสอบมาเอง');
    else if (d.fileMode === 'later') parts.push('ส่งไฟล์ข้อสอบภายหลัง');
    else if (d.fileMode === 'shared') parts.push('ใช้ข้อสอบร่วมกับตอน ' + (d.sharedSections || '-'));
    else if (d.fileCount > 0) parts.push('อัปโหลดไฟล์แล้ว ' + d.fileCount + ' ไฟล์');
    else parts.push('ยังไม่ได้ระบุวิธีส่งไฟล์');
  }
  if (d.note) parts.push(d.note);
  if (d.specialInstructions) parts.push(d.specialInstructions);
  var m = d.materials || {}, per = ' /คน', mats = [];
  if (m.answerBooklet) mats.push('สมุดคำตอบ' + (m.answerBookletQty ? ' × ' + m.answerBookletQty + per : ''));
  if (m.scratchPaper) mats.push('กระดาษ A4 เปล่า' + (m.scratchPaperQty ? ' × ' + m.scratchPaperQty + per : ''));
  if (m.bubbleSheet) mats.push('กระดาษคำตอบแบบฝน');
  if (m.other) mats.push((m.otherLabel || 'อื่น ๆ') + (m.otherQty ? ' × ' + m.otherQty : ''));
  if (mats.length) parts.push(mats.join(', '));
  return parts;
}

/** จัดกลุ่ม [{label, parts}] เป็นรายการ "ตอน 1, ตอน 3 → ข้อความเหมือนกัน" โดยคงลำดับ */
function remGroupByParts_(entries) {
  var groups = [], idx = {};
  entries.forEach(function (e) {
    var key = JSON.stringify(e.parts);
    if (idx[key] === undefined) { idx[key] = groups.length; groups.push({ labels: [], parts: e.parts }); }
    groups[idx[key]].labels.push(e.label);
  });
  return groups;
}

function remRowOrder_(a, b) {
  var ka = sibStr_(a.Course_Code) + '|' + sibSortKey_(a), kb = sibStr_(b.Course_Code) + '|' + sibSortKey_(b);
  return ka < kb ? -1 : ka > kb ? 1 : 0;
}

/**
 * รายงานของอาจารย์หนึ่งคน
 * @param {Object[]} rows  แถว Exam_Responses ทั้งชีต (object ตามชื่อหัว)
 * @return {{email, total, doneCount, pendingCount, doneCourses:Array, pendingCourses:Array}}
 */
function remBuildReport_(rows, sessionId, email, files) {
  files = files || {};
  var me = sibLower_(email);
  var mine = rows.filter(function (r) { return sibStr_(r.Session_ID) === sibStr_(sessionId) && sibLower_(r.Responsible_Email) === me; }).sort(remRowOrder_);
  var done = mine.filter(function (r) { return sibStr_(r.Status) === SIB.DONE_STATUS; });
  var pending = mine.filter(function (r) { return sibStr_(r.Status) !== SIB.DONE_STATUS; });
  var sibMap = sibBuildMap_(rows, sessionId, me);

  function byCourse(list, build) {
    var order = [], map = {};
    list.forEach(function (r) {
      var c = sibStr_(r.Course_Code);
      if (!map[c]) { map[c] = { code: c, title: sibStr_(r.Course_Title), rows: [] }; order.push(c); }
      map[c].rows.push(r);
    });
    return order.map(function (c) { return build(map[c]); });
  }

  var doneCourses = byCourse(done, function (c) {
    return { code: c.code, title: c.title, groups: remGroupByParts_(c.rows.map(function (r) { return { label: sibLabel_(r), parts: remAnswerParts_(sibDto_(r)) }; })) };
  });

  var pendingCourses = byCourse(pending, function (c) {
    // ตอนที่ค้างทุกตอนในวิชาเดียวกันเห็นคำตอบของตอนอื่นชุดเดียวกัน (ตอนอื่นที่ส่งแล้วในวิชานั้น)
    var siblings = [];
    c.rows.some(function (r) { var s = sibMap[sibStr_(r.Section_Key)]; if (s && s.length) { siblings = s; return true; } return false; });
    return {
      code: c.code, title: c.title,
      labels: c.rows.map(sibLabel_),
      siblingGroups: remGroupByParts_(siblings.map(function (d) { return { label: d.label, parts: remAnswerParts_(d) }; }))
    };
  });

  var fillCourses = byCourse(done, function (c) { return remFillSummary_(c); });
  var fileInfo = remFileSummary_(mine, files, byCourse);
  var sectionCourses = byCourse(mine, function (c) { return remSectionSummary_(c); });
  return { email: me, total: mine.length, doneCount: done.length, pendingCount: pending.length, doneCourses: doneCourses, pendingCourses: pendingCourses,
           fillCourses: fillCourses, fileCourses: fileInfo.courses, fileCounts: fileInfo.counts, fileCourseCounts: fileInfo.courseCounts, sectionCourses: sectionCourses };
}

/**
 * ข้อมูลของทุกตอนในวิชาเดียวกัน (ทั้งที่กรอกแล้วและยังไม่กรอก) จัดกลุ่มตอนที่ข้อมูลและที่มาเหมือนกัน
 * src: instructor | staff | system(+ref) | pending — ใช้แสดงข้อความสีแดงเมื่อระบบกรอกให้หรือยังไม่ได้กรอก
 */
function remSectionSummary_(c) {
  var entries = c.rows.map(function (r) {
    var pend = sibStr_(r.Status) !== SIB.DONE_STATUS;
    var src = pend ? { kind: 'pending', ref: '' } : remFillSource_(r);
    return { label: sibLabel_(r), parts: pend ? [] : remAnswerParts_(sibDto_(r)), src: src };
  });
  var groups = [], idx = {};
  entries.forEach(function (e) {
    var key = JSON.stringify([e.parts, e.src.kind, e.src.ref]);
    if (idx[key] === undefined) { idx[key] = groups.length; groups.push({ labels: [], parts: e.parts, src: e.src }); }
    groups[idx[key]].labels.push(e.label);
  });
  return { code: c.code, title: c.title, groups: groups };
}

/** ตอนนี้นับเป็นสอบกลางตามตาราง (central) หรือไม่ — ตรงกับ isCentralMode_ ของหลังบ้านที่คุมสิทธิ์แก้ไขในช่วงส่งไฟล์ */
function remIsCentral_(r) {
  var mode = sibStr_(r.Exam_Mode);
  if (mode) return mode === 'central';
  var fmt = sibStr_(r.Exam_Format);
  return fmt === '' || fmt === 'central';
}

/** ต้องการให้อาจารย์ดำเนินการอะไรอยู่ไหม: ยังไม่ได้กรอก หรือยังไม่ได้แนบไฟล์ */
function remNeedsAction_(rep) { return rep.pendingCount > 0 || (rep.fileCounts && rep.fileCounts.missing > 0); }

/** ที่มาของคำตอบ: instructor | staff | system(+อ้างอิง) — ดูจาก Reviewed_By / Review_Reason ที่ auto-fill และ staff-entry ลงไว้ */
function remFillSource_(r) {
  var by = sibStr_(r.Reviewed_By), reason = sibStr_(r.Review_Reason);
  if (/^system:/.test(by)) {
    var ref = reason.replace(/\s*\([^()]*\)\s*$/, '').replace(/^AUTO_FILL\s*/, '').trim();
    return { kind: 'system', ref: ref || 'ตอนอื่นในวิชาเดียวกัน' };
  }
  if (reason.indexOf('STAFF_ENTRY') === 0) return { kind: 'staff', ref: '' };
  return { kind: 'instructor', ref: '' };
}
function remFillSummary_(c) {
  var out = { code: c.code, title: c.title, instructor: [], staff: [], system: [] }, idx = {};
  c.rows.forEach(function (r) {
    var s = remFillSource_(r), label = sibLabel_(r);
    if (s.kind === 'instructor') out.instructor.push(label);
    else if (s.kind === 'staff') out.staff.push(label);
    else { if (idx[s.ref] === undefined) { idx[s.ref] = out.system.length; out.system.push({ ref: s.ref, labels: [] }); } out.system[idx[s.ref]].labels.push(label); }
  });
  return out;
}

/**
 * สถานะไฟล์ข้อสอบรายตอน: uploaded | exempt(นำมาเอง/ใช้ร่วม) | missing
 * นับเฉพาะตอนที่เป็นสอบกลางตามตาราง (central) และกรอกข้อมูลแล้ว เพราะช่วงส่งไฟล์ระบบให้แนบ/แก้ได้เฉพาะตอนเหล่านี้ (ข้ามตอนที่ไม่มีสอบ และตอนที่ไม่ได้กรอกซึ่งถูกตัดออกด้วย)
 */
function remFileSummary_(mine, files, byCourse) {
  var counts = { uploaded: 0, exempt: 0, missing: 0 };
  var list = mine.filter(function (r) { return sibStr_(r.Exam_Mode) !== 'no_exam' && sibStr_(r.Status) === SIB.DONE_STATUS && remIsCentral_(r); });   // ตอนที่ไม่ได้กรอกถูกตัดออก จึงไม่นับเป็นไฟล์ค้าง
  var courses = byCourse(list, function (c) {
    var o = { code: c.code, title: c.title, uploaded: [], exempt: [], missing: [] };
    c.rows.forEach(function (r) {
      var label = sibLabel_(r), d = sibDto_(r), n = files[sibStr_(r.Section_Key)] || d.fileCount || 0;
      if (n > 0) { o.uploaded.push({ label: label, note: n + ' ไฟล์' }); counts.uploaded++; }
      else if (d.fileMode === 'self') { o.exempt.push({ label: label, note: 'อาจารย์นำข้อสอบมาเอง' }); counts.exempt++; }
      else if (d.fileMode === 'shared') { o.exempt.push({ label: label, note: 'ใช้ข้อสอบร่วมกับตอน ' + (d.sharedSections || '-') }); counts.exempt++; }
      else { o.missing.push({ label: label, note: d.fileMode === 'later' ? 'เลือกส่งภายหลัง' : 'ยังไม่ได้ระบุวิธีส่ง' }); counts.missing++; }
    });
    return o;
  });
  var courseCounts = { total: courses.length, missing: courses.filter(function (c) { return c.missing.length > 0; }).length };
  return { courses: courses, counts: counts, courseCounts: courseCounts };
}

/** ตอนที่ต้องข้าม: ปิดแล้ว (Section_Exclusions Active) หรือพักไว้ (hold) — ใช้ตัดออกทั้งผู้รับและรายงาน */
function remSkipFilter_(rows, excludedKeys, holdText) {
  var holds = String(holdText || '').split(',').map(function (x) { return sibStr_(x); }).filter(function (x) { return x && x.toLowerCase() !== 'none'; });
  var ex = {}; (excludedKeys || []).forEach(function (k) { ex[sibStr_(k)] = true; });
  var kept = [], skipped = [];
  rows.forEach(function (r) {
    var key = sibStr_(r.Section_Key), course = sibStr_(r.Course_Code);
    var held = holds.some(function (h) { return h.indexOf('|') < 0 ? h === course : key.split('|').slice(1).join('|') === h || key === h; });
    (ex[key] ? skipped.push({ key: key, why: 'closed' }) : held ? skipped.push({ key: key, why: 'hold' }) : kept.push(r));
  });
  return { rows: kept, skipped: skipped };
}

/** จำนวนวันระหว่างสองวันที่ yyyy-mm-dd (ไม่ติดลบ) */
function remDaysBetween_(fromIso, toIso) {
  var a = String(fromIso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/), b = String(toIso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!a || !b) return null;
  var d = Math.round((Date.UTC(+b[1], +b[2] - 1, +b[3]) - Date.UTC(+a[1], +a[2] - 1, +a[3])) / 86400000);
  return d < 0 ? 0 : d;
}

var REM_TH_MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];

/** รับ Date หรือ "dd/mm/yyyy HH:mm" → {iso:'yyyy-mm-dd', hhmm:'HH:mm'} (ว่างถ้าอ่านไม่ได้) */
function remParseDateTime_(v) {
  if (v === null || v === undefined || v === '') return { iso: '', hhmm: '' };
  if (Object.prototype.toString.call(v) === '[object Date]') {
    return isNaN(v.getTime()) ? { iso: '', hhmm: '' } : { iso: Utilities.formatDate(v, REM.TZ, 'yyyy-MM-dd'), hhmm: Utilities.formatDate(v, REM.TZ, 'HH:mm') };
  }
  var m = String(v).trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ T]+(\d{1,2}):(\d{2}))?/);
  if (!m) { var iso = sibDate_(v); return { iso: iso, hhmm: '' }; }
  return { iso: m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2), hhmm: m[4] !== undefined ? ('0' + m[4]).slice(-2) + ':' + m[5] : '' };
}
function remAddDays_(iso, n) {
  var m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})$/); if (!m) return '';
  var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + n));
  return d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + d.getUTCDate()).slice(-2);
}
/** "2026-12-12" → "12 ธันวาคม 2569" */
function remThaiDate_(iso) {
  var m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? (+m[3]) + ' ' + REM_TH_MONTHS[+m[2] - 1] + ' ' + (+m[1] + 543) : '';
}

/**
 * วันเปิดรอบ/วันครบกำหนดกรอกข้อมูลจริงจากแถวรอบสอบในชีต Exam_Sessions (Open_At, Close_At) — ไม่พิมพ์เองในโค้ด
 * Close_At เวลา 00:00 หมายถึงสิ้นสุดวันก่อนหน้า (เช่น 13/12/2026 00:00 = สิ้นสุดวันที่ 12 ธ.ค. เวลา 23:59)
 * @return {{openIso:string, lastDayIso:string, lastTime:string}}
 */
function remSessionInfo_(sessionId) {
  var out = { openIso: '', lastDayIso: '', lastTime: '', filesLastDayIso: '', filesLastTime: '' };
  var sh = eexamDb_().getSheetByName('Exam_Sessions');
  if (!sh || sh.getLastRow() < 2) return out;
  var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0], c = {};
  head.forEach(function (h, i) { c[String(h)] = i; });
  if (c.Session_ID === undefined) return out;
  var rows = sh.getRange(2, 1, sh.getLastRow() - 1, head.length).getValues();
  for (var i = 0; i < rows.length; i++) {
    if (sibStr_(rows[i][c.Session_ID]) !== sibStr_(sessionId)) continue;
    out.openIso = c.Open_At !== undefined ? remParseDateTime_(rows[i][c.Open_At]).iso : '';
    var close = c.Close_At !== undefined ? remParseDateTime_(rows[i][c.Close_At]) : { iso: '', hhmm: '' };
    if (close.iso) {
      var midnight = close.hhmm === '' || close.hhmm === '00:00';
      out.lastDayIso = midnight ? remAddDays_(close.iso, -1) : close.iso;
      out.lastTime = midnight ? '23:59' : close.hhmm;
    }
    var fc = c.Files_Close_At !== undefined ? remParseDateTime_(rows[i][c.Files_Close_At]) : { iso: '', hhmm: '' };
    if (fc.iso) {
      var fm = fc.hhmm === '' || fc.hhmm === '00:00';
      out.filesLastDayIso = fm ? remAddDays_(fc.iso, -1) : fc.iso;
      out.filesLastTime = fm ? '23:59' : fc.hhmm;
    }
    break;
  }
  return out;
}

/** ข้อความ "ค้างมาแล้ว N วัน" — ว่างถ้ายังไม่ถึงวันแรก/ไม่มีข้อมูล */
function remDaysText_(ctx) {
  return ctx && ctx.pendingDays > 0 ? 'ค้างมาแล้ว ' + ctx.pendingDays + ' วัน' + (ctx.openText ? ' (นับจากเปิดรอบ ' + ctx.openText + ')' : '') : '';
}
/** ข้อความวันที่เหลือถึงวันครบกำหนดจริง (ว่างถ้าไม่มีข้อมูล) */
function remDaysLeftText_(ctx) {
  if (!ctx || ctx.daysLeft === null || ctx.daysLeft === undefined) return '';
  if (ctx.daysLeft < 0) return 'เลยกำหนดแล้ว';
  if (ctx.daysLeft === 0) return 'วันนี้เป็นวันสุดท้าย';
  if (ctx.daysLeft === 1) return 'เหลืออีก 1 วัน (พรุ่งนี้เป็นวันสุดท้าย)';
  return 'เหลืออีก ' + ctx.daysLeft + ' วัน';
}

/** ข้อความนับถอยหลังส่งไฟล์ข้อสอบ (ว่างถ้าไม่มีข้อมูล) */
function remFilesLeftText_(ctx) {
  if (!ctx || ctx.filesDaysLeft === null || ctx.filesDaysLeft === undefined) return '';
  if (ctx.filesDaysLeft < 0) return 'เลยกำหนดส่งไฟล์แล้ว';
  if (ctx.filesDaysLeft === 0) return 'วันนี้เป็นวันสุดท้ายของการส่งไฟล์';
  if (ctx.filesDaysLeft === 1) return 'พรุ่งนี้เป็นวันสุดท้าย';
  return 'อีก ' + ctx.filesDaysLeft + ' วัน';
}

function remSubject_(rep, st, ctx) {
  var round = st.roundName ? ' ' + st.roundName : '';
  if (ctx && ctx.ask) return '[e-EXAM] ขอความอนุเคราะห์แจ้งวัน–เวลาและรูปแบบการสอบ' + round;
  var miss = rep.fileCounts ? rep.fileCounts.missing : 0;
  return miss > 0
    ? '[e-EXAM] ขอความร่วมมือส่งไฟล์ข้อสอบ' + round + ': ท่านยังไม่ได้แนบไฟล์ ' + miss + ' ตอน'
    : '[e-EXAM] ขอความร่วมมือตรวจสอบข้อมูลการสอบ' + round;
}

/* ---------- HTML (อีเมลควรใช้ตาราง + inline style เพื่อให้จัดตำแหน่งตรงทุกโปรแกรมอีเมล) ---------- */
/* TH Sarabun ตัวเล็กกว่าฟอนต์ทั่วไป จึงใช้ขนาดตัวอักษรใหญ่ขึ้น (หลัก 18px) — โปรแกรมอีเมลจะแสดงได้เมื่อเครื่องผู้รับมีฟอนต์นี้ ไม่มีจะใช้ Tahoma แทน */
var REM_FONT = "font-family:'TH Sarabun New','TH SarabunPSK','THSarabunNew','Sarabun',Tahoma,Arial,sans-serif;";

function remBox_(color, bg, title, innerHtml) {
  return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;border:1px solid ' + color + ';border-left:6px solid ' + color + ';border-radius:10px;background:' + bg + ';">' +
    '<tr><td align="left" style="padding:14px 16px;' + REM_FONT + 'font-size:18px;line-height:1.5;color:#1c2333;text-align:left;">' +
    '<div style="font-size:21px;font-weight:bold;margin:0 0 8px;color:#1c2333;">' + title + '</div>' + innerHtml + '</td></tr></table>';
}
function remGap_() { return '<tr><td height="14" style="font-size:0;line-height:0;">&nbsp;</td></tr>'; }

function remCoursesHtml_(courses, renderBody) {
  return courses.map(function (c) {
    return '<div style="margin:0 0 10px;"><div style="font-weight:bold;">' + remEsc_(c.code) + ' · ' + remEsc_(c.title) + '</div>' + renderBody(c) + '</div>';
  }).join('');
}
function remGroupLineHtml_(g) {
  return '<div style="margin:2px 0 2px 12px;">• <b>' + remEsc_(g.labels.join(', ')) + '</b> <span style="color:#4b556b;">(' + g.parts.map(remEsc_).join(' · ') + ')</span></div>';
}

/** ข้อความที่มาของข้อมูลที่ระบบกรอกให้ เช่น "ระบบกรอกให้ จาก ตอน 001" */
function remSystemFillText_(ref) {
  ref = sibStr_(ref);
  return /^จาก/.test(ref) ? 'ระบบกรอกให้ ' + ref : 'ระบบกรอกให้ตาม' + (ref ? ' ' + ref : 'ตอนอื่นในวิชาเดียวกัน');
}

/** กล่องที่ 1: ข้อมูลของทุกตอนที่อาจารย์ดูแล — ตัวหนังสือสีแดง = ระบบกรอกให้แทน หรือยังไม่ได้กรอก */
function remSectionsBoxHtml_(rep, ask) {
  if (!rep.sectionCourses.length) return '<div style="color:#4b556b;">ไม่พบตอนที่ท่านรับผิดชอบในรอบนี้</div>';
  return remCoursesHtml_(rep.sectionCourses, function (c) {
    return c.groups.map(function (g) {
      var labels = '<b>' + remEsc_(g.labels.join(', ')) + '</b>';
      if (g.src.kind === 'pending' && ask)
        return '<div style="margin:2px 0 2px 12px;color:#c0211a;">• ' + labels + ' <b>รอข้อมูลจากท่าน</b> (วัน–เวลาและรูปแบบการสอบ)</div>';
      if (g.src.kind === 'pending')
        return '<div style="margin:2px 0 2px 12px;color:#c0211a;">• <s>' + labels + '</s> <b>ตัดออก ไม่มีการจัดการสอบ</b> เนื่องจากไม่มีการกรอกข้อมูล</div>';
      var detail = g.parts.map(remEsc_).join(' · ');
      if (g.src.kind === 'system')
        return '<div style="margin:2px 0 2px 12px;color:#c0211a;">• ' + labels + ' (' + detail + ') — <b>' + remEsc_(remSystemFillText_(g.src.ref)) + '</b></div>';
      return '<div style="margin:2px 0 2px 12px;">• ' + labels + ' <span style="color:#4b556b;">(' + detail + ')</span>' +
        (g.src.kind === 'staff' ? ' <span style="color:#4b556b;">— เจ้าหน้าที่บันทึกให้ตามที่ท่านแจ้ง</span>' : '') + '</div>';
    }).join('');
  });
}

/** กล่องพิเศษบนสุดสำหรับอาจารย์ที่ยังไม่มีข้อมูลการสอบ: ขอให้แจ้งวัน–เวลา รูปแบบการสอบ และข้อมูลอื่นเพื่อให้เจ้าหน้าที่กรอกให้ */
function remAskBoxHtml_(st, ctx) {
  var contact = remEsc_(st.contactEmail), fd = remEsc_(ctx.filesDeadlineText || '');
  function li(t) { return '<div style="margin:3px 0 3px 12px;">' + t + '</div>'; }
  return remBox_('#c0211a', '#fff4f2', 'ขอความอนุเคราะห์: โปรดแจ้งข้อมูลการสอบของท่าน',
    '<div style="margin:0 0 8px;">ขณะนี้ระบบยังไม่มีข้อมูลการสอบของท่าน จึงขอความกรุณาท่านตอบกลับอีเมลฉบับนี้ (หรือแจ้งที่ <b>' + contact + '</b>) ตามหัวข้อต่อไปนี้ เจ้าหน้าที่จะกรอกข้อมูลในระบบให้ตามที่ท่านแจ้ง</div>' +
    li('<b>1. วัน–เวลาสอบ</b> ที่ท่านได้ตกลงไว้กับนักศึกษาแล้ว') +
    li('<b>2. รูปแบบการสอบ</b> (เลือกข้อใดข้อหนึ่ง)') +
    '<div style="margin:0 0 0 34px;">• สอบในตาราง ตามช่วงสอบที่มหาวิทยาลัยกำหนด<br>• จัดสอบในคาบเรียนเอง<br>• จัดสอบนอกเวลา<br>• สอบออนไลน์<br>• ไม่มีการสอบ</div>' +
    li('<b>3. ข้อมูลอื่นที่ใช้กรอกในระบบ</b> เช่น จำนวนสมุดคำตอบ กระดาษ A4 เปล่า วิธีส่งข้อสอบ (ส่งไฟล์ในระบบ / นำมาเอง / ใช้ร่วมกับตอนอื่น) และหมายเหตุ') +
    '<div style="margin:10px 0 0;">หลังจากเจ้าหน้าที่กรอกให้แล้ว ท่านสามารถเข้าระบบเพื่อดำเนินการขั้นตอนอื่นๆ ได้ตามที่กำหนด' + (fd ? ' (ส่งไฟล์ข้อสอบภายใน <b>' + fd + '</b>)' : '') + '</div>');
}

function remFileLinesHtml_(items, icon, color, text) {
  return items.length ? '<div style="margin:2px 0 2px 12px;">' + icon + ' <b>' + remEsc_(items.map(function (x) { return x.label; }).join(', ')) + '</b> <span style="color:' + color + ';">' + text + '</span></div>' : '';
}
/** กล่องที่ 2: สรุปไฟล์ข้อสอบ — ค้างกี่ตอน/กี่วิชา วิชาไหนแนบแล้วหรือยัง */
function remFileBoxHtml_(rep) {
  var cnt = rep.fileCounts, cc = rep.fileCourseCounts || { total: rep.fileCourses.length, missing: 0 };
  if (!rep.fileCourses.length) return '<div style="color:#4b556b;">ท่านไม่มีตอนที่ต้องส่งไฟล์ข้อสอบในรอบนี้</div>';
  var head = cnt.missing > 0
    ? '<div style="margin:0 0 8px;"><span style="font-size:30px;font-weight:bold;color:#c0211a;">' + cnt.missing + '</span> <span>ตอน (' + cc.missing + ' วิชา) <b style="color:#c0211a;">ยังไม่ได้แนบไฟล์ข้อสอบ</b></span></div>'
    : '<div style="margin:0 0 8px;color:#16866b;font-weight:bold;">ท่านแนบไฟล์ข้อสอบครบทุกตอนที่ต้องส่งแล้ว ขอบคุณครับ/ค่ะ</div>';
  return head + '<div style="color:#4b556b;font-size:16px;margin:0 0 8px;">แนบแล้ว <b>' + cnt.uploaded + '</b> ตอน · ไม่ต้องแนบ <b>' + cnt.exempt + '</b> ตอน · ยังไม่ได้แนบ <b>' + cnt.missing + '</b> ตอน (จากทั้งหมด ' + (cnt.uploaded + cnt.exempt + cnt.missing) + ' ตอน ' + cc.total + ' วิชา)</div>' +
    remCoursesHtml_(rep.fileCourses, function (c) {
      var h = c.missing.map(function (x) { return '<div style="margin:2px 0 2px 12px;">✖ <b>' + remEsc_(x.label) + '</b> <span style="color:#c0211a;">ยังไม่ได้แนบไฟล์ (' + remEsc_(x.note) + ')</span></div>'; }).join('');
      h += remFileLinesHtml_(c.uploaded, '✔', '#16866b', 'แนบไฟล์แล้ว (' + c.uploaded.map(function (x) { return x.note; }).filter(function (v, i, a) { return a.indexOf(v) === i; }).join(', ') + ')');
      h += c.exempt.map(function (x) { return '<div style="margin:2px 0 2px 12px;">○ <b>' + remEsc_(x.label) + '</b> <span style="color:#4b556b;">ไม่ต้องแนบ — ' + remEsc_(x.note) + '</span></div>'; }).join('');
      return h;
    });
}

function remRenderHtml_(rep, st, ctx) {
  var name = remEsc_(ctx.name || rep.email);
  var url = remEsc_(st.appUrl || '#');
  var round = remEsc_(st.roundName || '');
  var filesDeadline = remEsc_(ctx.filesDeadlineText || '');
  var contact = remEsc_(st.contactEmail);

  var box1 = remBox_('#33518c', '#f3f6fc', 'ข้อมูลการสอบของท่านในระบบ (' + rep.total + ' ตอน)',
    remSectionsBoxHtml_(rep, ctx.ask));
  var box2 = remBox_('#0f7b8a', '#eefafb', 'สรุปไฟล์ข้อสอบ', remFileBoxHtml_(rep));

  var button = '<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="left"><tr>' +
    '<td align="center" bgcolor="#33518c" style="border-radius:10px;"><a href="' + url + '" target="_blank" rel="noopener" style="display:inline-block;padding:12px 28px;' + REM_FONT +
    'font-size:20px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:10px;">เข้าสู่ระบบ e-EXAM</a></td></tr></table>';

  return '<!DOCTYPE html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + remEsc_(st.roundName || 'e-EXAM') + '</title></head>' +
    '<body style="margin:0;padding:0;background:#f3f5fa;' + REM_FONT + '">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f3f5fa;"><tr><td align="center" style="padding:24px 12px;">' +
    '<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border:1px solid #dfe4ef;border-radius:14px;border-collapse:separate;">' +
    '<tr><td align="left" bgcolor="#1e2f56" style="padding:18px 24px;border-radius:14px 14px 0 0;' + REM_FONT + 'color:#ffffff;text-align:left;">' +
    '<div style="font-size:26px;font-weight:bold;">e-EXAM</div><div style="font-size:18px;opacity:.9;">สรุปข้อมูลการสอบ' + (round ? ' ' + round : '') + '</div></td></tr>' +
    '<tr><td align="left" style="padding:22px 24px;' + REM_FONT + 'font-size:18px;line-height:1.55;color:#1c2333;text-align:left;">' +
    '<p style="margin:0 0 12px;">เรียน อาจารย์ <b>' + name + '</b></p>' +
    '<p style="margin:0 0 12px;">ขอความร่วมมือท่านตรวจสอบข้อมูลการสอบ' + (round ? ' ' + round : '') + ' ของท่านในระบบ e-EXAM ตามสรุปด้านล่าง</p>' +
    '<p style="margin:0 0 16px;">ขณะนี้ระบบเปิดให้ท่าน<b>ส่งไฟล์ข้อสอบ</b>และกรอกหรือแก้ไขข้อมูลส่วนอื่นที่<b>ไม่ใช่วัน–เวลาสอบ</b> (เช่น สมุดคำตอบ กระดาษ A4 เปล่า และหมายเหตุ) ได้' +
    ' <b>เฉพาะตอนวิชาที่เลือกสอบกลางภาคตามตาราง (สอบ central) เท่านั้น</b>' + (filesDeadline ? ' ภายใน <b>' + filesDeadline + '</b>' : '') +
    ' จึงขอความกรุณาท่านเข้าตรวจสอบและดำเนินการตามความเหมาะสม ขอขอบพระคุณอย่างสูงมา ณ ที่นี้</p>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">' +
    (ctx.ask ? '<tr><td>' + remAskBoxHtml_(st, ctx) + '</td></tr>' + remGap_() : '') +
    '<tr><td>' + box1 + '</td></tr>' + remGap_() + '<tr><td>' + box2 + '</td></tr>' + remGap_() +
    '<tr><td align="left">' + button + '</td></tr></table>' +
    '<p style="margin:16px 0 0;font-size:15px;color:#6b7280;word-break:break-all;word-wrap:break-word;">หากปุ่มกดไม่ได้ คัดลอกลิงก์นี้ไปเปิดในเบราว์เซอร์: ' + url + '</p>' +
    '</td></tr>' +
    '<tr><td align="left" style="padding:16px 24px 22px;border-top:1px solid #e6e9f2;' + REM_FONT + 'font-size:17px;line-height:1.55;color:#1c2333;text-align:left;">' +
    'หากต้องการเปลี่ยนแปลงข้อมูลส่วนใด หรือพบปัญหาเกี่ยวกับระบบ สามารถติดต่อได้ที่อีเมล <a href="mailto:' + contact + '" style="color:#33518c;font-weight:bold;">' + contact + '</a>' +
    '<div style="margin-top:8px;font-size:15px;color:#6b7280;">อีเมลฉบับนี้ส่งจากระบบ e-EXAM คณะรัฐศาสตร์และรัฐประศาสนศาสตร์ มหาวิทยาลัยเชียงใหม่</div></td></tr>' +
    '</table></td></tr></table></body></html>';
}

/** ข้อความล้วน (สำรองสำหรับโปรแกรมอีเมลที่ไม่แสดง HTML) */
function remRenderText_(rep, st, ctx) {
  var L = [];
  L.push('เรียน อาจารย์ ' + (ctx.name || rep.email));
  L.push('');
  L.push('ขอความร่วมมือท่านตรวจสอบข้อมูลการสอบ' + (st.roundName ? ' ' + st.roundName : '') + ' ของท่านในระบบ e-EXAM ตามสรุปด้านล่าง');
  L.push('ขณะนี้ระบบเปิดให้ส่งไฟล์ข้อสอบและกรอก/แก้ไขข้อมูลส่วนอื่นที่ไม่ใช่วัน–เวลาสอบ (เช่น สมุดคำตอบ กระดาษ A4 เปล่า หมายเหตุ) ได้ ' +
         'เฉพาะตอนวิชาที่เลือกสอบกลางภาคตามตาราง (สอบ central) เท่านั้น' + (ctx.filesDeadlineText ? ' ภายใน ' + ctx.filesDeadlineText : ''));
  L.push('');
  if (ctx.ask) {
    L.push('[ขอความอนุเคราะห์: โปรดแจ้งข้อมูลการสอบของท่าน]');
    L.push('ขณะนี้ระบบยังไม่มีข้อมูลการสอบของท่าน ขอความกรุณาตอบกลับอีเมลฉบับนี้ (หรือแจ้งที่ ' + st.contactEmail + ') เจ้าหน้าที่จะกรอกในระบบให้ตามที่ท่านแจ้ง');
    L.push('  1. วัน–เวลาสอบที่ได้ตกลงไว้กับนักศึกษาแล้ว');
    L.push('  2. รูปแบบการสอบ (เลือกข้อใดข้อหนึ่ง): สอบในตารางตามช่วงสอบที่มหาวิทยาลัยกำหนด / จัดสอบในคาบเรียนเอง / จัดสอบนอกเวลา / สอบออนไลน์ / ไม่มีการสอบ');
    L.push('  3. ข้อมูลอื่นที่ใช้กรอกในระบบ เช่น จำนวนสมุดคำตอบ กระดาษ A4 เปล่า วิธีส่งข้อสอบ และหมายเหตุ');
    L.push('หลังจากเจ้าหน้าที่กรอกให้แล้ว ท่านสามารถเข้าระบบเพื่อดำเนินการขั้นตอนอื่นๆ ได้ตามที่กำหนด' + (ctx.filesDeadlineText ? ' (ส่งไฟล์ข้อสอบภายใน ' + ctx.filesDeadlineText + ')' : ''));
    L.push('');
  }
  L.push('[ข้อมูลการสอบของท่านในระบบ: ' + rep.total + ' ตอน]');
  rep.sectionCourses.forEach(function (c) {
    L.push(c.code + ' ' + c.title);
    c.groups.forEach(function (g) {
      var labels = g.labels.join(', ');
      if (g.src.kind === 'pending' && ctx.ask) L.push('  ! ' + labels + ': รอข้อมูลจากท่าน (วัน–เวลาและรูปแบบการสอบ)');
      else if (g.src.kind === 'pending') L.push('  ! ~~' + labels + '~~ ตัดออก ไม่มีการจัดการสอบ เนื่องจากไม่มีการกรอกข้อมูล');
      else if (g.src.kind === 'system') L.push('  ! ' + labels + ' (' + g.parts.join(' · ') + ') — ' + remSystemFillText_(g.src.ref));
      else L.push('  - ' + labels + ' (' + g.parts.join(' · ') + ')' + (g.src.kind === 'staff' ? ' — เจ้าหน้าที่บันทึกให้ตามที่ท่านแจ้ง' : ''));
    });
  });
  L.push('');
  var cc = rep.fileCourseCounts || { total: rep.fileCourses.length, missing: 0 };
  L.push('[สรุปไฟล์ข้อสอบ] แนบแล้ว ' + rep.fileCounts.uploaded + ' · ไม่ต้องแนบ ' + rep.fileCounts.exempt + ' · ยังไม่ได้แนบ ' + rep.fileCounts.missing + ' ตอน (' + cc.missing + ' วิชา)');
  rep.fileCourses.forEach(function (c) {
    L.push(c.code + ' ' + c.title);
    c.missing.forEach(function (x) { L.push('  ! ' + x.label + ': ยังไม่ได้แนบไฟล์ (' + x.note + ')'); });
    if (c.uploaded.length) L.push('  - ' + c.uploaded.map(function (x) { return x.label; }).join(', ') + ': แนบไฟล์แล้ว');
    c.exempt.forEach(function (x) { L.push('  - ' + x.label + ': ไม่ต้องแนบ (' + x.note + ')'); });
  });
  L.push('');
  L.push('เข้าสู่ระบบ: ' + (st.appUrl || ''));
  L.push('หากต้องการเปลี่ยนแปลงข้อมูลส่วนใด หรือพบปัญหาเกี่ยวกับระบบ ติดต่อได้ที่ ' + st.contactEmail);
  return L.join('\n');
}

/* =====================================================================
 * อ่านข้อมูล / ส่ง
 * ===================================================================== */

function remNowText_() { return Utilities.formatDate(new Date(), REM.TZ, 'd/M/yyyy HH:mm') + ' น.'; }

/** อีเมลผู้รับผิดชอบทั้งหมดในรอบนี้ (ไม่ซ้ำ) */
function remRecipients_(rows, sessionId) {
  var seen = {}, out = [];
  rows.forEach(function (r) {
    if (sibStr_(r.Session_ID) !== sibStr_(sessionId)) return;
    var e = sibLower_(r.Responsible_Email);
    if (e && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) && !seen[e]) { seen[e] = true; out.push(e); }
  });
  return out.sort();
}

/** แถวใน Section_Exclusions ที่ Active=TRUE ของรอบนี้ → รายการ Section_Key */
function remExcludedKeys_() {
  var sh = eexamDb_().getSheetByName('Section_Exclusions');
  if (!sh || sh.getLastRow() < 2) return [];
  var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0], c = {};
  head.forEach(function (h, i) { c[String(h)] = i; });
  if (c.Section_Key === undefined || c.Active === undefined) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, head.length).getValues().filter(function (r) {
    return /^(true|1|yes)$/i.test(sibStr_(r[c.Active])) && !sibStr_(c.Restored_At !== undefined ? r[c.Restored_At] : '');
  }).map(function (r) { return sibStr_(r[c.Section_Key]); });
}
/** จำนวนไฟล์ที่อัปแล้ว (Status = uploaded) ต่อ Section_Key จากชีต Exam_Materials; ไม่มีชีต = ว่าง */
function remReadFiles_() {
  var sh = eexamDb_().getSheetByName('Exam_Materials'), out = {};
  if (!sh || sh.getLastRow() < 2) return out;
  var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0], c = {};
  head.forEach(function (h, i) { c[String(h)] = i; });
  if (c.Section_Key === undefined) return out;
  sh.getRange(2, 1, sh.getLastRow() - 1, head.length).getValues().forEach(function (r) {
    var st = c.Status !== undefined ? sibLower_(r[c.Status]) : 'uploaded';
    if (st !== 'uploaded') return;
    var k = sibStr_(r[c.Section_Key]); out[k] = (out[k] || 0) + 1;
  });
  return out;
}

function remPlan_() {
  SIB_SCHED_ = null;
  var session = eexamActiveSession_();
  if (!session) throw new Error('ไม่มีรอบสอบที่เปิดใช้งาน');
  var skip = remSkipFilter_(sibReadRows_(), remExcludedKeys_(), remSettings_().hold), rows = skip.rows, files = remReadFiles_();
  var emails = remRecipients_(rows, session.sessionId);
  var info = remSessionInfo_(session.sessionId), todayIso = Utilities.formatDate(new Date(), REM.TZ, 'yyyy-MM-dd');
  var filesLeft = info.filesLastDayIso ? (todayIso > info.filesLastDayIso ? -remDaysBetween_(info.filesLastDayIso, todayIso) : remDaysBetween_(todayIso, info.filesLastDayIso)) : null;
  var ask = String(remSettings_().askSchedule || '').split(',').map(sibLower_).filter(function (x) { return x; });
  return { session: session, rows: rows, emails: emails, files: files, skipped: skip.skipped, ask: ask,
           filesDeadlineText: info.filesLastDayIso ? remThaiDate_(info.filesLastDayIso) + ' เวลา ' + info.filesLastTime + ' น.' : '', filesDaysLeft: filesLeft,
           openText: remFmtDate_(info.openIso), pendingDays: info.openIso ? remDaysBetween_(info.openIso, todayIso) : null,
           deadlineText: info.lastDayIso ? remThaiDate_(info.lastDayIso) + ' เวลา ' + info.lastTime + ' น.' : '',
           daysLeft: info.lastDayIso && remDaysBetween_(todayIso, info.lastDayIso) !== null
             ? (todayIso > info.lastDayIso ? -remDaysBetween_(info.lastDayIso, todayIso) : remDaysBetween_(todayIso, info.lastDayIso)) : null,
           reports: emails.map(function (e) { return remBuildReport_(rows, session.sessionId, e, files); }) };
}

/** ตั้งค่าที่ใช้จริง: วันครบกำหนดมาจากระบบ (Exam_Sessions.Close_At) ถ้าอ่านไม่ได้จึงใช้ REM_DEADLINE_TEXT สำรอง */
function remEffective_(st, plan) {
  var o = {}; Object.keys(st).forEach(function (k) { o[k] = st[k]; });
  if (plan.deadlineText) o.deadlineText = plan.deadlineText;
  return o;
}
function remCtx_(to, plan, nowText) {
  return { name: remDisplayName_(to), nowText: nowText, pendingDays: plan.pendingDays, openText: plan.openText, daysLeft: plan.daysLeft, filesDeadlineText: plan.filesDeadlineText, filesDaysLeft: plan.filesDaysLeft,
           ask: (plan.ask || []).indexOf(sibLower_(to)) >= 0 };
}

function remAssertReady_(st, forSend) {
  if (!st.appUrl || /ใส่-ID/.test(st.appUrl)) throw new Error('ยังไม่ได้ตั้งลิงก์เว็บ: แก้ค่าใน setupReminderSettings() แล้วรัน (REM_APP_URL)');
  if (forSend && !st.deadlineText) throw new Error('ไม่พบวันครบกำหนด: ตรวจ Close_At ของรอบในชีต Exam_Sessions หรือตั้ง REM_DEADLINE_TEXT สำรอง');
}

/**
 * ผู้ส่งต้องถูกตั้งไว้ชัดเจน (REM_FROM_ADDRESS) และต้องเป็น "Send mail as" ของบัญชีเจ้าของสคริปต์ (หรือเป็นบัญชีเจ้าของเอง)
 * ไม่ตั้ง = ปฏิเสธการส่ง กันหลุดไปส่งจากบัญชีส่วนตัวโดยไม่ตั้งใจ — ถ้าตั้งใจส่งจากบัญชีเจ้าของสคริปต์ ส่ง {allowDefaultSender:true}
 * @return {string} อีเมลผู้ส่งที่ใช้ ('' = ผู้ส่งเริ่มต้นของบัญชีเจ้าของสคริปต์ เมื่อได้รับอนุญาต)
 */
function remAssertSender_(st, opts) {
  var from = sibStr_(st.fromAddress);
  if (!from) {
    if (opts && opts.allowDefaultSender === true) return '';
    throw new Error('ยังไม่ได้ตั้งอีเมลผู้ส่ง (REM_FROM_ADDRESS) — ตั้งเป็นอีเมลหน่วยงานที่เป็น "Send mail as" ของบัญชีเจ้าของสคริปต์ ' +
                    '(ถ้าตั้งใจส่งจากบัญชีเจ้าของสคริปต์ ให้เรียกด้วย {allowDefaultSender:true})');
  }
  var owner = sibLower_(Session.getEffectiveUser().getEmail()), aliases = GmailApp.getAliases().map(sibLower_);
  if (sibLower_(from) !== owner && aliases.indexOf(sibLower_(from)) < 0) {
    throw new Error('อีเมลผู้ส่ง ' + from + ' ไม่ได้ตั้งเป็น "Send mail as" ของบัญชีเจ้าของสคริปต์ (Gmail > การตั้งค่า > บัญชีและการนำเข้า > ส่งเมลเป็น) ' +
                    'อีเมลที่ใช้ได้: ' + aliases.join(', '));
  }
  return from;
}

function remSendOne_(to, rep, st, nowText, plan) {
  var ctx = remCtx_(to, plan, nowText);
  remDeliver_(to, remSubject_(rep, st, ctx), remRenderText_(rep, st, ctx), remRenderHtml_(rep, st, ctx), st);
}
/** ส่งจริง: มีผู้ส่ง (alias) → GmailApp พร้อม from, ไม่มี (ได้รับอนุญาตแล้ว) → MailApp ผู้ส่งเริ่มต้น; ตั้ง Reply-To เป็นอีเมลติดต่อเสมอ */
function remDeliver_(to, subject, text, html, st) {
  if (sibStr_(st.fromAddress)) GmailApp.sendEmail(to, subject, text, { htmlBody: html, name: st.fromName, replyTo: st.contactEmail, from: st.fromAddress });
  else MailApp.sendEmail({ to: to, subject: subject, body: text, htmlBody: html, name: st.fromName, replyTo: st.contactEmail });
}

/** ดูแผน ไม่ส่งอะไร */
function previewReminders() {
  var plan = remPlan_(), st = remEffective_(remSettings_(), plan);
  var pend = plan.reports.filter(remNeedsAction_).length;
  var msg = 'รอบ ' + plan.session.sessionId + ' · ผู้รับ ' + plan.emails.length + ' คน (ต้องดำเนินการ ' + pend + ' คน, ครบแล้ว ' + (plan.emails.length - pend) +
            ' คน) · โควตาอีเมลที่เหลือวันนี้ ' + MailApp.getRemainingDailyQuota() +
            ' · ลิงก์เว็บ: ' + (st.appUrl || 'ยังไม่ตั้ง') + ' · ผู้ส่ง: ' + (st.fromAddress || 'ยังไม่ตั้ง (จะปฏิเสธการส่ง)') + ' · ครบกำหนด (จากระบบ): ' + (st.deadlineText || 'ไม่พบ') + ' · ค้างมาแล้ว ' + plan.pendingDays + ' วัน (เปิดรอบ ' + plan.openText + ')' +
            ' · ส่งไฟล์ครบกำหนด ' + (plan.filesDeadlineText || 'ไม่พบ') + ' (เหลือ ' + plan.filesDaysLeft + ' วัน)' +
            ' · ขอข้อมูลการสอบ (REM_ASK_SCHEDULE) ' + plan.ask.length + ' คน' +
            ' · ข้ามตอน ' + plan.skipped.length + ' (' + plan.skipped.map(function (x) { return x.key + ':' + x.why; }).join(', ') + ')';
  console.log(msg);
  return msg;
}

/** ส่งตัวอย่างของอาจารย์หนึ่งคน (REM_TEST_AS) ให้ผู้รันสคริปต์เองเท่านั้น */
function sendReminderTestToMe(opts) {
  var plan = remPlan_(), st = remEffective_(remSettings_(), plan); remAssertReady_(st, false);
  if (sibStr_(st.fromAddress)) remAssertSender_(st, opts);                 // ทดสอบด้วยผู้ส่งตัวจริง จะได้รู้ก่อนว่า alias ใช้ได้
  var asEmail = sibLower_(st.testAs);
  if (!asEmail || plan.emails.indexOf(asEmail) < 0) throw new Error('ตั้ง REM_TEST_AS เป็นอีเมลอาจารย์ที่มีตอนในรอบนี้ก่อน');
  var me = Session.getActiveUser().getEmail() || Session.getEffectiveUser().getEmail();
  var rep = remBuildReport_(plan.rows, plan.session.sessionId, asEmail, plan.files);
  var ctx = remCtx_(asEmail, plan, remNowText_());
  remDeliver_(me, '[ทดสอบ] ' + remSubject_(rep, st, ctx), remRenderText_(rep, st, ctx), remRenderHtml_(rep, st, ctx), st);
  console.log('ส่งตัวอย่างให้ตัวเองแล้ว (อีเมลของอาจารย์ที่ใช้จำลองไม่ได้รับอะไร)');
}

/**
 * ส่งอีเมลสรุปให้อาจารย์ทุกคนที่เป็นผู้รับผิดชอบตอน (รวมคนที่ครบแล้ว เพื่อเป็นการรายงาน)
 * @param {{onlyPending?:boolean, force?:boolean, confirm?:boolean, allowDefaultSender?:boolean}=} opts  onlyPending = ส่งเฉพาะคนที่ยังค้าง · force = ข้ามกันส่งซ้ำของวันนี้ · allowDefaultSender = ยอมส่งจากบัญชีเจ้าของสคริปต์เมื่อไม่ได้ตั้ง REM_FROM_ADDRESS
 */
function sendRemindersToAll(opts) {
  opts = opts || {};
  var plan = remPlan_(), st = remEffective_(remSettings_(), plan); remAssertReady_(st, true);
  var targets = plan.reports.filter(function (r) { return !opts.onlyPending || remNeedsAction_(r); });

  var today = Utilities.formatDate(new Date(), REM.TZ, 'yyyyMMdd'), props = PropertiesService.getScriptProperties();
  var log = {}; try { log = JSON.parse(props.getProperty(REM.SENT_PROP) || '{}'); } catch (e) { log = {}; }
  if (log.date !== today) log = { date: today, emails: [] };
  var already = opts.force ? [] : log.emails;
  var todo = targets.filter(function (r) { return already.indexOf(r.email) < 0; });

  var quota = MailApp.getRemainingDailyQuota();
  if (todo.length > quota) throw new Error('โควตาอีเมลวันนี้ไม่พอ: ต้องส่ง ' + todo.length + ' ฉบับ เหลือ ' + quota);
  if (!todo.length) { console.log('ไม่มีผู้รับที่ต้องส่ง (ส่งไปแล้วในวันนี้ ' + already.length + ' คน)'); return { sent: 0, failed: 0, skipped: already.length }; }

  var sender = remAssertSender_(st, opts) || '(ผู้ส่งเริ่มต้นของบัญชีเจ้าของสคริปต์)';
  var ok = false;
  try {
    ok = Browser.msgBox('ยืนยันการส่ง', 'ส่งจาก ' + sender + ' ถึงอาจารย์ ' + todo.length + ' คน (ต้องดำเนินการ ' + todo.filter(remNeedsAction_).length +
      ' คน) ครบกำหนด ' + st.deadlineText + ' ใช่หรือไม่?', Browser.Buttons.OK_CANCEL) === 'ok';
  } catch (e) {                                          // รันนอกบริบทที่มีกล่องโต้ตอบ: ต้องเรียกด้วย {confirm:true}
    ok = opts.confirm === true;
    if (!ok) throw new Error('ไม่มีกล่องยืนยัน: เรียก sendRemindersToAll({confirm:true}) เพื่อยืนยันการส่ง');
  }
  if (!ok) { console.log('ยกเลิกการส่ง'); return { sent: 0, failed: 0, cancelled: true }; }

  var nowText = remNowText_(), sent = 0, failed = [];
  todo.forEach(function (rep) {
    try {
      remSendOne_(rep.email, rep, st, nowText, plan);
      sent++; log.emails.push(rep.email); props.setProperty(REM.SENT_PROP, JSON.stringify(log));   // บันทึกทีละคน กันส่งซ้ำถ้าสคริปต์ค้างกลางทาง
    } catch (e) { failed.push(rep.email); console.error('ส่งไม่สำเร็จ: ' + e.message); }
    Utilities.sleep(REM.PAUSE_MS);
  });
  eexamAudit_({ email: Session.getActiveUser().getEmail() || 'system' }, 'reminders_sent', 'Session', plan.session.sessionId, 'sent=' + sent + ';failed=' + failed.length);
  console.log('ส่งแล้ว ' + sent + ' ฉบับ · ไม่สำเร็จ ' + failed.length + (failed.length ? ': ' + failed.join(', ') : ''));
  return { sent: sent, failed: failed.length, failedEmails: failed };
}
