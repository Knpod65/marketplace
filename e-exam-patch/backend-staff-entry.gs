/**
 * e-exam backend — เจ้าหน้าที่บันทึกคำตอบแทนอาจารย์ ตามที่อาจารย์แจ้งมาทางข้อความ/อีเมล (Apps Script, V8)
 *
 *   previewStaffEntries()                 ดูว่าจะแก้ตอนไหนอย่างไร (ไม่เขียนอะไร)
 *   applyStaffEntries({apply:true, confirm:true})   บันทึกจริง ลงชื่อผู้รันใน Reviewed_By/Confirmed_By และ Audit_Log
 *   undoStaffEntries(sheetName)           ย้อนกลับจากชีตสำรอง StaffEntryBackup_<เวลา>
 *
 * รายการที่จะบันทึกอยู่ใน stfEntries_() — ใช้เฉพาะรหัสวิชา/ตอน (ไม่ใส่ชื่ออาจารย์) แก้ที่ฟังก์ชันนั้นได้เมื่อมีข้อมูลใหม่
 * กติกา: ไม่ระบุว่าจะนำไฟล์ข้อสอบมาเองไหม → File_Mode = later (ส่งภายหลัง)
 *        ไม่เขียนทับตอนที่อาจารย์ส่งเองแล้ว (Status = submitted) ยกเว้นรายการที่ตั้ง dateOnly:true — เติมเฉพาะวัน–เวลา+หมายเหตุ คำตอบเดิม (รูปแบบสอบ/ไฟล์) คงไว้
 *        รายการที่มี hold จะไม่ถูกเขียน แต่รายงานเหตุผล
 *        Schedule_Confirmed = 'ตามตารางทะเบียน' ถ้าวัน–เวลาตรงกับ Schedules ไม่ตรง = 'เลือกวัน/เวลาเอง'
 * พึ่ง eexamDb_, eexamLock_, eexamAudit_, eexamActiveSession_, sib*, af* (backend-autofill.gs: afRead_, afNow_)
 */

var STF = { MARK: 'STAFF_ENTRY', BACKUP_PREFIX: 'StaffEntryBackup_', REQUIRED: ['Section_Key', 'Session_ID', 'Status', 'Exam_Mode', 'Schedule_Confirmed', 'Requested_Exam_Date', 'Requested_Start_Time', 'Requested_End_Time', 'File_Mode', 'Submitted_At', 'Updated_At', 'Confirmed_By', 'Confirmed_At', 'Reviewed_By', 'Reviewed_At', 'Review_Reason'] };

/** รายการจากข้อความที่อาจารย์ตอบ (เฉพาะรหัสวิชา — ไม่มีข้อมูลส่วนบุคคล) วันที่ใช้ ค.ศ. yyyy-mm-dd (2570 = 2027) */
function stfEntries_() {
  return [
    { course: '127341', sec: '001', date: '2027-01-23', start: '12:00', end: '14:00', dateOnly: true,
      note: 'อาจารย์แจ้งวัน–เวลานัดสอบเพิ่มเติมทางข้อความ (15 ธ.ค. 2569)' },
    { course: '128423', sec: '001', date: '2027-01-20', start: '12:00', end: '15:00', note: 'ห้อง PSB 1205 (อาจารย์แจ้งไว้เพื่อเตือน)' },
    { course: '126441', sec: '001', date: '2027-01-24', start: '12:00', end: '15:00' },
    { course: '126452', sec: '001', date: '2027-01-23', start: '12:00', end: '15:00' },
    { course: '127205', sec: '001', date: '2027-01-20', start: '12:00', end: '15:00', note: 'นักศึกษา 77 คน' },
    { course: '127339', sec: '001', date: '2027-01-21', start: '12:00', end: '15:00', bluebooks: '35', note: 'สอบในห้องเรียน' },
    { course: '127314', sec: '001', date: '2027-01-22', start: '12:00', end: '15:00', note: 'สอบในห้องเรียน; ไฟล์ข้อสอบ+กระดาษคำตอบส่งภายหลัง' }
  ];
}

/* ---------- ฟังก์ชันล้วน ---------- */

function stfDmy_(iso) { var m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? m[3] + '/' + m[2] + '/' + m[1] : ''; }

/** วางแผน: คืน {changes:[{sectionKey,label,values,schedule}], skipped:[{course,sec,reason}]} */
function stfPlan_(entries, rows, sessionId, schedMap) {
  var byKey = {};
  rows.forEach(function (r) { if (sibStr_(r.Session_ID) === sibStr_(sessionId)) byKey[sibStr_(r.Section_Key)] = r; });
  var changes = [], skipped = [];
  entries.forEach(function (e) {
    var lab = e.lab || '000', key = sessionId + '|' + e.course + '|' + e.sec + '|' + lab;
    var row = byKey[key], who = { course: e.course, sec: e.sec, sectionKey: key };
    if (e.hold) { skipped.push(Object.assign({ reason: 'พักไว้: ' + e.hold }, who)); return; }
    if (!row) { skipped.push(Object.assign({ reason: 'ไม่พบตอนนี้ในรอบสอบ (ตรวจรหัสวิชา/ตอน — ไม่เดาให้)' }, who)); return; }
    var done = sibStr_(row.Status) === SIB.DONE_STATUS;
    if (done && !e.dateOnly) { skipped.push(Object.assign({ reason: 'อาจารย์ส่งคำตอบเองแล้ว ไม่เขียนทับ' }, who)); return; }
    if (!stfDmy_(e.date) || !/^\d{2}:\d{2}$/.test(e.start) || !/^\d{2}:\d{2}$/.test(e.end)) { skipped.push(Object.assign({ reason: 'วัน/เวลาในรายการไม่ถูกรูปแบบ' }, who)); return; }
    var off = schedMap[key], same = !!(off && sibDate_(off.date) === e.date && sibTime_(off.start) === e.start && sibTime_(off.end) === e.end);
    var dateOnly = done && e.dateOnly === true;
    var values = dateOnly ? { Requested_Exam_Date: stfDmy_(e.date), Requested_Start_Time: e.start, Requested_End_Time: e.end } : { Exam_Mode: 'central', Exam_Format: 'central', Schedule_Confirmed: same ? 'ตามตารางทะเบียน' : 'เลือกวัน/เวลาเอง',
      Requested_Exam_Date: stfDmy_(e.date), Requested_Start_Time: e.start, Requested_End_Time: e.end, File_Mode: 'later' };
    if (e.bluebooks && !dateOnly) values.Bluebooks_Per_Student = e.bluebooks;
    if (e.note) values.Special_Instructions = e.note;
    changes.push({ sectionKey: key, label: sibLabel_(row), course: e.course, dateOnly: dateOnly, values: values, official: off ? sibDate_(off.date) + ' ' + sibTime_(off.start) + '-' + sibTime_(off.end) : '' });
  });
  return { changes: changes, skipped: skipped };
}

/* ---------- ชีต ---------- */

function stfActor_() { return (typeof Session !== 'undefined' && (Session.getEffectiveUser().getEmail() || Session.getActiveUser().getEmail())) || 'staff'; }

function stfRead_() {
  var t = afRead_(), miss = STF.REQUIRED.filter(function (h) { return t.idx[h] === undefined; });
  if (miss.length) throw new Error('ชีต Exam_Responses หัวตารางไม่ครบ: ' + miss.join(', '));
  return t;
}

function stfPlanNow_() {
  SIB_SCHED_ = null;
  var session = eexamActiveSession_(); if (!session) throw new Error('ไม่มีรอบสอบที่เปิดใช้งาน');
  var t = stfRead_();
  return { session: session, t: t, plan: stfPlan_(stfEntries_(), t.objs, session.sessionId, sibScheduleMap_()) };
}

function previewStaffEntries() {
  var p = stfPlanNow_();
  console.log('รอบ ' + p.session.sessionId + ' · จะบันทึก ' + p.plan.changes.length + ' ตอน · ข้าม ' + p.plan.skipped.length + ' ตอน · ผู้ลงชื่อ: ' + stfActor_());
  p.plan.changes.forEach(function (c) {
    console.log('บันทึก ' + c.course + ' ' + c.label + ' → ' + c.values.Requested_Exam_Date + ' ' + c.values.Requested_Start_Time + '-' + c.values.Requested_End_Time +
      (c.dateOnly ? ' [เติมเฉพาะวัน–เวลา คำตอบเดิมของอาจารย์คงไว้]' : ' [' + c.values.Schedule_Confirmed + (c.official ? ' · ทะเบียน ' + c.official : '') + '] ไฟล์=ส่งภายหลัง') + (c.values.Bluebooks_Per_Student ? ' · สมุด ' + c.values.Bluebooks_Per_Student : ''));
  });
  p.plan.skipped.forEach(function (s) { console.log('ข้าม ' + s.course + ' ตอน ' + s.sec + ': ' + s.reason); });
  return { changes: p.plan.changes.length, skipped: p.plan.skipped.length, plan: p.plan };
}

function applyStaffEntries(opts) {
  opts = opts || {};
  var p = stfPlanNow_();
  if (opts.apply !== true) { console.log('ยังไม่ได้สั่ง apply: แสดงแผนเท่านั้น'); return previewStaffEntries(); }
  if (!p.plan.changes.length) { console.log('ไม่มีตอนที่ต้องบันทึก'); return { saved: 0, skipped: p.plan.skipped.length }; }
  var ok = false;
  try { ok = Browser.msgBox('ยืนยันการบันทึกแทนอาจารย์', 'จะบันทึก ' + p.plan.changes.length + ' ตอน โดยลงชื่อ ' + stfActor_() + ' สำรองแถวเดิมไว้ ย้อนกลับได้ ดำเนินการหรือไม่?', Browser.Buttons.OK_CANCEL) === 'ok'; }
  catch (e) { ok = opts.confirm === true; if (!ok) throw new Error('ไม่มีกล่องยืนยัน: เรียก applyStaffEntries({apply:true, confirm:true})'); }
  if (!ok) { console.log('ยกเลิก'); return { saved: 0, cancelled: true }; }

  return eexamLock_(function () {
    var t = stfRead_(), n = afNow_(), actor = stfActor_(), sid = p.session.sessionId;
    var plan = stfPlan_(stfEntries_(), t.objs, sid, sibScheduleMap_());              // อ่านใหม่ใน lock
    var rowOf = {};
    t.objs.forEach(function (o, i) { if (sibStr_(o.Session_ID) === sibStr_(sid)) rowOf[sibStr_(o.Section_Key)] = i; });
    var backupName = STF.BACKUP_PREFIX + n.fileStamp, bk = eexamDb_().insertSheet(backupName);
    bk.getRange(1, 1, 1, t.width).setValues([t.head]);
    plan.changes.forEach(function (c, k) { bk.getRange(2 + k, 1, 1, t.width).setValues([t.data[rowOf[c.sectionKey]]]); });
    plan.changes.forEach(function (c) {
      var i = rowOf[c.sectionKey], row = t.data[i].slice();
      Object.keys(c.values).forEach(function (k) { if (t.idx[k] !== undefined) row[t.idx[k]] = k === 'Requested_Exam_Date' ? sibDateCell_(c.values[k]) : c.values[k]; });
      if (!c.dateOnly) {                                                        // dateOnly = ตอนที่อาจารย์ตอบเองแล้ว: ไม่แตะสถานะ/ผู้ยืนยัน/เวลาส่งเดิม
        row[t.idx.Status] = SIB.DONE_STATUS; row[t.idx.Submitted_At] = n.stamp;
        row[t.idx.Confirmed_By] = actor; row[t.idx.Confirmed_At] = n.stamp;
      }
      row[t.idx.Updated_At] = n.stamp;
      row[t.idx.Reviewed_By] = actor; row[t.idx.Reviewed_At] = n.stamp;
      row[t.idx.Review_Reason] = STF.MARK + ' ตามที่อาจารย์แจ้งทางข้อความ บันทึกโดยเจ้าหน้าที่ (' + n.stamp + ')';
      if (t.idx.Draft_Step !== undefined) row[t.idx.Draft_Step] = '7';
      if (t.idx.Auto_Saved_At !== undefined) row[t.idx.Auto_Saved_At] = n.stamp;
      t.sh.getRange(2 + i, 1, 1, t.width).setValues([row]);
    });
    eexamAudit_({ email: actor }, 'staff_entry_applied', 'Session', sid, 'saved=' + plan.changes.length + ';skipped=' + plan.skipped.length + ';backup=' + backupName);
    console.log('บันทึกแล้ว ' + plan.changes.length + ' ตอน · ข้าม ' + plan.skipped.length + ' ตอน · สำรองไว้ที่ชีต ' + backupName);
    return { saved: plan.changes.length, skipped: plan.skipped.length, backup: backupName, skippedList: plan.skipped };
  });
}

function undoStaffEntries(sheetName) {
  if (!sheetName || sheetName.indexOf(STF.BACKUP_PREFIX) !== 0) throw new Error('ระบุชื่อชีตสำรอง (ขึ้นต้นด้วย ' + STF.BACKUP_PREFIX + ')');
  return eexamLock_(function () {
    var bk = eexamDb_().getSheetByName(sheetName);
    if (!bk || bk.getLastRow() < 2) throw new Error('ไม่พบชีตสำรองหรือไม่มีข้อมูล: ' + sheetName);
    var t = stfRead_(), bw = bk.getLastColumn(), bhead = bk.getRange(1, 1, 1, bw).getValues()[0];
    if (JSON.stringify(bhead) !== JSON.stringify(t.head)) throw new Error('หัวตารางของชีตสำรองไม่ตรงกับ Exam_Responses ปัจจุบัน ย้อนกลับอัตโนมัติไม่ได้');
    var rowOf = {};
    t.objs.forEach(function (o, i) { rowOf[sibStr_(o.Session_ID) + '|' + sibStr_(o.Section_Key)] = i; });
    var restored = 0;
    bk.getRange(2, 1, bk.getLastRow() - 1, bw).getValues().forEach(function (r) {
      var i = rowOf[sibStr_(r[t.idx.Session_ID]) + '|' + sibStr_(r[t.idx.Section_Key])];
      if (i === undefined) return;
      t.sh.getRange(2 + i, 1, 1, t.width).setValues([r]); restored++;
    });
    eexamAudit_({ email: stfActor_() }, 'staff_entry_undone', 'Sheet', sheetName, 'restored=' + restored);
    console.log('ย้อนกลับแล้ว ' + restored + ' แถว');
    return { restored: restored };
  });
}
