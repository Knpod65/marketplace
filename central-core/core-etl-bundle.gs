/**
 * core-etl-bundle.gs — รวม Schema + Transform + Build + Reconcile + Etl + Publish เป็นไฟล์เดียว สำหรับวางใน Apps Script (Code.gs)
 * สร้างจากไฟล์แยกในโฟลเดอร์นี้ ห้ามแก้ที่ไฟล์นี้ ให้แก้ไฟล์ต้นทางแล้วสร้างใหม่ด้วย: node central-core/build-bundle.js
 */

// ═══════════ Schema.gs ═══════════
/**
 * Schema.gs — นิยามตาราง Core (ต้องตรงกับ docs/central-data-dictionary.md ทุกตัวอักษร)
 * file: 'public' = ไม่มีข้อมูลบุคคล · 'private' = มีข้อมูลบุคคล (สิทธิ์เข้าถึงแคบกว่า)
 * softDelete: ตารางที่มีคอลัมน์ deleted_at
 * ใช้ได้ทั้งใน Apps Script และ Node (ดูท้ายไฟล์)
 */
var CORE_TABLES = {
  terms: { file: 'public', softDelete: false, columns: [
    'id', 'academic_year', 'semester', 'starts_on', 'ends_on', 'status', 'source_term_id', 'created_at', 'updated_at'] },
  exam_rounds: { file: 'public', softDelete: false, columns: [
    'id', 'term_id', 'code', 'round_type', 'name', 'open_at', 'close_at', 'files_close_at',
    'phase', 'phase_mode', 'status', 'created_at', 'updated_at'] },
  courses: { file: 'public', softDelete: false, columns: [
    'id', 'course_code', 'title_th', 'title_en', 'credits', 'course_tag', 'created_at', 'updated_at'] },
  sections: { file: 'public', softDelete: true, columns: [
    'id', 'term_id', 'course_id', 'sec', 'lab', 'section_key', 'legacy_section_key', 'course_type', 'student_count',
    'is_manual', 'is_excluded', 'exclusion_reason', 'import_batch_id', 'created_at', 'updated_at', 'deleted_at'] },
  rooms: { file: 'public', softDelete: false, columns: [
    'id', 'room_code', 'name', 'building', 'floor', 'zone', 'owner_faculty', 'is_borrowed', 'capacity',
    'exam_capacity', 'opener_side', 'contact_name', 'contact_phone', 'notes', 'is_active', 'created_at', 'updated_at'] },
  exam_schedules: { file: 'public', softDelete: false, columns: [
    'id', 'exam_round_id', 'section_id', 'exam_date', 'start_time', 'end_time', 'exam_mode', 'is_central',
    'status', 'locked_by_person_id', 'locked_at', 'created_at', 'updated_at'] },
  import_batches: { file: 'public', softDelete: false, columns: [
    'id', 'source_system', 'target_table', 'started_at', 'finished_at', 'rows_read', 'rows_written',
    'rows_rejected', 'status', 'note', 'created_at', 'updated_at'] },
  config: { file: 'public', softDelete: false, columns: ['key', 'value', 'description', 'updated_by', 'created_at', 'updated_at'] },

  persons: { file: 'private', softDelete: true, columns: [
    'id', 'email', 'display_name', 'unit', 'mobile', 'person_type', 'is_active', 'source_system',
    'created_at', 'updated_at', 'deleted_at'] },
  students: { file: 'private', softDelete: true, columns: [
    'id', 'student_code', 'given_name', 'surname', 'major', 'created_at', 'updated_at', 'deleted_at'] },
  enrollments: { file: 'private', softDelete: true, columns: [
    'id', 'section_id', 'student_id', 'registration_type', 'import_batch_id', 'created_at', 'updated_at', 'deleted_at'] },
  section_instructors: { file: 'private', softDelete: false, columns: [
    'id', 'section_id', 'person_id', 'raw_name', 'role', 'teach_fraction', 'student_share', 'match_method',
    'created_at', 'updated_at'] },
  instructor_aliases: { file: 'private', softDelete: false, columns: [
    'id', 'alias_name', 'person_id', 'note', 'created_at', 'updated_at'] },
  exam_seat_assignments: { file: 'private', softDelete: false, columns: [
    'id', 'exam_round_id', 'section_id', 'student_id', 'room_id', 'exam_date', 'start_time', 'end_time',
    'exam_schedule_id', 'seat_no', 'created_at', 'updated_at'] },
  // มุมมองสำหรับหน้าค้นหา/รายงานผล: คอลัมน์เหมือน PUB_Search.exam_seat_public ทุกตัว (ซิงก์สร้างใหม่ทั้งชีตทุกครั้ง ไม่ใช่ตารางต้นทาง)
  v_exam_seat_public: { file: 'private', softDelete: false, derived: true, columns: [
    'student_id', 'student_name', 'course_code', 'sec', 'exam_date', 'exam_date_th', 'start_time', 'end_time',
    'room_code', 'room_name', 'exam_round_id', 'round_label'] },
  app_roles: { file: 'private', softDelete: false, columns: [
    'id', 'person_id', 'app', 'role', 'is_active', 'valid_from', 'valid_to', 'created_at', 'updated_at'] },
  audit_logs: { file: 'private', softDelete: false, columns: [
    'id', 'actor_person_id', 'action', 'entity_table', 'entity_id', 'old_value', 'new_value', 'reason', 'created_at'] }
};

/** คีย์ธรรมชาติ (UNIQUE) ของแต่ละตาราง ใช้ upsert */
var CORE_NATURAL_KEYS = {
  terms: ['academic_year', 'semester'],
  exam_rounds: ['code'],
  courses: ['course_code'],
  sections: ['section_key'],
  exam_schedules: ['exam_round_id', 'section_id'],
  rooms: ['room_code'],
  exam_seat_assignments: ['exam_round_id', 'section_id', 'student_id'],
  persons: ['email'],
  students: ['student_code'],
  enrollments: ['section_id', 'student_id'],
  section_instructors: ['section_id', 'person_id', 'raw_name', 'role']
};

var CORE_ENUMS = {
  round_type: ['MID', 'FINAL', 'OTHER'],
  phase: ['collect', 'files', 'closed'],
  phase_mode: ['auto', 'manual'],
  person_type: ['faculty', 'support'],
  instructor_role: ['lecturer', 'co'],
  match_method: ['email', 'name', 'alias', 'manual', 'none'],
  exam_mode: ['onsite', 'online'],
  schedule_status: ['draft', 'proposed', 'confirmed', 'locked', 'cancelled'],
  batch_status: ['running', 'ok', 'failed', 'partial']
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { CORE_TABLES: CORE_TABLES, CORE_NATURAL_KEYS: CORE_NATURAL_KEYS, CORE_ENUMS: CORE_ENUMS };
}

// ═══════════ Transform.gs ═══════════
/**
 * Transform.gs — ฟังก์ชันล้วน (ไม่แตะ Sheets) ของ ETL Phase 1
 * ใช้ได้ทั้งใน Apps Script และ Node (ทดสอบด้วย node test.js)
 * ห้ามมีข้อมูลบุคคลจริงในไฟล์นี้หรือในเทสต์
 */

var ULID_ALPHABET_ = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** ULID 26 ตัว: เวลา 10 ตัว + สุ่ม 16 ตัว  rand() ต้องคืนค่า [0,1) */
function newUlid(nowMs, rand) {
  var r = rand || Math.random;
  var t = Math.floor(nowMs === undefined ? Date.now() : nowMs), time = '';
  for (var i = 0; i < 10; i++) { time = ULID_ALPHABET_.charAt(t % 32) + time; t = Math.floor(t / 32); }
  var tail = '';
  for (var j = 0; j < 16; j++) tail += ULID_ALPHABET_.charAt(Math.floor(r() * 32));
  return time + tail;
}

function normalizeSectionPart(value) {
  var text = String(value === null || value === undefined ? '' : value).trim();
  if (!text || /^0+$/.test(text)) return '000';
  if (/^\d+$/.test(text)) {
    var n = String(parseInt(text, 10));
    return n.length >= 3 ? n : ('000' + n).slice(-3);
  }
  var safe = text.replace(/[^A-Za-z0-9._-]+/g, '').slice(0, 16);
  return safe || '000';
}

function normalizeEmail(value) { return String(value === null || value === undefined ? '' : value).trim().toLowerCase(); }
function normalizeText(value) { return String(value === null || value === undefined ? '' : value).trim(); }

/** "2/2569" -> {semester:2, academicYear:2569}; รูปอื่น -> null */
function parseTermId(value) {
  var m = String(value || '').trim().match(/^([1-3])\/(\d{4})$/);
  return m ? { semester: Number(m[1]), academicYear: Number(m[2]) } : null;
}

/**
 * Google Sheets แปลงข้อความ '1/2569' เป็นวันที่ (ม.ค. 2569) เมื่อมีคนพิมพ์เอง — e-EXAM มี normalizeTermId_ แก้ไว้
 * ตอนอ่านเรามักได้ 'yyyy-MM-dd' ที่เลื่อนเป็นวันสุดท้ายของเดือนก่อน (เช่น 2568-12-31) จึงปัดวันที่ >= 16 ไปเดือนถัดไป
 * คืน 'M/yyyy' ถ้าเป็นภาคที่ถูกต้อง ไม่เช่นนั้นคืนข้อความเดิม
 */
function coerceTermText(value) {
  var text = String(value === null || value === undefined ? '' : value).trim();
  if (parseTermId(text)) return text;
  var m = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return text;
  var y = Number(m[1]), mo = Number(m[2]);
  if (Number(m[3]) >= 16) { mo += 1; if (mo > 12) { mo = 1; y += 1; } }
  var t = mo + '/' + y;
  return parseTermId(t) ? t : text;
}

/** "2/2569-MID" -> {termId:'2/2569', roundType:'MID', code:'2569-2-MID'} */
function parseRoundId(value) {
  var m = String(value || '').trim().match(/^([1-3]\/\d{4})-(MID|FINAL)$/i);
  if (!m) return null;
  var term = parseTermId(m[1]);
  var type = m[2].toUpperCase();
  return { termId: m[1], roundType: type, code: term.academicYear + '-' + term.semester + '-' + type };
}

/** คีย์ตอนมาตรฐานของ Core */
function coreSectionKey(term, courseCode, sec, lab) {
  return term.academicYear + '-' + term.semester + ':' + normalizeText(courseCode) + ':' +
    normalizeSectionPart(sec) + ':' + normalizeSectionPart(lab);
}

/** คีย์เดิมของ e-EXAM: termId|course|sec|lab */
function legacySectionKey(termId, courseCode, sec, lab) {
  return [normalizeText(termId), normalizeText(courseCode), normalizeSectionPart(sec), normalizeSectionPart(lab)].join('|');
}

/** คีย์เดิมของ e-EXAM ขึ้นต้นด้วยภาค ('2/2569|...') หรือรหัสรอบ ('2/2569-MID|...') -> ได้ termId เสมอ */
function parseLegacySectionKey(key) {
  var p = String(key || '').split('|');
  if (p.length !== 4) return null;
  var round = parseRoundId(p[0]), termId = round ? round.termId : (parseTermId(p[0]) ? p[0].trim() : '');
  if (!termId) return null;
  return { termId: termId, roundId: round ? p[0].trim() : '', courseCode: p[1], sec: p[2], lab: p[3] };
}

/** ทำคีย์เดิมให้เป็นรูปมาตรฐานเดียว (ภาค|วิชา|sec|lab) เพื่อเทียบกันได้ไม่ว่าต้นทางใช้รูปไหน */
function canonicalLegacyKey(key) {
  var k = parseLegacySectionKey(key);
  return k ? legacySectionKey(k.termId, k.courseCode, k.sec, k.lab) : '';
}

/** กันสูตรแฝงก่อนเขียนชีต (= + - @ tab CR) เลขลบ/เบอร์ +66 ไม่ถูกแตะ */
function neutralizeFormula(value) {
  if (typeof value !== 'string' || !value) return value;
  if (!/^[=+\-@\t\r]/.test(value)) return value;
  if (/^[+-]?\d+(\.\d+)?$/.test(value)) return value;
  return "'" + value;
}

// ไม่สนตัวพิมพ์: ต้นทางใช้ Start_Time / Open_At / Exam_Date  ส่วน Core ใช้ snake_case ตัวเล็ก
function isTimestampColumn(h) { return /_at$/i.test(h); }
function isDateColumn(h) { return /_(date|on)$/i.test(h) || h === 'valid_from' || h === 'valid_to'; }
function isTimeColumn(h) { return /_time$/i.test(h); }
var BOOLEAN_COLUMNS_ = { is_manual: 1, is_excluded: 1, is_central: 1, is_borrowed: 1, is_active: 1 };

/** 'dd/MM/yyyy HH:mm' (เวลาไทย) -> ISO UTC; 'dd/MM/yyyy' -> 'yyyy-MM-dd'; อื่นๆ -> null */
function parseDisplayDate(text, withTime) {
  var m = String(text).trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ T](\d{1,2}):(\d{2})(?::\d{2})?)?$/);
  if (!m) return null;
  var z = function (n) { return ('0' + n).slice(-2); };
  var ymd = m[3] + '-' + z(m[2]) + '-' + z(m[1]);
  if (!withTime) return ymd;
  var d = new Date(ymd + 'T' + z(m[4] || 0) + ':' + z(m[5] || 0) + ':00+07:00');
  return isNaN(d.getTime()) ? null : d.toISOString();
}

/** ค่าจากเซลล์ -> ข้อความมาตรฐาน (fmt(date, pattern) ฉีดมาจาก Utilities.formatDate) */
function cellToText(header, value, fmt) {
  if (value === null || value === undefined) return '';
  var isDate = Object.prototype.toString.call(value) === '[object Date]';
  if (isDate) {
    if (isNaN(value.getTime())) return '';
    if (isTimestampColumn(header)) return value.toISOString();
    if (isTimeColumn(header)) return fmt(value, 'HH:mm');
    return fmt(value, 'yyyy-MM-dd');
  }
  if (typeof value === 'boolean') return value ? '1' : '0';
  if (BOOLEAN_COLUMNS_[header]) {
    var b = String(value).trim().toLowerCase();
    return (b === 'true' || b === '1') ? '1' : (b === 'false' || b === '0' || b === '' ? '0' : String(value));
  }
  var text = String(value).trim();
  if (isTimestampColumn(header)) {
    var iso = parseDisplayDate(text, true);
    if (iso) return iso;
  } else if (isDateColumn(header)) {
    var day = parseDisplayDate(text, false);
    if (day) return day;
  }
  if (isTimeColumn(header)) {
    var t = text.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
    if (t) return ('0' + t[1]).slice(-2) + ':' + t[2];
  }
  return text;
}

/**
 * ข้อความมาตรฐาน -> ค่าที่จะเขียนลงเซลล์ Core
 * Core เก็บวัน/เวลา/timestamp เป็นข้อความ ISO ทั้งหมด (คอลัมน์ต้องตั้งรูปแบบ '@'):
 *   *_at = ISO UTC · *_date/*_on = yyyy-MM-dd · *_time = HH:mm
 * เหตุผล: การเขียนค่า Date ลงชีตแล้วอ่านกลับคลาดตามโซนเวลาของไฟล์ (ไฟล์ Core = UTC, สคริปต์ = Asia/Bangkok
 * ทำให้ _at เลื่อน -7 ชม. และ exam_date เลื่อน -1 วัน) ข้อความไม่ขึ้นกับโซนเวลาและโหลดเข้า MySQL ได้ตรงๆ
 */
function textToCell(header, text) {
  if (text === '' || text === null || text === undefined) return '';
  return neutralizeFormula(String(text));
}

/** ตรวจหัวคอลัมน์ตามชื่อ (ไม่ใช้ตำแหน่ง) คืนรายการคอลัมน์ที่ขาด */
function missingHeaders(actualHeaders, requiredHeaders) {
  var have = {};
  actualHeaders.forEach(function (h) { have[String(h).trim()] = true; });
  return requiredHeaders.filter(function (h) { return !have[h]; });
}

function rowKey(row, keyColumns) {
  return keyColumns.map(function (c) { return String(row[c] === undefined || row[c] === null ? '' : row[c]); }).join('␟');
}

/**
 * วางแผน upsert (idempotent)
 *  existing: แถวเดิมใน Core (object, ข้อความมาตรฐาน)  incoming: แถวใหม่จากต้นทาง (ยังไม่มี id)
 *  opts: { keyColumns, compareColumns, now (ISO), newId(), softDelete (bool),
 *          onMissing(row) -> row|null  (null = คงไว้เฉยๆ), guard {minRatio, minRows} }
 * คืน { rows, stats:{inserted,updated,unchanged,removed,restored} }
 */
function planUpsert(existing, incoming, opts) {
  var keyCols = opts.keyColumns, cmp = opts.compareColumns, now = opts.now;
  var guard = opts.guard || { minRatio: 0.5, minRows: 20 };
  var activeExisting = existing.filter(function (r) { return !r.deleted_at; }).length;
  if (activeExisting >= guard.minRows && incoming.length < activeExisting * guard.minRatio) {
    throw new Error('ยกเลิก: ข้อมูลต้นทางเหลือ ' + incoming.length + ' แถว จากเดิม ' + activeExisting +
      ' (น้อยกว่า ' + Math.round(guard.minRatio * 100) + '%) กันไม่ให้ล้างข้อมูลดี');
  }
  var byKey = {};
  existing.forEach(function (r) { byKey[rowKey(r, keyCols)] = r; });
  var seen = {}, out = [], st = { inserted: 0, updated: 0, unchanged: 0, removed: 0, restored: 0 };

  incoming.forEach(function (row) {
    var k = rowKey(row, keyCols);
    if (seen[k]) return; // ซ้ำในต้นทาง: ใช้แถวแรก
    seen[k] = true;
    var old = byKey[k];
    if (!old) {
      var fresh = {};
      Object.keys(row).forEach(function (c) { fresh[c] = row[c]; });
      fresh.id = opts.newId();
      fresh.created_at = now; fresh.updated_at = now;
      if (opts.softDelete) fresh.deleted_at = '';
      out.push(fresh); st.inserted++;
      return;
    }
    var diffs = cmp.filter(function (c) { return String(old[c] === undefined ? '' : old[c]) !== String(row[c] === undefined ? '' : row[c]); });
    var changed = diffs.length > 0;
    if (changed) {
      // วินิจฉัย: คอลัมน์ไหนต่างบ่อย + ตัวอย่างค่า (เฉพาะคอลัมน์ที่ opts.sample อนุญาต เช่น วัน/เวลา ห้ามเอาชื่อคน)
      st.changed = st.changed || {}; st.samples = st.samples || {};
      diffs.forEach(function (c) {
        st.changed[c] = (st.changed[c] || 0) + 1;
        if (opts.sample && opts.sample(c) && !st.samples[c]) st.samples[c] = [String(old[c]).slice(0, 40), String(row[c]).slice(0, 40)];
      });
    }
    var revived = opts.softDelete && old.deleted_at;
    var next = {};
    Object.keys(old).forEach(function (c) { next[c] = old[c]; });
    if (changed || revived) {
      cmp.forEach(function (c) { next[c] = row[c] === undefined ? '' : row[c]; });
      next.updated_at = now;
      if (revived) { next.deleted_at = ''; st.restored++; } else st.updated++;
    } else st.unchanged++;
    out.push(next);
  });

  existing.forEach(function (r) {
    if (seen[rowKey(r, keyCols)]) return;
    if (opts.dropMissing) return; // ตารางที่ต้องเป็นภาพล่าสุดของต้นทางเท่านั้น (เช่น ผู้สอนต่อตอน)
    if (opts.onMissing) {
      var m = opts.onMissing(r, now);
      if (m && m !== r) { if (!r.deleted_at && m.deleted_at) st.removed++; out.push(m); return; }
    }
    out.push(r);
  });
  return { rows: out, stats: st };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    newUlid: newUlid, normalizeSectionPart: normalizeSectionPart, normalizeEmail: normalizeEmail,
    normalizeText: normalizeText, parseTermId: parseTermId, coerceTermText: coerceTermText, parseRoundId: parseRoundId,
    coreSectionKey: coreSectionKey, legacySectionKey: legacySectionKey, parseLegacySectionKey: parseLegacySectionKey, canonicalLegacyKey: canonicalLegacyKey, parseDisplayDate: parseDisplayDate,
    neutralizeFormula: neutralizeFormula, cellToText: cellToText, textToCell: textToCell,
    missingHeaders: missingHeaders, rowKey: rowKey, planUpsert: planUpsert
  };
}

// ═══════════ Build.gs ═══════════
/**
 * Build.gs — แปลงแถวจาก e-EXAM Data (ต้นทาง อ่านอย่างเดียว) เป็นแถว Core  (ฟังก์ชันล้วน ทดสอบได้)
 * src = { Exam_Sessions, Courses_Import, Registrations_Import, Contacts, Students_Import,
 *         Schedules, Manual_Sections, Section_Exclusions }  แต่ละตัวเป็น array ของ object (คีย์ = หัวคอลัมน์เดิม)
 * ค่าทุกตัวเป็นข้อความมาตรฐานแล้ว (ผ่าน cellToText)
 */
var SOURCE_REQUIRED_HEADERS = {
  Exam_Sessions: ['Session_ID', 'Term_ID', 'Session_Type', 'Name', 'Open_At', 'Close_At', 'Status', 'Phase', 'Files_Close_At'],
  Courses_Import: ['Session_ID', 'Course_Code', 'Sec', 'Lab', 'Course_Type', 'Credits', 'Students', 'Course_Title', 'Course_Tag'],
  Registrations_Import: ['Session_ID', 'Course_Code', 'Sec', 'Lab', 'Instructor_Name_Raw', 'Students_Count',
    'Co_Teach_Fraction', 'Source_Role', 'Resolved_Email', 'Match_Method'],
  Contacts: ['Email', 'Name', 'Unit', 'Mobile', 'Type'],
  Students_Import: ['Session_ID', 'Student_ID', 'Name', 'SName', 'Course_Code', 'Sec', 'Lab', 'Type_Regist', 'Major'],
  Schedules: ['Id', 'Session_ID', 'Section_Key', 'Exam_Date', 'Start_Time', 'End_Time', 'Status', 'Locked_At'],
  Manual_Sections: ['Section_Key', 'Session_ID', 'Term_ID', 'Course_Code', 'Sec', 'Lab', 'Course_Title', 'Students', 'Active'],
  Section_Exclusions: ['Section_Key', 'Reason', 'Active']
};

function truthy_(v) { var s = String(v === undefined || v === null ? '' : v).trim().toLowerCase(); return s === '1' || s === 'true'; }

function buildTerms(src) {
  var seen = {}, out = [];
  function add(termId, status) {
    var t = parseTermId(termId);
    if (!t) return;
    var k = t.academicYear + '-' + t.semester;
    if (seen[k]) return;
    seen[k] = true;
    out.push({ academic_year: String(t.academicYear), semester: String(t.semester), starts_on: '', ends_on: '',
      status: status || 'active', source_term_id: termId });
  }
  src.Courses_Import.forEach(function (r) { add(coerceTermText(r.Session_ID)); });
  src.Manual_Sections.forEach(function (r) { add(coerceTermText(r.Term_ID) || (parseRoundId(r.Session_ID) || {}).termId); });
  src.Exam_Sessions.forEach(function (r) { add(coerceTermText(r.Term_ID) || (parseRoundId(r.Session_ID) || {}).termId); });
  return out;
}

function buildCourses(src) {
  var seen = {}, out = [];
  src.Courses_Import.concat(src.Manual_Sections).forEach(function (r) {
    var code = normalizeText(r.Course_Code);
    if (!code || seen[code]) return;
    seen[code] = true;
    out.push({ course_code: code, title_th: normalizeText(r.Course_Title), title_en: '',
      credits: normalizeText(r.Credits), course_tag: normalizeText(r.Course_Tag) });
  });
  return out;
}

/** ctx.termId(termText)->id  ctx.courseId(code)->id  คืน {rows, rejected:[reason]} */
function buildSections(src, ctx) {
  var excl = {};
  src.Section_Exclusions.forEach(function (r) {
    if (truthy_(r.Active)) excl[canonicalLegacyKey(r.Section_Key)] = normalizeText(r.Reason);
  });
  var out = [], rejected = [];
  function add(r, isManual) {
    // Courses_Import.Session_ID = ภาค ('2/2569') ส่วน Manual_Sections.Session_ID = รหัสรอบ ('2/2569-MID') ให้ใช้ Term_ID ก่อน
    var termText = coerceTermText(r.Term_ID) || normalizeText(r.Session_ID);
    var rd = parseRoundId(termText); if (rd) termText = rd.termId;
    var term = parseTermId(termText);
    var code = normalizeText(r.Course_Code);
    if (!term || !code) { rejected.push('section: Session_ID/Term_ID/Course_Code ไม่ถูกต้อง (' + (isManual ? 'Manual_Sections' : 'Courses_Import') + ' term="' + termText + '" course="' + code + '")'); return; }
    var termId = ctx.termId(termText), courseId = ctx.courseId(code);
    if (!termId || !courseId) { rejected.push('section: ไม่พบ term/course ของ ' + code); return; }
    var legacy = legacySectionKey(termText, code, r.Sec, r.Lab);
    var isEx = Object.prototype.hasOwnProperty.call(excl, legacy);
    out.push({
      term_id: termId, course_id: courseId, sec: normalizeSectionPart(r.Sec), lab: normalizeSectionPart(r.Lab),
      section_key: coreSectionKey(term, code, r.Sec, r.Lab), legacy_section_key: legacy,
      course_type: normalizeText(r.Course_Type), student_count: String(parseInt(r.Students, 10) || 0),
      is_manual: isManual ? '1' : '0', is_excluded: isEx ? '1' : '0', exclusion_reason: isEx ? excl[legacy] : ''
    });
  }
  src.Courses_Import.forEach(function (r) { add(r, false); });
  src.Manual_Sections.forEach(function (r) { if (truthy_(r.Active)) add(r, true); });
  return { rows: out, rejected: rejected };
}

function buildPersons(src) {
  var seen = {}, out = [];
  src.Contacts.forEach(function (r) {
    var email = normalizeEmail(r.Email);
    if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || seen[email]) return;
    seen[email] = true;
    var type = normalizeText(r.Type).toLowerCase();
    out.push({ email: email, display_name: normalizeText(r.Name), unit: normalizeText(r.Unit), mobile: normalizeText(r.Mobile),
      person_type: type === 'support' ? 'support' : 'faculty', is_active: '1', source_system: 'E' });
  });
  return out;
}

/** ลำดับภาค: ปี*10+ภาค (ใหม่กว่า = ใหญ่กว่า) */
function termRank(termText) { var t = parseTermId(termText); return t ? t.academicYear * 10 + t.semester : 0; }

/**
 * นักศึกษา: ข้อมูลล่าสุดของแต่ละคน = จากภาคใหม่สุดที่มี โดยค่าที่ว่างไม่ทับค่าเดิมที่มี (เช่น ภาคใหม่ไม่มีสาขา ก็ยังเก็บสาขาจากภาคก่อน)
 * given_name = NAME (ชื่อตามทะเบียน อาจรวมคำนำหน้า) · surname = SNAME (นามสกุล)
 */
function buildStudents(src) {
  var byCode = {}, order = [];
  src.Students_Import.forEach(function (r) {
    var code = normalizeText(r.Student_ID); if (!code) return;
    var rank = termRank(coerceTermText(r.Session_ID)), v = { given_name: normalizeText(r.Name), surname: normalizeText(r.SName), major: normalizeText(r.Major) };
    var cur = byCode[code];
    if (!cur) { byCode[code] = { rank: rank, v: v }; order.push(code); return; }
    var newer = rank > cur.rank;
    Object.keys(v).forEach(function (f) { if (v[f] && (newer || !cur.v[f])) cur.v[f] = v[f]; });
    if (newer) cur.rank = rank;
  });
  return order.map(function (code) { var v = byCode[code].v; return { student_code: code, given_name: v.given_name, surname: v.surname, major: v.major }; });
}

/** ctx.sectionId(coreKey)->id  ctx.studentId(code)->id */
function buildEnrollments(src, ctx) {
  var out = [], rejected = [], seen = {};
  src.Students_Import.forEach(function (r) {
    var term = parseTermId(r.Session_ID);
    if (!term) { rejected.push('enrollment: Session_ID ไม่ถูกต้อง'); return; }
    var sid = ctx.sectionId(coreSectionKey(term, r.Course_Code, r.Sec, r.Lab)), stid = ctx.studentId(normalizeText(r.Student_ID));
    if (!sid || !stid) { rejected.push('enrollment: ไม่พบตอนหรือนักศึกษา'); return; }
    var k = sid + '|' + stid;
    if (seen[k]) return;
    seen[k] = true;
    out.push({ section_id: sid, student_id: stid, registration_type: normalizeText(r.Type_Regist) });
  });
  return { rows: out, rejected: rejected };
}

/** ctx.sectionId(coreKey)->id  ctx.personId(email)->id */
function buildSectionInstructors(src, ctx) {
  var out = [], rejected = [];
  src.Registrations_Import.forEach(function (r) {
    var term = parseTermId(r.Session_ID);
    var sid = term && ctx.sectionId(coreSectionKey(term, r.Course_Code, r.Sec, r.Lab));
    if (!sid) { rejected.push('instructor: ไม่พบตอน'); return; }
    var email = normalizeEmail(r.Resolved_Email), pid = email ? (ctx.personId(email) || '') : '';
    var mm = normalizeText(r.Match_Method).toLowerCase();
    if (CORE_ENUMS.match_method.indexOf(mm) < 0) mm = pid ? 'email' : 'none';
    var frac = parseFloat(r.Co_Teach_Fraction);
    out.push({
      section_id: sid, person_id: pid, raw_name: normalizeText(r.Instructor_Name_Raw),
      role: /co/i.test(String(r.Source_Role)) ? 'co' : 'lecturer',
      teach_fraction: String(isFinite(frac) ? frac : 1), student_share: String(parseInt(r.Students_Count, 10) || 0),
      match_method: pid ? mm : 'none'
    });
  });
  return { rows: out, rejected: rejected };
}

/** ช่วงที่ควรเป็น ณ เวลา now (ISO): ก่อนปิดเลือกวัน=collect · ก่อนปิดไฟล์=files · หลังจากนั้น=closed */
function derivePhase_(nowIso, closeAt, filesCloseAt) {
  var now = new Date(nowIso).getTime(), c = closeAt ? new Date(closeAt).getTime() : NaN, f = filesCloseAt ? new Date(filesCloseAt).getTime() : NaN;
  if (!isNaN(c) && now <= c) return 'collect';
  if (!isNaN(f) && now <= f) return 'files';
  return isNaN(c) && isNaN(f) ? 'collect' : 'closed';
}

function buildExamRounds(src, ctx) {
  var out = [];
  src.Exam_Sessions.forEach(function (r) {
    var p = parseRoundId(r.Session_ID);
    var termId = p && ctx.termId(p.termId);
    if (!p || !termId) return;
    // e-EXAM: Phase='auto' = ระบบสลับช่วงตามวันที่ · 'collect'/'files' = แอดมินตั้งมือ · ว่าง = รอบเก่าช่วงเดียว
    var raw = normalizeText(r.Phase).toLowerCase(), mode = raw === 'auto' ? 'auto' : 'manual', phase = raw;
    if (mode === 'auto') phase = derivePhase_(ctx.now, r.Close_At, r.Files_Close_At);
    else if (CORE_ENUMS.phase.indexOf(phase) < 0) phase = 'collect';
    out.push({
      term_id: termId, code: p.code, round_type: p.roundType, name: normalizeText(r.Name),
      open_at: normalizeText(r.Open_At), close_at: normalizeText(r.Close_At), files_close_at: normalizeText(r.Files_Close_At),
      phase: phase, phase_mode: mode, status: normalizeText(r.Status).toLowerCase() || 'open'
    });
  });
  return out;
}

/** สถานะตารางสอบของต้นทาง: confirmed_by_registrar -> confirmed · proposed -> proposed */
function mapScheduleStatus_(raw, lockedAt) {
  var st = normalizeText(raw).toLowerCase();
  if (st === 'confirmed_by_registrar') return 'confirmed';
  if (CORE_ENUMS.schedule_status.indexOf(st) >= 0) return st;
  return lockedAt ? 'locked' : 'draft';
}

/** ctx.roundId(code)->id  ctx.sectionIdByLegacy(legacyKey)->id */
function buildExamSchedules(src, ctx) {
  var out = [], rejected = [];
  src.Schedules.forEach(function (r) {
    var round = parseRoundId(r.Session_ID), leg = parseLegacySectionKey(r.Section_Key);
    var rid = round && ctx.roundId(round.code);
    var sid = leg && ctx.sectionIdByLegacy(legacySectionKey(leg.termId, leg.courseCode, leg.sec, leg.lab));
    if (!rid || !sid) { rejected.push('schedule: ไม่พบรอบหรือตอน'); return; }
    out.push({
      exam_round_id: rid, section_id: sid, exam_date: normalizeText(r.Exam_Date),
      start_time: cellToText('start_time', r.Start_Time, null), end_time: cellToText('end_time', r.End_Time, null), exam_mode: 'onsite', is_central: '0',
      status: mapScheduleStatus_(r.Status, normalizeText(r.Locked_At)),
      locked_by_person_id: '', locked_at: normalizeText(r.Locked_At)
    });
  });
  return { rows: out, rejected: rejected };
}

/** ต้นทางที่ 2: PUB_Search.exam_seat_public (ที่นั่งที่นักศึกษาเห็นจริง) อ่านเป็นข้อความที่แสดง */
var PUB_REQUIRED_HEADERS = ['student_id', 'course_code', 'sec', 'exam_date', 'start_time', 'end_time', 'room_code', 'room_name', 'exam_round_id'];

/** รับ yyyy-MM-dd หรือ dd/MM/yyyy -> yyyy-MM-dd ไม่เช่นนั้นคืนค่าว่าง */
function normalizeDateText(text) {
  var t = String(text === undefined || text === null ? '' : text).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t;
  return parseDisplayDate(t, false) || '';
}

/**
 * ห้อง: แยกจาก PUB (รหัส+ชื่อ) — ข้อมูลรายละเอียด (ความจุ ตึก ฯลฯ) จะมาจาก changePeriod.Rooms ทีหลัง
 * ห้องของคณะอื่นมีวงเล็บท้ายรหัส เช่น 'ECB.2201(คณะเศรษฐศาสตร์)' -> is_borrowed=1, owner_faculty='เศรษฐศาสตร์'
 */
function buildRooms(pubRows) {
  var seen = {}, out = [];
  pubRows.forEach(function (r) {
    var code = normalizeText(r.room_code); if (!code || seen[code]) return;
    seen[code] = true;
    var m = code.match(/\(คณะ([^)]*)\)\s*$/);
    out.push({ room_code: code, name: normalizeText(r.room_name) || code, building: '', floor: '', zone: '',
      owner_faculty: m ? m[1].trim() : '', is_borrowed: m ? '1' : '0', capacity: '', exam_capacity: '', opener_side: '',
      contact_name: '', contact_phone: '', notes: '', is_active: '1' });
  });
  return out;
}

/**
 * ที่นั่ง: เก็บ "วัน-เวลา-ห้องที่ประกาศแก่นักศึกษาจริง" ไว้กับที่นั่งเอง (exam_date/start_time/end_time) เพราะอาจต่างจาก
 * ตารางสอบทางการของ e-EXAM (ยังเป็น proposed หรือสอบสั้นกว่าช่อง) — ผูกกับตอนด้วย (ภาค, รหัสวิชา, ตอน)
 * PUB ไม่มี lab: ถ้าตรงหลายตอน (หลาย lab) เลือกตอนที่มีตารางสอบในรอบนั้น แล้วใช้วัน-เวลาตัดสิน ถ้ายังกำกวมจะปฏิเสธ (ไม่เดา)
 * exam_schedule_id ว่างได้ (ตอนที่ยังไม่มีตารางทางการ)
 * ctx.roundId(code)  ctx.studentId(code)  ctx.roomId(code)
 * ctx.findSections(termText, course, sec) -> [{id, hasSchedule(roundCode)->{id,date,start}|null}]
 * คืน rejected เป็นข้อความรวมนับ ไม่ระบุรหัสนักศึกษา
 */
function buildSeats(pubRows, ctx) {
  var out = [], seen = {}, rej = {}, rejN = 0;
  function reject(msg) { rej[msg] = (rej[msg] || 0) + 1; rejN++; }
  pubRows.forEach(function (r) {
    var rd = parseRoundId(r.exam_round_id), code = normalizeText(r.course_code), sec = normalizeSectionPart(r.sec);
    if (!rd) { reject('seat: exam_round_id ไม่ถูกต้อง "' + normalizeText(r.exam_round_id) + '"'); return; }
    var rid = ctx.roundId(rd.code);
    if (!rid) { reject('seat: ไม่พบรอบสอบ ' + rd.code + ' ใน Core'); return; }
    var stid = ctx.studentId(normalizeText(r.student_id));
    if (!stid) { reject('seat: ไม่พบนักศึกษาใน Core (รอบ ' + rd.code + ')'); return; }
    var room = ctx.roomId(normalizeText(r.room_code));
    if (!room) { reject('seat: ไม่พบห้อง "' + normalizeText(r.room_code) + '"'); return; }
    var date = normalizeDateText(r.exam_date), start = cellToText('start_time', r.start_time, null), end = cellToText('end_time', r.end_time, null);
    var cands = ctx.findSections(rd.termId, code, sec);
    var label = rd.code + ' ' + code + ' ตอน ' + sec;
    if (!cands.length) { reject('seat: ไม่พบตอนใน Core ' + label); return; }
    if (cands.length > 1) {
      var withSch = cands.filter(function (c) { return c.schedule(rd.code); });
      if (withSch.length >= 1) cands = withSch;
      if (cands.length > 1) {
        var byTime = cands.filter(function (c) { var x = c.schedule(rd.code); return x && x.date === date && x.start === start; });
        if (byTime.length) cands = byTime;
      }
      if (cands.length > 1) { reject('seat: ตอนกำกวม (หลาย lab) ' + label); return; }
    }
    var sch = cands[0].schedule(rd.code);
    var k = rid + '|' + cands[0].id + '|' + stid;
    if (seen[k]) { reject('seat: ซ้ำ (นักศึกษาคนเดียวกัน ตอนเดียวกัน รอบเดียวกัน)'); return; }
    seen[k] = true;
    out.push({ exam_round_id: rid, section_id: cands[0].id, student_id: stid, room_id: room, exam_date: date, start_time: start, end_time: end,
      exam_schedule_id: sch ? sch.id : '', seat_no: '' });
  });
  return { rows: out, rejectedRows: rejN, rejected: Object.keys(rej).map(function (m) { return m + ' × ' + rej[m] + ' แถว'; }) };
}

var TH_WEEKDAYS_ = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
var TH_MONTHS_ = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];

/** '2026-10-19' -> 'วันจันทร์ที่ 19 ตุลาคม 2569' (รูปแบบเดียวกับ PUB) */
function thaiLongDate(iso) {
  var m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/); if (!m) return '';
  var y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  var wd = new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
  return 'วัน' + TH_WEEKDAYS_[wd] + 'ที่ ' + d + ' ' + TH_MONTHS_[mo - 1] + ' ' + (y + 543);
}

/** รหัสรอบแบบเดิม: '2569-1-FINAL' -> '1/2569-FINAL' */
function legacyRoundId(code) {
  var m = String(code || '').match(/^(\d{4})-([1-3])-(MID|FINAL|OTHER)$/);
  return m ? m[2] + '/' + m[1] + '-' + m[3] : '';
}

/** ป้ายรอบ: 'ปลายภาค 1/2569' / 'กลางภาค 2/2569' */
function roundLabel(code) {
  var m = String(code || '').match(/^(\d{4})-([1-3])-(MID|FINAL|OTHER)$/); if (!m) return '';
  return (m[3] === 'FINAL' ? 'ปลายภาค' : m[3] === 'MID' ? 'กลางภาค' : 'อื่นๆ') + ' ' + m[2] + '/' + m[1];
}

/**
 * มุมมอง v_exam_seat_public: หนึ่งแถวต่อที่นั่ง คอลัมน์ตรงกับ PUB_Search.exam_seat_public (12 คอลัมน์)
 * เรียง วัน · เวลา · วิชา · ตอน · ห้อง · รหัส (แบบเดียวกับตัวออกข้อมูลเดิมของ changePeriod)
 * core = { exam_seat_assignments, students, sections, courses, rounds, rooms }  (แถวที่ซิงก์แล้ว มี id)
 */
function buildSeatView(core) {
  var stu = {}, sec = {}, course = {}, round = {}, room = {};
  core.students.forEach(function (x) { if (!x.deleted_at) stu[x.id] = x; });
  core.sections.forEach(function (x) { if (!x.deleted_at) sec[x.id] = x; });
  core.courses.forEach(function (x) { course[x.id] = x; });
  core.rounds.forEach(function (x) { round[x.id] = x; });
  core.rooms.forEach(function (x) { room[x.id] = x; });
  var rows = [];
  core.exam_seat_assignments.forEach(function (x) {
    var st = stu[x.student_id], sc = sec[x.section_id], rd = round[x.exam_round_id], rm = room[x.room_id];
    if (!st || !sc || !rd || !rm) return;
    rows.push({ student_id: st.student_code, student_name: st.given_name + (st.surname ? ' ' + st.surname : ''), course_code: (course[sc.course_id] || {}).course_code || '', sec: sc.sec,
      exam_date: x.exam_date, exam_date_th: thaiLongDate(x.exam_date), start_time: x.start_time, end_time: x.end_time,
      room_code: rm.room_code, room_name: rm.name, exam_round_id: legacyRoundId(rd.code), round_label: roundLabel(rd.code) });
  });
  rows.sort(function (a, b) {
    var ka = [a.exam_date, a.start_time, a.course_code, a.sec, a.room_code, a.student_id], kb = [b.exam_date, b.start_time, b.course_code, b.sec, b.room_code, b.student_id];
    for (var i = 0; i < ka.length; i++) { if (ka[i] < kb[i]) return -1; if (ka[i] > kb[i]) return 1; }
    return 0;
  });
  return rows;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { thaiLongDate: thaiLongDate, buildSeatView: buildSeatView, PUB_REQUIRED_HEADERS: PUB_REQUIRED_HEADERS, buildRooms: buildRooms, buildSeats: buildSeats, normalizeDateText: normalizeDateText, SOURCE_REQUIRED_HEADERS: SOURCE_REQUIRED_HEADERS, buildTerms: buildTerms, buildCourses: buildCourses,
    buildSections: buildSections, buildPersons: buildPersons, buildStudents: buildStudents, buildEnrollments: buildEnrollments,
    buildSectionInstructors: buildSectionInstructors, buildExamRounds: buildExamRounds, buildExamSchedules: buildExamSchedules };
}

// ═══════════ Reconcile.gs ═══════════
/**
 * Reconcile.gs — Phase 2: ตัวตรวจเทียบ Core กับระบบเดิม (อ่านอย่างเดียว ไม่เขียนอะไร)
 *
 * หลักการ: ตรวจ "จากต้นทางโดยตรง" ด้วยตรรกะแยกจาก ETL (ไม่เรียก build*) และอ่านต้นทางเป็นข้อความที่แสดงในชีต
 * (getDisplayValues) เพื่อให้เทียบกับ "สิ่งที่คนเห็น" ไม่ใช่ค่าที่ ETL แปลงเอง — กันบั๊กแบบวันสอบเลื่อน 1 วัน
 * รายงานมีเฉพาะจำนวน และรหัสวิชา/ตอน ห้ามมีชื่อ อีเมล หรือรหัสนักศึกษา
 *
 * srcDisp = { Exam_Sessions, Courses_Import, Registrations_Import, Contacts, Students_Import, Schedules,
 *             Manual_Sections, Section_Exclusions, Unmatched_Instructors? }  (แถวเป็น object ของข้อความที่แสดง)
 * core    = { terms, exam_rounds, courses, sections, persons, students, enrollments, section_instructors, exam_schedules }
 */
var RECON_SAMPLE_LIMIT_ = 15;

function reconcileCore(srcDisp, core) {
  var checks = [];
  function add(name, status, detail, samples) {
    checks.push({ name: name, status: status, detail: detail, samples: (samples || []).slice(0, RECON_SAMPLE_LIMIT_) });
  }
  function active(rows) { return rows.filter(function (r) { return !r.deleted_at; }); }
  function setOf(arr) { var m = {}; arr.forEach(function (k) { m[k] = true; }); return m; }
  function diff(aKeys, bKeys) {
    var a = setOf(aKeys), b = setOf(bKeys);
    return { onlyA: Object.keys(a).filter(function (k) { return !b[k]; }), onlyB: Object.keys(b).filter(function (k) { return !a[k]; }) };
  }
  function termOfLegacy(k) { return String(k).split('|')[0]; }
  function truthy(v) { var s = String(v === undefined ? '' : v).trim().toLowerCase(); return s === 'true' || s === '1'; }

  // ---------- ต้นทาง: ตอนทั้งหมด (คีย์เดิมรูปภาค) ----------
  var srcSections = {};      // legacyKey -> {students, manual}
  (srcDisp.Courses_Import || []).forEach(function (r) {
    var t = coerceTermText(r.Session_ID), c = normalizeText(r.Course_Code);
    if (!parseTermId(t) || !c) return;
    srcSections[legacySectionKey(t, c, r.Sec, r.Lab)] = { students: String(parseInt(r.Students, 10) || 0), manual: false };
  });
  (srcDisp.Manual_Sections || []).forEach(function (r) {
    if (!truthy(r.Active)) return;
    var t = coerceTermText(r.Term_ID); var rd = parseRoundId(t); if (rd) t = rd.termId;
    if (!parseTermId(t)) { var rd2 = parseRoundId(r.Session_ID); t = rd2 ? rd2.termId : t; }
    var c = normalizeText(r.Course_Code);
    if (!parseTermId(t) || !c) return;
    srcSections[legacySectionKey(t, c, r.Sec, r.Lab)] = { students: String(parseInt(r.Students, 10) || 0), manual: true };
  });
  var coreSections = {}, secById = {};
  active(core.sections).forEach(function (s) { coreSections[s.legacy_section_key] = s; secById[s.id] = s; });

  // 1) ตอน: ชุดคีย์ + จำนวนต่อภาค
  var sd = diff(Object.keys(srcSections), Object.keys(coreSections));
  var byTerm = {};
  Object.keys(srcSections).forEach(function (k) { var t = termOfLegacy(k); byTerm[t] = byTerm[t] || { src: 0, core: 0 }; byTerm[t].src++; });
  Object.keys(coreSections).forEach(function (k) { var t = termOfLegacy(k); byTerm[t] = byTerm[t] || { src: 0, core: 0 }; byTerm[t].core++; });
  add('sections: จำนวนต่อภาค', sd.onlyA.length || sd.onlyB.length ? 'FAIL' : 'PASS', byTerm);
  if (sd.onlyA.length) add('sections: มีในต้นทางแต่ไม่มีใน Core', 'FAIL', sd.onlyA.length, sd.onlyA);
  if (sd.onlyB.length) add('sections: มีใน Core แต่ไม่มีในต้นทาง', 'FAIL', sd.onlyB.length, sd.onlyB);

  // 2) จำนวนนักศึกษาต่อตอน + ตอนที่ตัดออก
  var cnt = [];
  Object.keys(srcSections).forEach(function (k) {
    var c = coreSections[k]; if (c && String(c.student_count) !== srcSections[k].students) cnt.push(k + ' ต้นทาง=' + srcSections[k].students + ' core=' + c.student_count);
  });
  add('sections: student_count ตรงต้นทาง', cnt.length ? 'FAIL' : 'PASS', cnt.length, cnt);
  var excl = {};
  (srcDisp.Section_Exclusions || []).forEach(function (r) { if (truthy(r.Active)) excl[canonicalLegacyKey(r.Section_Key)] = true; });
  var exBad = [];
  Object.keys(coreSections).forEach(function (k) { var want = !!excl[k], got = coreSections[k].is_excluded === '1'; if (want !== got) exBad.push(k); });
  add('sections: ตอนที่ถูกตัดออก (is_excluded) ตรงต้นทาง', exBad.length ? 'FAIL' : 'PASS', exBad.length, exBad);

  // 3) นักศึกษา + การลงทะเบียน (ไม่แสดงรหัสนักศึกษา)
  var srcStu = {}, srcEnr = {}, srcEnrByTerm = {};
  (srcDisp.Students_Import || []).forEach(function (r) {
    var t = coerceTermText(r.Session_ID), id = normalizeText(r.Student_ID); if (!id || !parseTermId(t)) return;
    // ข้อมูลล่าสุดต่อคน: ภาคใหม่สุดชนะ ค่าว่างไม่ทับค่าเดิม (ตรรกะเดียวกับ ETL แต่เขียนแยก)
    var rk = termRank(t), nv = { name: normalizeText(r.Name), sname: normalizeText(r.SName), major: normalizeText(r.Major) }, cu = srcStu[id];
    if (!cu) srcStu[id] = { rank: rk, name: nv.name, sname: nv.sname, major: nv.major };
    else { ['name', 'sname', 'major'].forEach(function (f) { if (nv[f] && (rk > cu.rank || !cu[f])) cu[f] = nv[f]; }); if (rk > cu.rank) cu.rank = rk; }
    var key = legacySectionKey(t, r.Course_Code, r.Sec, r.Lab) + '#' + id;
    if (!srcEnr[key]) { srcEnr[key] = true; srcEnrByTerm[t] = (srcEnrByTerm[t] || 0) + 1; }
  });
  var stuById = {}, coreStu = {};
  active(core.students).forEach(function (s) { stuById[s.id] = s; coreStu[s.student_code] = s; });
  var stuDiff = diff(Object.keys(srcStu), Object.keys(coreStu));
  add('students: จำนวนและชุดรหัสตรงต้นทาง', stuDiff.onlyA.length || stuDiff.onlyB.length ? 'FAIL' : 'PASS',
    { src: Object.keys(srcStu).length, core: Object.keys(coreStu).length, onlySrc: stuDiff.onlyA.length, onlyCore: stuDiff.onlyB.length });
  var attr = 0;
  Object.keys(srcStu).forEach(function (id) { var c = coreStu[id]; if (c && (c.given_name !== srcStu[id].name || c.surname !== srcStu[id].sname || c.major !== srcStu[id].major)) attr++; });
  add('students: ชื่อ/นามสกุล/สาขาตรงต้นทาง ข้อมูลล่าสุดต่อคน (นับจำนวนที่ต่าง)', attr ? 'FAIL' : 'PASS', attr);

  var coreEnr = {}, coreEnrByTerm = {};
  active(core.enrollments).forEach(function (e) {
    var s = secById[e.section_id], st = stuById[e.student_id]; if (!s || !st) return;
    var k = s.legacy_section_key + '#' + st.student_code;
    if (!coreEnr[k]) { coreEnr[k] = true; var t = termOfLegacy(s.legacy_section_key); coreEnrByTerm[t] = (coreEnrByTerm[t] || 0) + 1; }
  });
  var enrDiff = diff(Object.keys(srcEnr), Object.keys(coreEnr));
  var enrSecs = {};
  enrDiff.onlyA.concat(enrDiff.onlyB).forEach(function (k) { enrSecs[k.split('#')[0]] = true; });
  add('enrollments: จำนวนต่อภาค', enrDiff.onlyA.length || enrDiff.onlyB.length ? 'FAIL' : 'PASS',
    { srcByTerm: srcEnrByTerm, coreByTerm: coreEnrByTerm, onlySrc: enrDiff.onlyA.length, onlyCore: enrDiff.onlyB.length }, Object.keys(enrSecs));
  // student_count (ต้นทางวิชา-ตอน) เทียบกับจำนวนลงทะเบียนจริงใน Core = ข้อมูลเฝ้าระวัง (ไม่ใช่ความผิดของ ETL)
  var perSec = {};
  Object.keys(coreEnr).forEach(function (k) { var s = k.split('#')[0]; perSec[s] = (perSec[s] || 0) + 1; });
  var mism = [], mismFirst = [], mismByTerm = {}, termsWithEnr = {};
  Object.keys(coreEnrByTerm).forEach(function (t) { termsWithEnr[t] = true; });
  Object.keys(coreSections).forEach(function (k) {
    var s = coreSections[k]; if (s.is_manual === '1') return;
    var n = perSec[k] || 0, t = termOfLegacy(k);
    mismByTerm[t] = mismByTerm[t] || { sections: 0, withoutAnyEnrollment: 0, countDiffers: 0 };
    mismByTerm[t].sections++;
    if (n !== Number(s.student_count)) { mismByTerm[t][n === 0 ? 'withoutAnyEnrollment' : 'countDiffers']++; (n === 0 ? mism : mismFirst).push(k + ' count=' + s.student_count + ' ลงทะเบียน=' + n); }
  });
  mism = mismFirst.concat(mism);   // ตอนที่มีรายชื่อแต่จำนวนไม่ตรง (น่าสนใจกว่า) แสดงก่อน
  var noEnrTerms = Object.keys(mismByTerm).filter(function (t) { return !termsWithEnr[t]; });
  add('เฝ้าระวัง: student_count ของตอน vs จำนวนลงทะเบียนจริง (ต้นทางเอง)', mism.length ? 'WATCH' : 'PASS',
    { total: mism.length, byTerm: mismByTerm, termsWithNoStudentsImport: noEnrTerms }, mism);

  // 4) บุคลากร
  var srcPersons = {};
  (srcDisp.Contacts || []).forEach(function (r) { var e = normalizeEmail(r.Email); if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) srcPersons[e] = true; });
  var corePersons = {}; active(core.persons).forEach(function (p) { corePersons[p.email] = true; });
  var pd = diff(Object.keys(srcPersons), Object.keys(corePersons));
  add('persons: จำนวนและชุดอีเมลตรงต้นทาง', pd.onlyA.length || pd.onlyB.length ? 'FAIL' : 'PASS',
    { src: Object.keys(srcPersons).length, core: Object.keys(corePersons).length, onlySrc: pd.onlyA.length, onlyCore: pd.onlyB.length });

  // 5) ผู้สอนต่อตอน
  var srcInstr = {}, instrByTerm = {};
  (srcDisp.Registrations_Import || []).forEach(function (r) {
    var t = coerceTermText(r.Session_ID); if (!parseTermId(t)) return;
    var k = legacySectionKey(t, r.Course_Code, r.Sec, r.Lab);
    if (!coreSections[k]) return; // ต้นทางไม่มีตอนนี้ (ETL ปฏิเสธเช่นกัน) — นับแยกด้านล่าง
    srcInstr[k + '#' + normalizeEmail(r.Resolved_Email) + '#' + normalizeText(r.Instructor_Name_Raw) + '#' + (/co/i.test(String(r.Source_Role)) ? 'co' : 'lecturer')] = true;
    instrByTerm[t] = (instrByTerm[t] || 0) + 1;
  });
  var orphanInstr = 0;
  (srcDisp.Registrations_Import || []).forEach(function (r) {
    var t = coerceTermText(r.Session_ID);
    if (!parseTermId(t) || !coreSections[legacySectionKey(t, r.Course_Code, r.Sec, r.Lab)]) orphanInstr++;
  });
  var coreInstrN = core.section_instructors.length, unmatched = [];
  core.section_instructors.forEach(function (i) { if (!i.person_id && secById[i.section_id]) unmatched.push(secById[i.section_id].legacy_section_key + ' (' + i.role + ')'); });
  add('section_instructors: จำนวนแถวตรงต้นทาง (เฉพาะตอนที่มีใน Core)', coreInstrN === Object.keys(srcInstr).length ? 'PASS' : 'FAIL',
    { src: Object.keys(srcInstr).length, core: coreInstrN, sourceRowsWithoutSection: orphanInstr });
  var srcUnm = (srcDisp.Unmatched_Instructors || []).length;
  add('เฝ้าระวัง: ผู้สอนที่จับคู่ persons ไม่ได้ (แสดงเฉพาะวิชา-ตอน)', unmatched.length ? 'WATCH' : 'PASS',
    { core: unmatched.length, e_exam_Unmatched_Instructors_rows: srcUnm }, unmatched);

  // 6) รอบสอบ (เทียบกับค่าที่แสดงในชีต เวลาไทย)
  var rBad = [];
  var roundByCode = {}; core.exam_rounds.forEach(function (r) { roundByCode[r.code] = r; });
  var srcRounds = {};
  (srcDisp.Exam_Sessions || []).forEach(function (r) {
    var p = parseRoundId(r.Session_ID); if (!p) return; srcRounds[p.code] = true;
    var c = roundByCode[p.code];
    if (!c) { rBad.push(p.code + ' ไม่มีใน Core'); return; }
    [['Open_At', 'open_at'], ['Close_At', 'close_at'], ['Files_Close_At', 'files_close_at']].forEach(function (pair) {
      var want = r[pair[0]] ? (parseDisplayDate(r[pair[0]], true) || '') : '';
      if (want !== c[pair[1]]) rBad.push(p.code + ' ' + pair[1] + ' ต้นทาง(แสดง)=' + r[pair[0]] + ' → ' + want + ' / core=' + c[pair[1]]);
    });
    if (normalizeText(r.Name) !== c.name) rBad.push(p.code + ' name ต่าง');
    if (normalizeText(r.Status).toLowerCase() !== c.status) rBad.push(p.code + ' status ต่าง');
  });
  Object.keys(roundByCode).forEach(function (code) { if (!srcRounds[code]) rBad.push(code + ' มีใน Core แต่ไม่มีในต้นทาง'); });
  add('exam_rounds: ชื่อ/สถานะ/วันเปิดปิด ตรงค่าที่แสดงในต้นทาง', rBad.length ? 'FAIL' : 'PASS', rBad.length, rBad);

  // 7) ตารางสอบ — เทียบวัน/เวลาที่แสดงในต้นทางทุกแถว
  var roundById = {}; core.exam_rounds.forEach(function (r) { roundById[r.id] = r; });
  var coreSch = {};
  core.exam_schedules.forEach(function (x) {
    var s = secById[x.section_id], rd = roundById[x.exam_round_id]; if (!s || !rd) return;
    coreSch[rd.code + '|' + s.legacy_section_key] = x;
  });
  var shBad = [], srcSchKeys = [];
  (srcDisp.Schedules || []).forEach(function (r) {
    var rd = parseRoundId(r.Session_ID), leg = parseLegacySectionKey(r.Section_Key); if (!rd || !leg) return;
    var tk = legacySectionKey(leg.termId, leg.courseCode, leg.sec, leg.lab), k = rd.code + '|' + tk;
    srcSchKeys.push(k);
    var c = coreSch[k];
    if (!coreSections[tk]) return; // ตอนไม่มีใน Core: ETL ปฏิเสธ นับแยก
    if (!c) { shBad.push(k + ' ไม่มีใน Core'); return; }
    var d = parseDisplayDate(r.Exam_Date, false) || '', st = cellToText('Start_Time', r.Start_Time, null), en = cellToText('End_Time', r.End_Time, null);
    if (d !== c.exam_date || st !== c.start_time || en !== c.end_time) {
      shBad.push(k + ' ต้นทาง(แสดง)=' + r.Exam_Date + ' ' + r.Start_Time + '-' + r.End_Time + ' / core=' + c.exam_date + ' ' + c.start_time + '-' + c.end_time);
    }
  });
  var extra = diff(srcSchKeys, Object.keys(coreSch)).onlyB;
  extra.forEach(function (k) { shBad.push(k + ' มีใน Core แต่ไม่มีในต้นทาง'); });
  add('exam_schedules: วัน/เวลาสอบตรงค่าที่แสดงในต้นทาง (ทุกแถว)', shBad.length ? 'FAIL' : 'PASS',
    { sourceRows: srcSchKeys.length, coreRows: core.exam_schedules.length, mismatches: shBad.length }, shBad);

  // 7.5) ห้อง + ที่นั่ง เทียบกับ PUB_Search.exam_seat_public (ถ้ามีข้อมูล PUB) — ไม่แสดงรหัสนักศึกษา สรุปเป็นรายวิชา-ตอน
  if (srcDisp.PUB_exam_seat_public) {
    var roomById = {}; (core.rooms || []).forEach(function (r) { roomById[r.id] = r; });
    var schedById = {}; core.exam_schedules.forEach(function (x) { schedById[x.id] = x; });
    var coreSeats = {}, coreByRound = {};
    (core.exam_seat_assignments || []).forEach(function (x) {
      var sec = secById[x.section_id], rd = roundById[x.exam_round_id], st = stuById[x.student_id];
      if (!sec || !rd || !st) return;
      var p = sec.legacy_section_key.split('|'), sc = x.exam_schedule_id ? schedById[x.exam_schedule_id] : null;
      coreSeats[rd.code + '|' + p[1] + '|' + p[2] + '|' + st.student_code] = {
        room: (roomById[x.room_id] || {}).room_code || '', date: x.exam_date, start: x.start_time, end: x.end_time,
        label: rd.code + ' ' + p[1] + ' ตอน ' + p[2], official: sc ? { date: sc.exam_date, start: sc.start_time, end: sc.end_time, status: sc.status } : null };
      coreByRound[rd.code] = (coreByRound[rd.code] || 0) + 1;
    });
    var pubSeats = {}, pubByRound = {};
    srcDisp.PUB_exam_seat_public.forEach(function (r) {
      var rd = parseRoundId(r.exam_round_id), id = normalizeText(r.student_id); if (!rd || !id) return;
      var course = normalizeText(r.course_code), sec = normalizeSectionPart(r.sec);
      var key = rd.code + '|' + course + '|' + sec + '|' + id;
      if (pubSeats[key]) return;
      pubSeats[key] = { room: normalizeText(r.room_code), date: normalizeDateText(r.exam_date), start: cellToText('start_time', r.start_time, null),
        end: cellToText('end_time', r.end_time, null), label: rd.code + ' ' + course + ' ตอน ' + sec };
      pubByRound[rd.code] = (pubByRound[rd.code] || 0) + 1;
    });
    function groupCount(keys, pick) { var g = {}; keys.forEach(function (k) { var l = pick(k); g[l] = (g[l] || 0) + 1; }); return Object.keys(g).map(function (l) { return l + ' × ' + g[l]; }); }
    var sdf = diff(Object.keys(pubSeats), Object.keys(coreSeats));
    add('ที่นั่ง: Core มีที่นั่งที่ไม่มีใน PUB (ผิดปกติ)', sdf.onlyB.length ? 'FAIL' : 'PASS', sdf.onlyB.length, groupCount(sdf.onlyB, function (k) { return coreSeats[k].label; }));
    add('ที่นั่ง: ที่นั่งใน PUB เข้า Core ครบ', sdf.onlyA.length ? 'WATCH' : 'PASS',
      { pubByRound: pubByRound, coreByRound: coreByRound, notInCore: sdf.onlyA.length }, groupCount(sdf.onlyA, function (k) { return pubSeats[k].label; }));
    var common = Object.keys(pubSeats).filter(function (k) { return coreSeats[k]; });
    var roomBad = common.filter(function (k) { return pubSeats[k].room !== coreSeats[k].room; });
    add('ที่นั่ง: ห้องตรง PUB (คู่ที่มีทั้งสองฝั่ง)', roomBad.length ? 'FAIL' : 'PASS', { compared: common.length, mismatches: roomBad.length },
      groupCount(roomBad, function (k) { return pubSeats[k].label + ' PUB=' + pubSeats[k].room + ' core=' + coreSeats[k].room; }));
    var seatDt = common.filter(function (k) { var a = pubSeats[k], b = coreSeats[k]; return a.date !== b.date || a.start !== b.start || a.end !== b.end; });
    add('ที่นั่ง: วัน-เวลาที่เก็บใน Core ตรง PUB (ค่าที่ประกาศแก่นักศึกษา)', seatDt.length ? 'FAIL' : 'PASS', seatDt.length,
      groupCount(seatDt, function (k) { var a = pubSeats[k], b = coreSeats[k]; return a.label + ' PUB=' + a.date + ' ' + a.start + '-' + a.end + ' core=' + b.date + ' ' + b.start + '-' + b.end; }));
    // ที่นั่ง (ประกาศแล้ว) vs ตารางสอบทางการ: เฝ้าระวัง แยกตามสถานะของตารางทางการ
    var noOfficial = [], offBad = [], byStatus = {};
    Object.keys(coreSeats).forEach(function (k) {
      var c = coreSeats[k]; if (!c.official) { noOfficial.push(k); return; }
      if (c.date !== c.official.date || c.start !== c.official.start || c.end !== c.official.end) { offBad.push(k); byStatus[c.official.status] = (byStatus[c.official.status] || 0) + 1; }
    });
    offBad.sort(function (a, b) { return (coreSeats[a].official.status === 'confirmed' ? 0 : 1) - (coreSeats[b].official.status === 'confirmed' ? 0 : 1); });
    add('เฝ้าระวัง: วัน-เวลาที่นั่ง (ที่ประกาศ) ต่างจากตารางสอบทางการ — ตรวจแถว confirmed ก่อน', offBad.length ? 'WATCH' : 'PASS',
      { rows: offBad.length, byOfficialStatus: byStatus }, groupCount(offBad, function (k) { var c = coreSeats[k]; return c.label + ' ที่ประกาศ=' + c.date + ' ' + c.start + '-' + c.end + ' / ทางการ(' + c.official.status + ')=' + c.official.date + ' ' + c.official.start + '-' + c.official.end; }));
    add('เฝ้าระวัง: ที่นั่งของตอนที่ยังไม่มีตารางสอบทางการ', noOfficial.length ? 'WATCH' : 'PASS', noOfficial.length, groupCount(noOfficial, function (k) { return coreSeats[k].label; }));
    var pubRooms = {}; srcDisp.PUB_exam_seat_public.forEach(function (r) { var c = normalizeText(r.room_code); if (c) pubRooms[c] = true; });
    var coreRooms = {}; (core.rooms || []).forEach(function (r) { coreRooms[r.room_code] = true; });
    var rmd = diff(Object.keys(pubRooms), Object.keys(coreRooms));
    add('rooms: ห้องที่ปรากฏใน PUB มีใน Core ครบ', rmd.onlyA.length ? 'FAIL' : 'PASS', { pub: Object.keys(pubRooms).length, core: Object.keys(coreRooms).length, missingInCore: rmd.onlyA.length }, rmd.onlyA);
  }

  // 7.6) มุมมอง v_exam_seat_public ต้องเหมือน PUB ทุกคอลัมน์ (ใช้เป็นเกณฑ์ก่อนสลับหน้าค้นหาให้อ่านจาก Core)
  if (srcDisp.PUB_exam_seat_public && core.v_exam_seat_public) {
    var COLS = ['student_name', 'course_code', 'sec', 'exam_date', 'exam_date_th', 'start_time', 'end_time', 'room_code', 'room_name', 'exam_round_id', 'round_label'];
    var vkey = function (r) { return [normalizeText(r.exam_round_id), normalizeText(r.course_code), normalizeSectionPart(r.sec), normalizeText(r.student_id)].join('|'); };
    var norm = function (c, v) { var t = normalizeText(v); if (c === 'sec') return normalizeSectionPart(t); if (c === 'exam_date') return normalizeDateText(t); if (c === 'start_time' || c === 'end_time') return cellToText(c, t, null); return t; };
    var pubV = {}, coreV = {};
    srcDisp.PUB_exam_seat_public.forEach(function (r) { pubV[vkey(r)] = r; });
    core.v_exam_seat_public.forEach(function (r) { coreV[vkey(r)] = r; });
    var vd = diff(Object.keys(pubV), Object.keys(coreV));
    // ชื่อทุกแบบของนักศึกษาแต่ละคนในต้นทาง (ทุกภาค) ไว้จำแนกว่าชื่อที่ต่างจาก PUB เกิดจาก "ทะเบียนแก้ชื่อทีหลัง" หรือไม่
    var squash = function (t) { return normalizeText(t).replace(/\s+/g, ' '); }, nospace = function (t) { return normalizeText(t).replace(/\s+/g, ''); };
    var nameVariants = {};
    (srcDisp.Students_Import || []).forEach(function (r) {
      var id = normalizeText(r.Student_ID); if (!id) return;
      (nameVariants[id] = nameVariants[id] || {})[nospace(normalizeText(r.Name) + ' ' + normalizeText(r.SName))] = true;
    });
    var colBad = {}, colSample = {}, nameKinds = { whitespaceOnly: 0, matchesOtherTermName: 0, unexplained: 0 }, nameStudents = {};
    Object.keys(pubV).forEach(function (k) {
      var a = pubV[k], b = coreV[k]; if (!b) return;
      COLS.forEach(function (c) {
        if (norm(c, a[c]) === norm(c, b[c])) return;
        if (c === 'student_name') {
          var id = normalizeText(a.student_id), pn = nospace(a[c]);
          if (pn === nospace(b[c])) nameKinds.whitespaceOnly++;
          else if (nameVariants[id] && nameVariants[id][pn]) { nameKinds.matchesOtherTermName++; nameStudents[id] = true; }
          else nameKinds.unexplained++;
          return;
        }
        colBad[c] = (colBad[c] || 0) + 1;
        if (!colSample[c]) colSample[c] = c + ' ' + a.exam_round_id + ' ' + a.course_code + ' ตอน ' + a.sec + ': PUB="' + normalizeText(a[c]) + '" core="' + normalizeText(b[c]) + '"';
      });
    });
    var hardBad = Object.keys(colBad).length || vd.onlyA.length || vd.onlyB.length || nameKinds.unexplained;
    var softBad = nameKinds.whitespaceOnly || nameKinds.matchesOtherTermName;
    add('v_exam_seat_public เหมือน PUB ทุกคอลัมน์ (เกณฑ์ก่อนสลับหน้าค้นหาให้อ่านจาก Core)', hardBad ? 'FAIL' : (softBad ? 'WATCH' : 'PASS'),
      { pubRows: Object.keys(pubV).length, viewRows: Object.keys(coreV).length, onlyInPub: vd.onlyA.length, onlyInView: vd.onlyB.length, columnMismatches: colBad,
        studentName: { seatsWhitespaceOnly: nameKinds.whitespaceOnly, seatsMatchOlderTermName: nameKinds.matchesOtherTermName, studentsWithChangedName: Object.keys(nameStudents).length, seatsUnexplained: nameKinds.unexplained },
        note: 'matchesOlderTermName = PUB ใช้ชื่อเดิมของภาคก่อน ส่วน Core ใช้ชื่อล่าสุดจากทะเบียน (ไม่ใช่บั๊ก) · unexplained ต้องตรวจ' },
      Object.keys(colSample).map(function (c) { return colSample[c]; }));
  }

  // 8) ความสมบูรณ์ภายใน Core
  var ids = {};
  ['terms', 'courses', 'sections', 'students', 'exam_rounds'].forEach(function (t) { ids[t] = setOf(core[t].map(function (r) { return r.id; })); });
  var orphan = [];
  core.sections.forEach(function (s) { if (!ids.terms[s.term_id]) orphan.push('sections.term_id'); if (!ids.courses[s.course_id]) orphan.push('sections.course_id'); });
  core.enrollments.forEach(function (e) { if (!ids.sections[e.section_id]) orphan.push('enrollments.section_id'); if (!ids.students[e.student_id]) orphan.push('enrollments.student_id'); });
  core.exam_schedules.forEach(function (x) { if (!ids.exam_rounds[x.exam_round_id]) orphan.push('exam_schedules.round'); if (!ids.sections[x.section_id]) orphan.push('exam_schedules.section'); });
  core.section_instructors.forEach(function (i) { if (!ids.sections[i.section_id]) orphan.push('section_instructors.section'); });
  add('Core: FK ไม่มีตัวกำพร้า', orphan.length ? 'FAIL' : 'PASS', orphan.length, orphan);
  var dupMsgs = [];
  Object.keys(CORE_NATURAL_KEYS).forEach(function (t) {
    if (!core[t]) return; var seen = {}, d = 0;
    active(core[t]).forEach(function (r) { var k = rowKey(r, CORE_NATURAL_KEYS[t]); if (seen[k]) d++; seen[k] = true; });
    if (d) dupMsgs.push(t + ' ซ้ำ ' + d);
  });
  add('Core: ไม่มีคีย์ธรรมชาติซ้ำ', dupMsgs.length ? 'FAIL' : 'PASS', dupMsgs.length, dupMsgs);

  var summary = { pass: 0, fail: 0, watch: 0 };
  checks.forEach(function (c) { summary[c.status.toLowerCase()]++; });
  return { summary: summary, ok: summary.fail === 0, checks: checks };
}

if (typeof module !== 'undefined' && module.exports) { module.exports = { reconcileCore: reconcileCore }; }

// ═══════════ Etl.gs ═══════════
/**
 * Etl.gs — ซิงก์เงา (shadow) e-EXAM Data -> Core   Phase 1: ยังไม่มีแอปไหนอ่าน Core
 *
 * ต้นทางอ่านอย่างเดียว ห้ามเขียนกลับ  ตั้งค่าใน Script Properties (ห้ามฝัง ID ในโค้ด):
 *   SRC_EXAM_ID      ไฟล์ "e-EXAM Data (ETL snapshots)"
 *   CORE_PUBLIC_ID   ไฟล์ core_public   (setupCoreSheets() สร้างให้ถ้ายังไม่มี)
 *   CORE_PRIVATE_ID  ไฟล์ core_private
 * ใช้งาน: setupCoreSheets() ครั้งเดียว -> dryRunShadowSync() -> runShadowSync()
 */

var DROP_MISSING_ = { section_instructors: true, exam_schedules: true, exam_seat_assignments: true };
var SYSTEM_COLUMNS_ = { id: 1, created_at: 1, updated_at: 1, deleted_at: 1, import_batch_id: 1 };

function compareColumnsFor_(table) {
  return CORE_TABLES[table].columns.filter(function (c) { return !SYSTEM_COLUMNS_[c]; });
}

function removeMissing_(table) {
  var t = CORE_TABLES[table];
  if (!t.softDelete) return null;
  return function (row, now) {
    if (row.is_manual === '1' || row.deleted_at) return row; // ตอนที่คณะเพิ่มเองไม่ถูกลบตอนซิงก์
    var next = {};
    Object.keys(row).forEach(function (c) { next[c] = row[c]; });
    next.deleted_at = now; next.updated_at = now;
    if (table === 'persons') next.is_active = '0';
    return next;
  };
}

/**
 * ตัวขับ ETL (ล้วน: ทุก IO ผ่าน io)
 * io = { readSource(name)->rows, readCore(table)->rows, writeCore(table, rows), now()->ISO, newId()->ulid }
 * opts.dryRun = true -> ไม่เรียก writeCore
 */
function syncCore(io, opts) {
  var dryRun = !!(opts && opts.dryRun), now = io.now(), startedAt = now;
  var src = {};
  Object.keys(SOURCE_REQUIRED_HEADERS).forEach(function (n) { src[n] = io.readSource(n); });

  var report = { tables: {}, rejected: [], dryRun: dryRun };
  var batchId = io.newId();
  var lookups = {};

  function run(table, incoming, extra, cmpCols) {
    var existing = io.readCore(table);
    var plan = planUpsert(existing, incoming, {
      keyColumns: CORE_NATURAL_KEYS[table], compareColumns: cmpCols || compareColumnsFor_(table), now: now,
      newId: io.newId, softDelete: CORE_TABLES[table].softDelete, onMissing: removeMissing_(table),
      dropMissing: !!DROP_MISSING_[table],
      sample: function (c) { return isTimestampColumn(c) || isDateColumn(c) || isTimeColumn(c); }
    });
    if (!dryRun) io.writeCore(table, plan.rows);
    report.tables[table] = plan.stats;
    report.tables[table].read = incoming.length;
    if (extra && extra.length) { report.rejected = report.rejected.concat(extra); report.tables[table].rejected = extra.length; }
    return plan.rows;
  }
  function idMap(rows, keyFn) { var m = {}; rows.forEach(function (r) { if (!r.deleted_at) m[keyFn(r)] = r.id; }); return m; }

  var terms = run('terms', buildTerms(src));
  var termMap = {}; terms.forEach(function (r) { termMap[r.source_term_id] = r.id; });
  var courses = run('courses', buildCourses(src));
  var courseMap = idMap(courses, function (r) { return r.course_code; });
  var termIdByText = function (t) { return termMap[t] || ''; };

  var secBuilt = buildSections(src, { termId: termIdByText, courseId: function (c) { return courseMap[c] || ''; } });
  secBuilt.rows.forEach(function (r) { r.import_batch_id = batchId; });
  var sections = run('sections', secBuilt.rows, secBuilt.rejected);
  var sectionByKey = idMap(sections, function (r) { return r.section_key; });
  var sectionByLegacy = idMap(sections, function (r) { return r.legacy_section_key; });

  var persons = run('persons', buildPersons(src));
  var personByEmail = idMap(persons, function (r) { return r.email; });
  var students = run('students', buildStudents(src));
  var studentByCode = idMap(students, function (r) { return r.student_code; });

  var enr = buildEnrollments(src, { sectionId: function (k) { return sectionByKey[k] || ''; }, studentId: function (c) { return studentByCode[c] || ''; } });
  enr.rows.forEach(function (r) { r.import_batch_id = batchId; });
  run('enrollments', enr.rows, enr.rejected);

  var si = buildSectionInstructors(src, { sectionId: function (k) { return sectionByKey[k] || ''; }, personId: function (e) { return personByEmail[e] || ''; } });
  run('section_instructors', si.rows, si.rejected);
  report.unmatchedInstructors = si.rows.filter(function (r) { return !r.person_id; }).length; // ผู้สอนที่ยังจับคู่กับ persons ไม่ได้ (ใช้ตรวจใน Phase 2)

  var rounds = run('exam_rounds', buildExamRounds(src, { termId: termIdByText, now: now }));
  var roundByCode = idMap(rounds, function (r) { return r.code; });
  var sch = buildExamSchedules(src, { roundId: function (c) { return roundByCode[c] || ''; }, sectionIdByLegacy: function (k) { return sectionByLegacy[k] || ''; } });
  var scheduleRows = run('exam_schedules', sch.rows, sch.rejected);

  // ---- ที่นั่ง/ห้องจาก PUB (ต้นทางที่ 2 ไม่บังคับ: ไม่มี SRC_PUB_ID = ข้าม) ----
  var pub = io.readPub ? io.readPub() : null;
  if (pub) {
    // ห้อง: เทียบเฉพาะชื่อ เพราะรายละเอียดอื่นจะมาจาก changePeriod ทีหลัง ไม่ให้ซิงก์จาก PUB เขียนทับด้วยค่าว่าง
    var rooms = run('rooms', buildRooms(pub), null, ['name', 'owner_faculty', 'is_borrowed']);
    var roomByCode = idMap(rooms, function (r) { return r.room_code; });
    // ดัชนีผูกที่นั่งกับตอน/ตารางสอบ: (ภาค|รหัสวิชา|ตอน) -> ตอนที่เป็นไปได้ (หลาย lab) และตารางสอบทางการของแต่ละรอบ
    var codeByRound = {}; rounds.forEach(function (r) { codeByRound[r.id] = r.code; });
    var courseCodeById = {}; courses.forEach(function (c) { courseCodeById[c.id] = c.course_code; });
    var schedBySec = {};   // 'sectionId|roundCode' -> {id,date,start}
    scheduleRows.forEach(function (x) {
      var rc = codeByRound[x.exam_round_id]; if (rc) schedBySec[x.section_id + '|' + rc] = { id: x.id, date: x.exam_date, start: x.start_time };
    });
    var sectionsByKey = {};   // 'ภาค|รหัสวิชา|ตอน' -> [ตอน]
    sections.forEach(function (x) {
      if (x.deleted_at) return;
      var termText = x.legacy_section_key.split('|')[0], k = termText + '|' + courseCodeById[x.course_id] + '|' + x.sec;
      (sectionsByKey[k] = sectionsByKey[k] || []).push(x);
    });
    var seats = buildSeats(pub, {
      roundId: function (c) { return roundByCode[c] || ''; },
      studentId: function (c) { return studentByCode[c] || ''; },
      roomId: function (c) { return roomByCode[c] || ''; },
      findSections: function (termText, course, sec) {
        return (sectionsByKey[termText + '|' + course + '|' + sec] || []).map(function (x) {
          return { id: x.id, schedule: function (rc) { return schedBySec[x.id + '|' + rc] || null; } };
        });
      }
    });
    var seatRows = run('exam_seat_assignments', seats.rows, seats.rejected);
    report.seatRowsRejected = seats.rejectedRows;
    // มุมมองให้หน้าค้นหา/รายงานผล (คอลัมน์เหมือน PUB) — สร้างใหม่ทั้งชีตจากข้อมูลที่ซิงก์แล้ว
    var viewRows = buildSeatView({ exam_seat_assignments: seatRows, students: students, sections: sections, courses: courses, rounds: rounds, rooms: rooms });
    if (!dryRun) io.writeCore('v_exam_seat_public', viewRows);
    report.seatView = { rows: viewRows.length };
  } else { report.pubSkipped = true; }

  report.batchId = batchId;
  report.rejectedCount = report.rejected.length;
  if (!dryRun) {
    var totals = { read: 0, written: 0 };
    Object.keys(report.tables).forEach(function (t) {
      var s = report.tables[t]; totals.read += s.read; totals.written += s.inserted + s.updated + s.restored + s.removed;
    });
    var status = report.rejectedCount ? 'partial' : 'ok';
    var batches = io.readCore('import_batches');
    batches.push({ id: batchId, source_system: 'E', target_table: 'ALL', started_at: startedAt, finished_at: io.now(),
      rows_read: String(totals.read), rows_written: String(totals.written), rows_rejected: String(report.rejectedCount),
      status: status, note: JSON.stringify(report.tables).slice(0, 2000), created_at: now, updated_at: now });
    io.writeCore('import_batches', batches);
    var audit = io.readCore('audit_logs');
    audit.push({ id: io.newId(), actor_person_id: '', action: 'etl_sync', entity_table: 'ALL', entity_id: batchId,
      old_value: '', new_value: JSON.stringify({ rejected: report.rejectedCount, tables: report.tables }).slice(0, 4000),
      reason: 'shadow sync', created_at: now });
    io.writeCore('audit_logs', audit);
  }
  return report;
}

/* ───────────── อะแดปเตอร์ Apps Script (ไม่ถูกเรียกในเทสต์ Node) ───────────── */

function prop_(name) {
  var v = PropertiesService.getScriptProperties().getProperty(name);
  if (!v) throw new Error('ยังไม่ได้ตั้งค่า Script Property: ' + name);
  return v;
}

function coreFile_(table) {
  return SpreadsheetApp.openById(prop_(CORE_TABLES[table].file === 'public' ? 'CORE_PUBLIC_ID' : 'CORE_PRIVATE_ID'));
}

/**
 * จัดรูปแบบวันที่ตาม "โซนเวลาของไฟล์ชีตที่อ่าน" ไม่ใช่โซนเวลาของสคริปต์
 * ค่า Date ของเซลล์วันที่ถูกสร้างจากเที่ยงคืนตามโซนเวลาของไฟล์ ถ้าจัดรูปแบบด้วยโซนอื่น (เช่นสคริปต์ตั้งเป็น
 * America/* ) วันสอบจะเลื่อนไป 1 วัน — เคยเกิดจริงกับ exam_schedules ทุกแถว
 */
function makeFmt_(sheet) {
  var tz = sheet.getParent().getSpreadsheetTimeZone() || 'Asia/Bangkok';
  return function (d, pattern) { return Utilities.formatDate(d, tz, pattern); };
}

function readSheetAsText_(sheet, requiredHeaders, strictHeaders) {
  var last = sheet.getLastRow(), cols = sheet.getLastColumn();
  if (cols < 1) throw new Error('ชีต ' + sheet.getName() + ' ไม่มีหัวคอลัมน์');
  var range = sheet.getRange(1, 1, Math.max(last, 1), cols);
  var values = range.getValues();
  // คอลัมน์เวลาล้วน (Start_Time) ต้องอ่านเป็นข้อความที่แสดง: ค่า Date ของเวลาล้วนอยู่ที่ปี 1899 ซึ่ง
  // เขตเวลา Asia/Bangkok ในอดีตเป็น +6:42 ทำให้ formatDate ได้เวลาเพี้ยน (เจอใน e-EXAM มาแล้ว)
  var display = range.getDisplayValues();
  var fmt = makeFmt_(sheet);
  var headers = values[0].map(function (h) { return String(h).trim(); });
  var missing = missingHeaders(headers, requiredHeaders);
  if (missing.length) throw new Error('ชีต ' + sheet.getName() + ' หัวคอลัมน์ไม่ตรง ขาด: ' + missing.join(', '));
  if (strictHeaders && headers.join('|') !== requiredHeaders.join('|')) {
    throw new Error('ชีต ' + sheet.getName() + ' ลำดับ/ชุดหัวคอลัมน์ไม่ตรง schema Core');
  }
  var out = [];
  for (var i = 1; i < values.length; i++) {
    var row = {}, empty = true;
    headers.forEach(function (h, j) {
      var t = cellToText(h, isTimeColumn(h) ? display[i][j] : values[i][j], fmt);
      if (t !== '') empty = false;
      row[h] = t;
    });
    if (!empty) out.push(row);
  }
  return out;
}

function realIo_() {
  var src = SpreadsheetApp.openById(prop_('SRC_EXAM_ID'));
  return {
    readSource: function (name) {
      var sh = src.getSheetByName(name);
      if (!sh) throw new Error('ไม่พบชีตต้นทาง ' + name);
      return readSheetAsText_(sh, SOURCE_REQUIRED_HEADERS[name], false);
    },
    readCore: function (table) {
      var sh = coreFile_(table).getSheetByName(table);
      if (!sh) throw new Error('ยังไม่มีชีต ' + table + ' ให้รัน setupCoreSheets() ก่อน');
      return readSheetAsText_(sh, CORE_TABLES[table].columns, true);
    },
    writeCore: function (table, rows) {
      var sh = coreFile_(table).getSheetByName(table), cols = CORE_TABLES[table].columns;
      var data = rows.map(function (r) { return cols.map(function (c) { return textToCell(c, r[c] === undefined ? '' : r[c]); }); });
      // วัน/เวลาเก็บเป็นข้อความเสมอ: ตั้งรูปแบบ '@' ก่อนเขียน ไม่งั้น Sheets จะแปลง '2026-08-28' เป็นวันที่เอง
      var allRows = Math.max(sh.getMaxRows() - 1, 1);
      cols.forEach(function (c, i) { sh.getRange(2, i + 1, allRows, 1).setNumberFormat('@'); });
      var oldLast = sh.getLastRow();
      if (oldLast > 1) sh.getRange(2, 1, oldLast - 1, cols.length).clearContent();
      if (data.length) sh.getRange(2, 1, data.length, cols.length).setValues(data);
    },
    readPub: function () {
      var id = PropertiesService.getScriptProperties().getProperty('SRC_PUB_ID');
      if (!id) return null; // ไม่ตั้ง = ข้ามขั้นห้อง/ที่นั่ง
      var sh = SpreadsheetApp.openById(id).getSheetByName('exam_seat_public');
      if (!sh) throw new Error('ไม่พบชีต exam_seat_public ในไฟล์ PUB');
      return readSheetDisplay_(sh, PUB_REQUIRED_HEADERS);
    },
    now: function () { return new Date().toISOString(); },
    newId: function () { return newUlid(Date.now(), function () { return Math.random(); }); }
  };
}

/** อ่านชีตเป็น "ข้อความที่แสดงในชีต" ทุกคอลัมน์ (ใช้กับตัวตรวจเทียบ: เทียบกับสิ่งที่คนเห็นจริง) */
function readSheetDisplay_(sheet, requiredHeaders) {
  var last = sheet.getLastRow(), cols = sheet.getLastColumn();
  if (cols < 1 || last < 1) return [];
  var values = sheet.getRange(1, 1, last, cols).getDisplayValues();
  var headers = values[0].map(function (h) { return String(h).trim(); });
  if (requiredHeaders) {
    var missing = missingHeaders(headers, requiredHeaders);
    if (missing.length) throw new Error('ชีต ' + sheet.getName() + ' หัวคอลัมน์ไม่ตรง ขาด: ' + missing.join(', '));
  }
  var out = [];
  for (var i = 1; i < values.length; i++) {
    var row = {}, empty = true;
    headers.forEach(function (h, j) { var t = String(values[i][j]).trim(); if (t !== '') empty = false; row[h] = t; });
    if (!empty) out.push(row);
  }
  return out;
}

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('มีการซิงก์อื่นกำลังทำงานอยู่ ลองใหม่ภายหลัง');
  try { return fn(); } finally { lock.releaseLock(); }
}

function dryRunShadowSync() { return withLock_(function () { var r = syncCore(realIo_(), { dryRun: true }); Logger.log(JSON.stringify(r, null, 1)); return r; }); }
function runShadowSync() { return withLock_(function () { var r = syncCore(realIo_(), { dryRun: false }); Logger.log(JSON.stringify(r, null, 1)); return r; }); }

/**
 * Phase 2: ตรวจเทียบ Core กับต้นทาง (อ่านอย่างเดียว ไม่เขียนอะไร) — ดู Reconcile.gs
 * รายงานใน Logs มีเฉพาะจำนวนและรหัสวิชา/ตอน ไม่มีชื่อ อีเมล หรือรหัสนักศึกษา
 */
function reconcileNow_() {
  var src = SpreadsheetApp.openById(prop_('SRC_EXAM_ID')), io = realIo_(), disp = {};
  Object.keys(SOURCE_REQUIRED_HEADERS).forEach(function (n) {
    var sh = src.getSheetByName(n); if (!sh) throw new Error('ไม่พบชีตต้นทาง ' + n);
    disp[n] = readSheetDisplay_(sh, SOURCE_REQUIRED_HEADERS[n]);
  });
  var pubId = PropertiesService.getScriptProperties().getProperty('SRC_PUB_ID');
  if (pubId) {
    var psh = SpreadsheetApp.openById(pubId).getSheetByName('exam_seat_public');
    if (!psh) throw new Error('ไม่พบชีต exam_seat_public ในไฟล์ PUB');
    disp.PUB_exam_seat_public = readSheetDisplay_(psh, PUB_REQUIRED_HEADERS);
  }
  var um = src.getSheetByName('Unmatched_Instructors'); disp.Unmatched_Instructors = um ? readSheetDisplay_(um, null) : [];
  var core = {};
  ['terms', 'exam_rounds', 'courses', 'sections', 'persons', 'students', 'enrollments', 'section_instructors', 'exam_schedules', 'rooms', 'exam_seat_assignments', 'v_exam_seat_public']
    .forEach(function (t) { core[t] = io.readCore(t); });
  return reconcileCore(disp, core);
}

function logReconcile_(rep) {
  Logger.log('สรุป: ' + JSON.stringify(rep.summary) + ' · ok=' + rep.ok);
  rep.checks.forEach(function (c) { Logger.log('[' + c.status + '] ' + c.name + ' — ' + JSON.stringify(c.detail) + (c.samples.length ? ' ตัวอย่าง: ' + JSON.stringify(c.samples) : '')); });
}

function runReconcile() { var rep = reconcileNow_(); logReconcile_(rep); return rep; }

/** สรุปผลซิงก์ในบรรทัดเดียวต่อรอบ: ตาราง +เพิ่ม ~แก้ -ลบ (ไม่นับ unchanged) */
function compactSync_(rep) {
  var parts = [], quiet = true;
  Object.keys(rep.tables).forEach(function (t) {
    var s = rep.tables[t], n = s.inserted + s.updated + s.removed + s.restored;
    if (n) { quiet = false; parts.push(t + ' +' + s.inserted + ' ~' + s.updated + ' -' + s.removed + (s.restored ? ' ↺' + s.restored : '')); }
  });
  return (quiet ? 'ไม่มีการเปลี่ยนแปลงทุกตาราง (ผ่านเกณฑ์ idempotent)' : parts.join(' · ')) +
    ' | rejected=' + rep.rejectedCount + ' seatRowsRejected=' + (rep.seatRowsRejected || 0) + ' unmatchedInstructors=' + rep.unmatchedInstructors +
    (rep.seatView ? ' seatView=' + rep.seatView.rows : '');
}

/**
 * รันทุกขั้นของการตรวจ Core ในครั้งเดียว: ซิงก์ รอบที่ 1 → ซิงก์ รอบที่ 2 (ต้องไม่มีการเปลี่ยนแปลง) → ตรวจเทียบ
 * ใช้เวลาราว 2–3 นาที (จำกัดของ Apps Script คือ 6 นาที) รายงานในบันทึกสั้นพอคัดลอกส่งได้ ไม่มีชื่อหรือรหัสบุคคล
 */
function runAllChecks() {
  return withLock_(function () {
    var r1 = syncCore(realIo_(), { dryRun: false });
    Logger.log('ซิงก์รอบ 1: ' + compactSync_(r1));
    var r2 = syncCore(realIo_(), { dryRun: false });
    Logger.log('ซิงก์รอบ 2: ' + compactSync_(r2));
    if (r1.rejected && r1.rejected.length) Logger.log('rejected: ' + JSON.stringify(r1.rejected));
    var rep = reconcileNow_();
    logReconcile_(rep);
    return { sync1: compactSync_(r1), sync2: compactSync_(r2), reconcile: rep.summary };
  });
}

/** สร้าง/ตรวจชีต Core: ถ้ามีชีตอยู่แล้วแต่หัวไม่ตรง -> หยุด ไม่เขียนทับ */
function setupCoreSheets() {
  var props = PropertiesService.getScriptProperties();
  ['public', 'private'].forEach(function (kind) {
    var key = kind === 'public' ? 'CORE_PUBLIC_ID' : 'CORE_PRIVATE_ID', id = props.getProperty(key), ss;
    if (id) ss = SpreadsheetApp.openById(id);
    else { ss = SpreadsheetApp.create('core_' + kind); props.setProperty(key, ss.getId()); }
    var first = true;
    Object.keys(CORE_TABLES).forEach(function (table) {
      var def = CORE_TABLES[table]; if (def.file !== kind) return;
      var sh = ss.getSheetByName(table);
      if (!sh) sh = first && ss.getSheets().length === 1 && ss.getSheets()[0].getLastRow() === 0 ? ss.getSheets()[0].setName(table) : ss.insertSheet(table);
      first = false;
      if (sh.getLastRow() === 0 && sh.getLastColumn() === 0) {
        sh.getRange(1, 1, 1, def.columns.length).setValues([def.columns]);
      } else {
        var h = sh.getRange(1, 1, 1, def.columns.length).getValues()[0].map(String);
        if (h.join('|') !== def.columns.join('|')) throw new Error('ชีต ' + table + ' มีอยู่แล้วแต่หัวคอลัมน์ไม่ตรง schema — ไม่เขียนทับ');
      }
      sh.setFrozenRows(1);
      var rows = Math.max(sh.getMaxRows() - 1, 1);
      def.columns.forEach(function (c, i) {
        sh.getRange(2, i + 1, rows, 1).setNumberFormat('@'); // ทุกคอลัมน์เป็นข้อความ รวมวัน/เวลา (ดู textToCell)
      });
    });
  });
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { syncCore: syncCore, runReconcile: typeof runReconcile === 'function' ? runReconcile : null, compareColumnsFor_: compareColumnsFor_ };
}

// ═══════════ Publish.gs ═══════════
/**
 * Publish.gs — Phase 3b-1: "ตัวเผยแพร่" เตรียมแถวสำหรับ PUB_Search.exam_seat_public จาก v_exam_seat_public ของ Core
 * ส่วนบนเป็นฟังก์ชันล้วน (ทดสอบใน Node) ส่วนล่างเป็นอะแดปเตอร์ Apps Script
 * ตอนนี้มีเฉพาะ dry-run ที่เขียนลง "สำเนา" ของ PUB เท่านั้น — ไม่เขียนไฟล์ PUB จริง (เป็นของขั้น 3b-5 ที่ต้องอนุมัติแยก)
 */
var PUB_COLUMNS = ['student_id', 'student_name', 'course_code', 'sec', 'exam_date', 'exam_date_th', 'start_time', 'end_time',
  'room_code', 'room_name', 'exam_round_id', 'round_label'];

function pubRowKey_(r) {
  return [r.student_id, r.course_code, r.sec, r.exam_date, r.start_time, r.room_code].map(function (x) { return String(x === undefined || x === null ? '' : x).trim(); }).join('|');
}

/**
 * viewRows: แถวของ v_exam_seat_public · existing: แถวปัจจุบันของ PUB (หรือ [])
 * opts.roundLabel (บังคับ): เผยแพร่เฉพาะรอบนี้ (PUB มีรอบเดียวตาม ตั้งค่า!B1)
 * คืน { ok, errors[], warnings[], round, header, rows (อาร์เรย์ 2 มิติ), stats }  — ไม่ใส่ข้อมูลส่วนบุคคลใน errors/warnings
 */
function planPublish(viewRows, existing, opts) {
  opts = opts || {}; existing = existing || [];
  var errors = [], warnings = [];
  var label = String(opts.roundLabel || '').trim();
  if (!label) errors.push('ต้องระบุ roundLabel (รอบที่จะเผยแพร่)');
  var labels = {};
  viewRows.forEach(function (r) { labels[r.round_label] = (labels[r.round_label] || 0) + 1; });
  if (label && !labels[label]) errors.push('ไม่มีแถวของรอบ "' + label + '" ใน Core (มีรอบ: ' + Object.keys(labels).join(', ') + ')');
  var rows = label ? viewRows.filter(function (r) { return r.round_label === label; }) : [];

  var seen = {}, dup = 0, blank = 0;
  rows.forEach(function (r) {
    if (!String(r.student_id || '').trim() || !String(r.course_code || '').trim() || !String(r.exam_date || '').trim() || !String(r.room_name || '').trim()) blank++;
    var k = pubRowKey_(r); if (seen[k]) dup++; seen[k] = 1;
  });
  if (blank) errors.push('มี ' + blank + ' แถวที่ขาดรหัสนักศึกษา/วิชา/วันที่/ห้อง');
  if (dup) errors.push('มี ' + dup + ' แถวซ้ำ (นักศึกษา+วิชา+ตอน+วัน+เวลา+ห้อง)');

  var exRound = existing.filter(function (r) { return !label || String(r.round_label || '').trim() === label; });
  if (exRound.length >= 20 && rows.length < exRound.length * 0.5) {
    errors.push('แถวใหม่ ' + rows.length + ' น้อยกว่า 50% ของ PUB เดิม ' + exRound.length + ' — ไม่เผยแพร่');
  }
  rows = rows.slice().sort(function (a, b) {
    var ka = [a.exam_date, a.start_time, a.course_code, a.sec, a.room_code, a.student_id], kb = [b.exam_date, b.start_time, b.course_code, b.sec, b.room_code, b.student_id];
    for (var i = 0; i < ka.length; i++) { if (ka[i] < kb[i]) return -1; if (ka[i] > kb[i]) return 1; }
    return 0;
  });
  var oldBy = {}; exRound.forEach(function (r) { oldBy[pubRowKey_(r)] = r; });
  var added = 0, changed = 0, same = 0, newKeys = {};
  rows.forEach(function (r) {
    var k = pubRowKey_(r); newKeys[k] = 1; var o = oldBy[k];
    if (!o) { added++; return; }
    var diff = PUB_COLUMNS.some(function (c) { return String(o[c] === undefined ? '' : o[c]).trim() !== String(r[c] === undefined ? '' : r[c]).trim(); });
    if (diff) changed++; else same++;
  });
  var removed = Object.keys(oldBy).filter(function (k) { return !newKeys[k]; }).length;
  if (removed) warnings.push('จะมีแถวที่หายจาก PUB เดิม ' + removed + ' แถว');
  if (changed) warnings.push('จะมีแถวที่ค่าเปลี่ยน ' + changed + ' แถว');
  var otherRounds = Object.keys(labels).filter(function (l) { return l !== label; });
  if (otherRounds.length) warnings.push('Core มีรอบอื่นที่ไม่ถูกเผยแพร่: ' + otherRounds.join(', '));

  return {
    ok: errors.length === 0, errors: errors, warnings: warnings, round: label, header: PUB_COLUMNS.slice(),
    rows: rows.map(function (r) { return PUB_COLUMNS.map(function (c) { return r[c] === undefined || r[c] === null ? '' : String(r[c]); }); }),
    stats: { total: rows.length, added: added, changed: changed, unchanged: same, removed: removed }
  };
}

/* ───────────── อะแดปเตอร์ Apps Script (ไม่ถูกเรียกในเทสต์ Node) ───────────── */

/**
 * Dry-run: อ่านมุมมองจาก Core + เทียบกับ PUB จริง (อ่านอย่างเดียว) แล้วเขียนผลลง "สำเนา" PUB เท่านั้น
 * ต้องตั้ง Script Property: PUB_COPY_ID (ไฟล์สำเนา — ต้องไม่ใช่ไฟล์ PUB จริง), PUB_ROUND_LABEL (เช่น 'กลางภาค 2/2569')
 */
function dryRunPublishPub() {
  return withLock_(function () {
    var live = prop_('SRC_PUB_ID'), copy = prop_('PUB_COPY_ID'), label = prop_('PUB_ROUND_LABEL');
    if (copy === live) throw new Error('PUB_COPY_ID ต้องไม่ใช่ไฟล์ PUB จริง (SRC_PUB_ID)');
    var view = readSheetDisplay_(coreFile_('v_exam_seat_public').getSheetByName('v_exam_seat_public'), PUB_COLUMNS);
    var liveSh = SpreadsheetApp.openById(live).getSheetByName('exam_seat_public');
    var existing = liveSh ? readSheetDisplay_(liveSh, PUB_REQUIRED_HEADERS) : [];
    var plan = planPublish(view, existing, { roundLabel: label });
    var out = { ok: plan.ok, round: plan.round, errors: plan.errors, warnings: plan.warnings, stats: plan.stats, wroteCopy: false };
    if (plan.ok) {
      var ss = SpreadsheetApp.openById(copy), sh = ss.getSheetByName('exam_seat_public') || ss.insertSheet('exam_seat_public');
      sh.clearContents();
      sh.getRange(1, 1, 1, plan.header.length).setValues([plan.header]);
      sh.getRange(2, 1, plan.rows.length, plan.header.length).setNumberFormat('@').setValues(plan.rows);
      var cfg = ss.getSheetByName('ตั้งค่า') || ss.insertSheet('ตั้งค่า');
      cfg.getRange('B1').setValue(plan.round);
      out.wroteCopy = true;
    }
    Logger.log(JSON.stringify(out, null, 1));
    return out;
  });
}

if (typeof module !== 'undefined' && module.exports) { module.exports = { planPublish: planPublish, PUB_COLUMNS: PUB_COLUMNS }; }
