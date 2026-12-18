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
