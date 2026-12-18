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
