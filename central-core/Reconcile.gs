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
