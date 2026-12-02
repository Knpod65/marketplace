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
