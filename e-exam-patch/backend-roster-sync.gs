/**
 * e-exam backend — ซิงก์รายชื่อวิชา/จำนวนนักศึกษากับไฟล์ opencourse ล่าสุด (Apps Script, V8)
 *
 *   previewRosterSync()                          ดูแผน (ไม่เขียนอะไร)
 *   applyRosterSync({apply:true, confirm:true})  บันทึกจริง สำรอง + Audit_Log
 *   undoRosterSync(sheetName)                    ย้อนกลับจากชีต RosterSyncBackup_<เวลา>
 *
 * ขอบเขต (ตามที่เจ้าหน้าที่กำหนด): แก้เฉพาะข้อมูลที่ระบบถือมาจากไฟล์ต้นทางเอง
 *   1) Courses_Import.Students ของภาคเรียนปัจจุบัน ให้ตรงไฟล์ (คอลัมน์อื่นไม่แตะ)
 *   2) เพิ่มแถวที่หายไปใน Exam_Responses ของรอบที่เปิดอยู่ เฉพาะรายการใน RSY.ADD (Status = not_started ไม่มีผู้รับผิดชอบ)
 *   ไม่แตะแถวเดิมใน Exam_Responses เลย (คำตอบอาจารย์/ผล auto-fill/ผู้รับผิดชอบ) ตอนที่ไม่อยู่ในไฟล์แล้วจะรายงานให้ตัดสินใจเอง
 * ข้อมูลในไฟล์นี้มีเฉพาะรหัสวิชา/ตอน/จำนวนนักศึกษา ไม่มีชื่อบุคคล
 * พึ่ง eexamDb_, eexamLock_, eexamAudit_, eexamActiveSession_, sibStr_, afRead_, afNow_
 */

var RSY = {
  BACKUP_PREFIX: 'RosterSyncBackup_', IMPORT_SHEET: 'Courses_Import',
  ADD: ['127314|001|000', '128700|801|000', '131307|701|000'],   // วิชาสอบปกติที่หลุดจากการสร้างแถวรอบสอบ (ยืนยันโดยเจ้าหน้าที่)
  ROSTER_TERM: '2/2569'
};

/** จำนวนนักศึกษาลงทะเบียนตามไฟล์ opencourse (ดาวน์โหลด 15 ธ.ค. 2569) รูปแบบ รหัสวิชา|ตอนบรรยาย|ตอนปฏิบัติ:จำนวน */
function rsyRosterText_() {
  return [
    '126101|001|000:71 126101|002|000:49 126101|004|000:18 126101|005|000:43 126101|006|000:33 126101|701|000:37 126102|001|000:75 126211|001|000:90',
    '126217|001|000:83 126303|001|000:92 126324|001|000:70 126324|002|000:48 126326|001|000:37 126326|701|000:2 126330|001|000:25 126330|002|000:20',
    '126330|003|000:25 126335|001|000:11 126335|701|000:0 126345|001|000:28 126347|001|000:19 126349|001|000:54 126350|001|000:22 126351|001|000:25',
    '126428|001|000:92 126436|001|000:25 126436|701|000:7 126440|001|000:32 126441|001|000:32 126444|001|000:31 126445|001|000:7 126445|701|000:1',
    '126449|001|000:55 126450|001|000:36 126451|001|000:26 126452|001|000:39 126453|001|000:41 126456|001|000:28 126460|001|000:21 126461|001|000:34',
    '126492|001|000:3 127100|001|000:140 127100|701|000:16 127100|801|000:186 127101|001|000:13 127202|001|000:79 127205|001|000:77 127208|001|000:75',
    '127312|001|000:93 127314|001|000:81 127318|001|000:88 127319|001|000:88 127330|001|000:60 127333|001|000:6 127339|001|000:32 127341|001|000:6',
    '127359|001|000:82 127422|001|000:29 127424|001|000:30 127429|001|000:27 127459|000|001:11 127459|000|002:12 127459|000|003:12 127459|000|004:13',
    '127459|000|005:9 127718|001|000:3 127718|801|000:17 127725|001|000:3 127725|801|000:16 127728|001|000:3 127728|801|000:17 127730|001|000:3',
    '127730|801|000:16 127798|000|801:14 127799|000|001:2 128100|001|000:84 128101|001|000:9 128201|001|000:29 128201|002|000:47 128205|001|000:40',
    '128205|002|000:45 128208|002|000:86 128304|001|000:40 128304|002|000:46 128305|001|000:41 128305|002|000:45 128306|001|000:32 128306|002|000:42',
    '128310|001|000:21 128310|002|000:12 128310|003|000:19 128310|004|000:20 128325|001|000:11 128334|001|000:17 128351|001|000:9 128353|001|000:10',
    '128423|001|000:41 128425|001|000:30 128437|001|000:14 128445|001|000:11 128447|001|000:13 128448|001|000:20 128470|000|001:7 128470|000|002:8',
    '128470|000|003:9 128470|000|004:7 128470|000|005:8 128470|000|006:8 128470|000|007:6 128470|000|008:9 128470|000|009:8 128470|000|010:6',
    '128470|000|011:8 128471|001|000:5 128480|001|000:5 128482|001|000:0 128483|001|000:0 128700|801|000:41 128727|801|000:40 128728|801|000:41',
    '128734|801|000:20 128734|802|000:1 128751|801|000:21 128798|000|801:5 128798|000|802:5 128798|000|803:5 128798|000|804:5 128798|000|805:4',
    '128798|000|806:3 128798|000|807:3 128798|000|808:4 128798|000|809:4 128798|000|810:3 128798|000|811:7 128799|000|001:0 131103|701|000:47',
    '131104|701|000:48 131202|701|000:35 131203|701|000:35 131205|701|000:1 131206|701|000:32 131307|701|000:36 140103|001|000:73 140104|001|000:244',
    '140104|002|000:183 140104|003|000:202 140104|004|000:165 140104|005|000:236 140104|006|000:178 140104|007|000:126 140104|008|000:213 140104|009|000:142',
    '140104|010|000:207 140104|011|000:161 140104|012|000:203 140104|013|000:115 140104|014|000:129 140104|015|000:46 140104|016|000:0 140104|701|000:232',
    '140104|702|000:55 140104|703|000:172 140104|704|000:154 140104|801|000:249 140105|000|001:1 140107|001|000:32'
  ].join(' ');
}

function rsyRoster_() {
  var m = {};
  rsyRosterText_().split(/\s+/).forEach(function (t) { var p = t.split(':'); if (p.length === 2) m[p[0]] = Number(p[1]); });
  return m;
}

/* ---------- ฟังก์ชันล้วน ---------- */

function rsyPad_(v) { var s = sibStr_(v); return /^\d+$/.test(s) && s.length < 3 ? ('000' + s).slice(-3) : s; }
function rsyKey_(c, sec, lab) { return sibStr_(c) + '|' + rsyPad_(sec) + '|' + rsyPad_(lab); }

/**
 * importRows: [{row(เลขแถวในชีต), Session_ID, Course_Code, Sec, Lab, Students, Course_Title}]
 * respRows: แถว Exam_Responses (object) ; sessionId รอบสอบ ; term ภาคเรียน
 */
function rsyPlan_(roster, importRows, respRows, sessionId, term) {
  var students = [], notInImport = [], impKeys = {}, titleOf = {};
  importRows.forEach(function (r) {
    if (sibStr_(r.Session_ID) !== term) return;
    var k = rsyKey_(r.Course_Code, r.Sec, r.Lab); impKeys[k] = true; titleOf[k] = r.Course_Title;
    if (roster[k] === undefined) return;
    if (Number(r.Students) !== roster[k]) students.push({ key: k, row: r.row, from: Number(r.Students), to: roster[k] });
  });
  Object.keys(roster).forEach(function (k) { if (!impKeys[k]) notInImport.push(k); });
  var have = {};
  respRows.forEach(function (o) { if (sibStr_(o.Session_ID) === sessionId) have[rsyKey_(o.Course_Code, o.Sec, o.Lab)] = true; });
  var add = [], notAdded = [], orphans = [];
  Object.keys(roster).forEach(function (k) {
    if (have[k]) return;
    if (RSY.ADD.indexOf(k) >= 0 && impKeys[k]) add.push({ key: k, sectionKey: sessionId + '|' + k, title: titleOf[k] });
    else notAdded.push(k);
  });
  Object.keys(have).forEach(function (k) { if (roster[k] === undefined) orphans.push(k); });
  return { students: students, add: add, notAdded: notAdded, orphans: orphans, notInImport: notInImport };
}

/* ---------- ชีต ---------- */

function rsyActor_() { return (typeof Session !== 'undefined' && (Session.getEffectiveUser().getEmail() || Session.getActiveUser().getEmail())) || 'staff'; }

function rsyReadImport_() {
  var sh = eexamDb_().getSheetByName(RSY.IMPORT_SHEET);
  if (!sh || sh.getLastRow() < 2) throw new Error('ไม่พบข้อมูลในชีต ' + RSY.IMPORT_SHEET);
  var w = sh.getLastColumn(), head = sh.getRange(1, 1, 1, w).getValues()[0], ix = {};
  head.forEach(function (h, i) { if (ix[String(h)] === undefined) ix[String(h)] = i; });
  ['Session_ID', 'Course_Code', 'Sec', 'Lab', 'Students', 'Course_Title'].forEach(function (h) { if (ix[h] === undefined) throw new Error('Courses_Import หัวตารางไม่ครบ: ' + h); });
  var data = sh.getRange(2, 1, sh.getLastRow() - 1, w).getValues();
  var rows = data.map(function (r, i) { return { row: i + 2, Session_ID: r[ix.Session_ID], Course_Code: r[ix.Course_Code], Sec: r[ix.Sec], Lab: r[ix.Lab], Students: r[ix.Students], Course_Title: r[ix.Course_Title] }; });
  return { sh: sh, ix: ix, rows: rows };
}

function rsyPlanNow_() {
  SIB_SCHED_ = null;
  var session = eexamActiveSession_(); if (!session) throw new Error('ไม่มีรอบสอบที่เปิดใช้งาน');
  var imp = rsyReadImport_(), t = afRead_(), term = session.termId || RSY.ROSTER_TERM;
  return { session: session, imp: imp, t: t, plan: rsyPlan_(rsyRoster_(), imp.rows, t.objs, session.sessionId, term) };
}

function previewRosterSync() {
  var p = rsyPlanNow_(), pl = p.plan;
  console.log('รอบ ' + p.session.sessionId + ' · แก้จำนวนนักศึกษา ' + pl.students.length + ' ตอน · เพิ่มแถว ' + pl.add.length + ' ตอน');
  pl.students.forEach(function (s) { console.log('จำนวนนักศึกษา ' + s.key + ': ' + s.from + ' → ' + s.to); });
  pl.add.forEach(function (a) { console.log('เพิ่มแถว ' + a.sectionKey + ' (ยังไม่มีผู้รับผิดชอบ)'); });
  pl.notAdded.forEach(function (k) { console.log('ไม่เพิ่ม ' + k + ' (ไม่อยู่ในรายการที่ยืนยัน เช่น วิชาวิจัย/วิทยานิพนธ์)'); });
  pl.orphans.forEach(function (k) { console.log('ตอนนี้ไม่อยู่ในไฟล์ใหม่แล้ว (ไม่แตะ รอเจ้าหน้าที่ตัดสินใจ): ' + k); });
  pl.notInImport.forEach(function (k) { console.log('อยู่ในไฟล์แต่ไม่มีใน Courses_Import: ' + k); });
  return { students: pl.students.length, add: pl.add.length, plan: pl };
}

function applyRosterSync(opts) {
  opts = opts || {};
  var p = rsyPlanNow_();
  if (opts.apply !== true) { console.log('ยังไม่ได้สั่ง apply: แสดงแผนเท่านั้น'); return previewRosterSync(); }
  if (!p.plan.students.length && !p.plan.add.length) { console.log('ไม่มีอะไรต้องแก้'); return { students: 0, added: 0 }; }
  var ok = false;
  try { ok = Browser.msgBox('ยืนยันการซิงก์รายชื่อวิชา', 'จะแก้จำนวนนักศึกษา ' + p.plan.students.length + ' ตอน และเพิ่มแถว ' + p.plan.add.length + ' ตอน โดยลงชื่อ ' + rsyActor_() + ' สำรองไว้ ย้อนกลับได้ ดำเนินการหรือไม่?', Browser.Buttons.OK_CANCEL) === 'ok'; }
  catch (e) { ok = opts.confirm === true; if (!ok) throw new Error('ไม่มีกล่องยืนยัน: เรียก applyRosterSync({apply:true, confirm:true})'); }
  if (!ok) { console.log('ยกเลิก'); return { students: 0, added: 0, cancelled: true }; }

  return eexamLock_(function () {
    var q = rsyPlanNow_(), pl = q.plan, n = afNow_(), actor = rsyActor_(), sid = q.session.sessionId;     // อ่านใหม่ใน lock
    var name = RSY.BACKUP_PREFIX + n.fileStamp, bk = eexamDb_().insertSheet(name);
    var log = [['Kind', 'Key', 'Row', 'Old', 'New']];
    pl.students.forEach(function (s) { log.push(['students', s.key, s.row, s.from, s.to]); });
    pl.add.forEach(function (a) { log.push(['added', a.sectionKey, '', '', '']); });
    bk.getRange(1, 1, log.length, 5).setValues(log);
    pl.students.forEach(function (s) { q.imp.sh.getRange(s.row, q.imp.ix.Students + 1).setValue(s.to); });      // เฉพาะคอลัมน์ Students
    var t = afRead_(), wv = '';
    t.objs.forEach(function (o) { if (!wv && sibStr_(o.Session_ID) === sid && t.idx.Wizard_Version !== undefined) wv = o.Wizard_Version; });
    pl.add.forEach(function (a) {
      var p3 = a.key.split('|'), row = new Array(t.width); for (var i = 0; i < row.length; i++) row[i] = '';
      var set = function (h, v) { if (t.idx[h] !== undefined) row[t.idx[h]] = v; };
      set('Section_Key', a.sectionKey); set('Session_ID', sid); set('Course_Code', p3[0]); set('Sec', parseInt(p3[1], 10)); set('Lab', parseInt(p3[2], 10));
      set('Course_Title', a.title); set('Status', 'not_started'); set('Updated_At', n.stamp); set('Wizard_Version', wv);
      t.sh.getRange(t.sh.getLastRow() + 1, 1, 1, t.width).setValues([row]);
    });
    eexamAudit_({ email: actor }, 'roster_sync_applied', 'Session', sid, 'students=' + pl.students.length + ';added=' + pl.add.length + ';orphans=' + pl.orphans.length + ';backup=' + name);
    console.log('ซิงก์แล้ว: จำนวนนักศึกษา ' + pl.students.length + ' ตอน · เพิ่มแถว ' + pl.add.length + ' ตอน · สำรองไว้ที่ชีต ' + name);
    return { students: pl.students.length, added: pl.add.length, backup: name, orphans: pl.orphans };
  });
}

function undoRosterSync(sheetName) {
  if (!sheetName || sheetName.indexOf(RSY.BACKUP_PREFIX) !== 0) throw new Error('ระบุชื่อชีตสำรอง (ขึ้นต้นด้วย ' + RSY.BACKUP_PREFIX + ')');
  return eexamLock_(function () {
    var bk = eexamDb_().getSheetByName(sheetName);
    if (!bk || bk.getLastRow() < 2) throw new Error('ไม่พบชีตสำรองหรือไม่มีข้อมูล: ' + sheetName);
    var imp = rsyReadImport_(), restored = 0, removed = 0, kept = 0;
    var rows = bk.getRange(2, 1, bk.getLastRow() - 1, 5).getValues();
    rows.forEach(function (r) {
      if (r[0] !== 'students') return;
      var cur = imp.sh.getRange(Number(r[2]), imp.ix.Students + 1);
      if (Number(cur.getValue()) !== Number(r[4])) { kept++; return; }               // มีคนแก้ต่อแล้ว ไม่ทับ
      cur.setValue(r[3]); restored++;
    });
    var t = afRead_();
    rows.forEach(function (r) {
      if (r[0] !== 'added') return;
      for (var i = t.objs.length - 1; i >= 0; i--) {
        var o = t.objs[i];
        if (sibStr_(o.Section_Key) === sibStr_(r[1])) {
          if (sibStr_(o.Status) === 'not_started' && !sibStr_(o.Responsible_Email)) { t.sh.deleteRow(i + 2); removed++; } else kept++;   // ถูกใช้งานแล้ว ไม่ลบ
          break;
        }
      }
    });
    eexamAudit_({ email: rsyActor_() }, 'roster_sync_undone', 'Sheet', sheetName, 'restored=' + restored + ';removed=' + removed + ';kept=' + kept);
    console.log('ย้อนกลับแล้ว: จำนวนนักศึกษา ' + restored + ' · ลบแถวที่เพิ่ม ' + removed + ' · คงไว้ ' + kept);
    return { restored: restored, removed: removed, kept: kept };
  });
}
