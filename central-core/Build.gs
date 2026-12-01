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

function buildStudents(src) {
  var seen = {}, out = [];
  src.Students_Import.forEach(function (r) {
    var code = normalizeText(r.Student_ID);
    if (!code || seen[code]) return;
    seen[code] = true;
    out.push({ student_code: code, full_name: normalizeText(r.Name), short_name: normalizeText(r.SName), major: normalizeText(r.Major) });
  });
  return out;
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

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { SOURCE_REQUIRED_HEADERS: SOURCE_REQUIRED_HEADERS, buildTerms: buildTerms, buildCourses: buildCourses,
    buildSections: buildSections, buildPersons: buildPersons, buildStudents: buildStudents, buildEnrollments: buildEnrollments,
    buildSectionInstructors: buildSectionInstructors, buildExamRounds: buildExamRounds, buildExamSchedules: buildExamSchedules };
}
