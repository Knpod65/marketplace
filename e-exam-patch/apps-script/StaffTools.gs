/**
 * e-EXAM — StaffTools.gs (ไฟล์เดียว วางเป็นไฟล์ใหม่ในโปรเจกต์ Apps Script) ต้องวางหลัง EmailReminder.gs (ใช้ฟังก์ชันร่วมจากไฟล์นั้น)
 * สร้างอัตโนมัติด้วย build-email-bundle.js จาก: backend-autofill.gs, backend-staff-entry.gs, backend-roster-sync.gs
 * ห้ามแก้ไฟล์นี้ตรง ๆ — แก้ที่ไฟล์ต้นทางแล้วสร้างใหม่
 * ชื่อระดับบนสุดทุกตัวขึ้นต้นด้วย eexam / sib / rem (หรือเป็นฟังก์ชันที่กดรัน) จึงไม่ชนกับโค้ดเดิมของโปรเจกต์
 */

// ======================================================================
// backend-autofill.gs
// ======================================================================
/**
 * e-exam backend — เติมคำตอบของตอนที่ยังไม่ได้กรอก จาก "ตอนอื่นในวิชาเดียวกันที่กรอกเสร็จแล้ว" (Apps Script, V8)
 *
 * เป็นไปตามข้อความในอีเมลเตือน: ถึงวันครบกำหนดแล้วยังไม่กรอก ระบบจะใช้ตามตอนอื่นในวิชานั้นที่กรอกเสร็จไว้แล้ว
 *
 * ออกแบบให้ "เรียกด้วยมือ" เท่านั้น ไม่ผูก trigger และไม่ถูกเรียกจากขั้นดึงข้อมูลไปส่วนอื่น
 * (ถ้าขั้นปลายทางรับข้อมูลที่ยังไม่ครบไปจัดการเองอยู่แล้ว ไม่จำเป็นต้องรันฟังก์ชันนี้)
 *
 *   previewAutoFill()                  ดูแผน ไม่เขียนอะไร: ตอนไหนจะเติมจากตอนไหน และตอนไหนข้าม (พร้อมเหตุผล)
 *   applyAutoFillFromSiblings(opts)    เติมจริง — ต้องส่ง {apply:true} และผ่านกล่องยืนยัน/{confirm:true}
 *                                      ยังไม่ถึงวันครบกำหนดจะไม่ทำ ยกเว้น {force:true}
 *   undoAutoFillFromSiblings(sheetName) ย้อนกลับจากชีตสำรอง
 *
 * กติกาการเติม (ปลอดภัยไว้ก่อน — ไม่แน่ใจจะ "ข้าม" และรายงาน ไม่เดา)
 *   - เฉพาะตอนของรอบที่เปิดอยู่ที่ยังไม่ส่ง และวิชานั้นมีตอนอื่นที่ส่งแล้วอย่างน้อยหนึ่งตอน
 *   - ถ้าตอนอื่นตอบไม่เหมือนกัน ใช้คำตอบที่มีมากที่สุด; ถ้าเสมอกัน ข้าม
 *   - ถ้าคำตอบเต็มเสมอกัน หรือตอนอื่นเลือก "ใช้ข้อสอบร่วมกับตอน…" → ตัดสินจาก "การจัดสอบ" (รูปแบบ+วัน–เวลา) อย่างเดียว ถ้าตรงกัน เติมเฉพาะการจัดสอบ และ File_Mode = later
 *   - ตกลงไม่ได้ (เสมอ/ไฟล์ร่วมที่การจัดสอบก็ไม่ตรง) และตอนนี้มีวันทะเบียน → ตามตารางสอบทะเบียน (ไฟล์ = later)
 *   - ไม่มีตอนอื่นให้อิง แต่มีวันทะเบียน: ถ้าอาจารย์ผู้รับผิดชอบกรอกวิชาอื่นแล้ว (ไม่นับที่ระบบเติมเอง) → ไม่จัดสอบ; ถ้ายังไม่กรอกอะไรเลย → ตามตารางทะเบียน
 *   - ตอนอื่นตอบ "ออนไลน์" → คัดลอกตามนั้นแม้ตอนนี้มีวันในตารางทะเบียน (เช่น 140104 สอบออนไลน์วันเดียวกัน ไม่ใช่ตารางสอบของคณะ)
 *   - ไม่มีตอนไหนในวิชาตอบเลย และไม่มีวันสอบในตารางทะเบียน → ไม่จัดสอบ (no_exam)
 *   - ข้ามเมื่อสอบในตารางตามทะเบียนแต่ตอนนี้ไม่มีวัน–เวลาในชีต Schedules, หรือคำตอบเสมอกันโดยไม่มีวันทะเบียน (ต้องตัดสินใจเอง)
 *   - คัดลอกเฉพาะคำตอบ ไม่คัดลอกไฟล์ข้อสอบ ผู้รับผิดชอบ หรือบันทึกเกี่ยวกับนักศึกษา
 *   - ทำเครื่องหมายแถวที่เติม: Status = submitted, Reviewed_By = system:auto-fill-from-siblings, Review_Reason = AUTO_FILL ... (คอลัมน์ Review_* ว่างทุกแถวในข้อมูลจริง)
 *   - สำรองแถวเดิมทั้งแถวไว้ในชีต AutoFillBackup_<เวลา> ก่อนแก้ และบันทึก Audit_Log
 *
 * พึ่ง eexamDb_, eexamAudit_, eexamLock_, eexamActiveSession_ (backend-common.gs), sib* (backend-sibling-answers.gs),
 * remSessionInfo_ (backend-reminder-email.gs)
 */

var AF = {
  // คอลัมน์ "คำตอบ" ที่คัดลอก (ชื่อหัวตาม Exam_Responses; ไม่มีในชีตก็ข้าม)
  COPY: ['Exam_Mode', 'Exam_Format', 'Schedule_Confirmed', 'Requested_Exam_Date', 'Requested_Start_Time', 'Requested_End_Time',
         'Schedule_Change_Reason', 'Material_Source', 'Print_Sided', 'Staple_Mode', 'Page_Ranges', 'Bluebooks_Per_Student', 'A4_Per_Student',
         'Answer_Sheet_Type', 'Answer_Sheet_Send_For_Grading', 'Material_Notes', 'Room_Type', 'Expected_Room_Count', 'Special_Accommodations',
         'Special_Instructions', 'File_Mode', 'Shared_With_Sections', 'Exam_Question_Type', 'Answer_Sheets_Needed', 'Spare_Percent'],
  REQUIRED: ['Section_Key', 'Session_ID', 'Course_Code', 'Sec', 'Lab', 'Status', 'Exam_Mode', 'Schedule_Confirmed', 'File_Mode', 'Submitted_At',
             'Updated_At', 'Reviewed_By', 'Reviewed_At', 'Review_Reason'],
  // คอลัมน์ "การจัดสอบ" (ไม่รวมไฟล์/วัสดุ) ใช้ตัดสินเมื่อคำตอบเต็มเสมอกันหรือตอนอื่นใช้ไฟล์ร่วม
  ARR: ['Exam_Mode', 'Exam_Format', 'Schedule_Confirmed', 'Requested_Exam_Date', 'Requested_Start_Time', 'Requested_End_Time', 'Schedule_Change_Reason'],
  // กติการะดับวิชาที่เจ้าหน้าที่ตัดสินแล้ว (ใช้รหัสวิชาเท่านั้น ไม่มีข้อมูลบุคคล): ตอนที่ยังไม่ตอบของวิชานั้นให้เป็นไปตามนี้ก่อนกติกาทั่วไป
  //   'registrar'            = ใช้ตารางสอบทะเบียนของตอนนั้น (ถ้ามีวัน–เวลา) ไฟล์ = later
  //   'mode:<Exam_Mode>'     = ทำตามการจัดสอบของตอนอื่นที่ตอบ Exam_Mode นั้นไว้ (ไฟล์ = later)
  RULES: { '126330': 'registrar', '128310': 'mode:self_arranged' },
  MARK_BY: 'system:auto-fill-from-siblings',
  BACKUP_PREFIX: 'AutoFillBackup_',
  TZ: 'Asia/Bangkok'
};

/* =====================================================================
 * ฟังก์ชันล้วน
 * ===================================================================== */

function afEmails_(v) { return sibStr_(v).toLowerCase().split(/[\s,;]+/).filter(function (x) { return x; }); }
function afArrSignature_(row) { return JSON.stringify(AF.ARR.map(function (k) { return sibStr_(row[k]); })); }

/** ลายเซ็นของคำตอบ (ใช้จัดกลุ่มคำตอบที่เหมือนกัน) — ไม่รวมวัน–เวลาที่ส่ง/ผู้ตอบ */
function afSignature_(row) {
  return JSON.stringify(AF.COPY.map(function (k) { return sibStr_(row[k]); }));
}

/**
 * วางแผนการเติม
 * @param {Object[]} rows       แถว Exam_Responses (object ตามชื่อหัว) ทั้งชีต
 * @param {string}   sessionId
 * @param {Object}   schedMap   แผนที่ Section_Key → {date,start,end} จากชีต Schedules
 * @return {{fills:Object[], skipped:Object[]}}
 */
function afPlan_(rows, sessionId, schedMap, rules) {
  rules = rules || AF.RULES;
  var inSession = rows.filter(function (r) { return sibStr_(r.Session_ID) === sibStr_(sessionId); });
  var doneByCourse = {};
  inSession.forEach(function (r) {
    if (sibStr_(r.Status) === SIB.DONE_STATUS) (doneByCourse[sibStr_(r.Course_Code)] = doneByCourse[sibStr_(r.Course_Code)] || []).push(r);
  });
  function group(rowsIn, sigFn) {
    var groups = {}, order = [];
    rowsIn.forEach(function (d) {
      var sig = sigFn(d);
      if (!groups[sig]) { groups[sig] = { rows: [], sample: d }; order.push(sig); }
      groups[sig].rows.push(d);
    });
    var max = Math.max.apply(null, order.map(function (x) { return groups[x].rows.length; }));
    var top = order.filter(function (x) { return groups[x].rows.length === max; });
    return { groups: groups, order: order, top: top.length === 1 ? groups[top[0]] : null };
  }
  // อาจารย์ที่ "กรอกแล้ว" = มีตอนที่ส่งแล้ว (ไม่นับที่ระบบเติมให้เอง) → อีเมล → ชุดรหัสวิชาที่กรอก
  var answeredBy = {};
  inSession.forEach(function (r) {
    if (sibStr_(r.Status) !== SIB.DONE_STATUS || sibStr_(r.Reviewed_By) === AF.MARK_BY) return;
    afEmails_(r.Responsible_Email).forEach(function (e) { (answeredBy[e] = answeredBy[e] || {})[sibStr_(r.Course_Code)] = true; });
  });
  function answeredOtherCourse(r) {
    return afEmails_(r.Responsible_Email).some(function (e) { return Object.keys(answeredBy[e] || {}).some(function (c) { return c !== sibStr_(r.Course_Code); }); });
  }
  var fills = [], skipped = [];
  inSession.forEach(function (r) {
    if (sibStr_(r.Status) === SIB.DONE_STATUS) return;
    var done = doneByCourse[sibStr_(r.Course_Code)] || [];
    var info = { sectionKey: sibStr_(r.Section_Key), label: sibLabel_(r), course: sibStr_(r.Course_Code) };
    var official = schedMap[info.sectionKey], hasOfficial = !!(official && sibDate_(official.date));

    // ตกลงไม่ได้จากตอนอื่น → ใช้ตารางสอบทะเบียนถ้าตอนนี้มีวัน–เวลา; ถ้าไม่มีตอนไหนในวิชาตอบเลยและไม่มีวันทะเบียน = ไม่จัดสอบ; นอกนั้นข้าม
    function fallback(reason, forceRegistrar) {
      if (hasOfficial && !forceRegistrar && !done.length && answeredOtherCourse(r)) {       // ไม่มีตอนอื่นให้อิง: อาจารย์กรอกวิชาอื่นแล้วแต่ไม่ได้กรอกวิชานี้ → ถือว่าไม่จัดสอบวิชานี้
        fills.push(Object.assign({ kind: 'no_exam', from: [], groupSize: 0, groupsTotal: 0, reasonText: 'AUTO_FILL ไม่จัดสอบ: อาจารย์ผู้รับผิดชอบกรอกวิชาอื่นแล้วแต่ไม่ได้กรอกวิชานี้',
          values: { Exam_Mode: 'no_exam', Exam_Format: 'no_exam' } }, info));
      } else if (hasOfficial) {
        var iso = sibDate_(official.date);
        fills.push(Object.assign({ kind: 'registrar', from: [], groupSize: 0, groupsTotal: 0, reasonText: 'AUTO_FILL ตามตารางสอบทะเบียน (' + reason + ')',
          values: { Exam_Mode: 'central', Exam_Format: 'central', Schedule_Confirmed: 'ตามตารางทะเบียน', Requested_Exam_Date: iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4),
                    Requested_Start_Time: sibTime_(official.start), Requested_End_Time: sibTime_(official.end), File_Mode: 'later' } }, info));
      } else if (!done.length) {
        fills.push(Object.assign({ kind: 'no_exam', from: [], groupSize: 0, groupsTotal: 0, reasonText: 'AUTO_FILL ไม่มีคำตอบและไม่มีวันสอบในตารางทะเบียน → ไม่จัดสอบ',
          values: { Exam_Mode: 'no_exam', Exam_Format: 'no_exam' } }, info));
      } else skipped.push(Object.assign({ reason: reason }, info));
    }

    var rule = rules[info.course];
    if (rule === 'registrar' && hasOfficial) { fallback('เจ้าหน้าที่กำหนดให้วิชานี้ใช้ตารางสอบทะเบียน', true); return; }
    if (rule && rule.indexOf('mode:') === 0) {
      var want = rule.slice(5), pick = done.filter(function (d) { return sibStr_(d.Exam_Mode) === want; })[0];
      if (pick) {
        var vals = {}; AF.ARR.forEach(function (k) { vals[k] = pick[k] === undefined ? '' : pick[k]; }); vals.File_Mode = 'later';
        fills.push(Object.assign({ kind: 'arrangement', values: vals, from: [sibLabel_(pick)], groupSize: 1, groupsTotal: 1, reasonText: 'AUTO_FILL ตามที่เจ้าหน้าที่กำหนดให้วิชานี้เป็น ' + want + ' (ตาม ' + sibLabel_(pick) + ')' }, info));
        return;
      }
    }
    if (!done.length) { fallback('ไม่มีตอนอื่นในวิชานี้ที่กรอกแล้ว'); return; }

    var full = group(done, afSignature_), src = full.top ? full.top.sample : null, arrMode = false, from = full.top ? full.top.rows : [], groupsTotal = full.order.length;
    if (!src || sibStr_(src.File_Mode) === 'shared') {                    // เสมอ/ใช้ข้อสอบร่วม: ลองตัดสินจาก "การจัดสอบ" (รูปแบบ+วัน–เวลา) อย่างเดียว ไม่ดูเรื่องไฟล์
      var arr = group(done, afArrSignature_);
      if (arr.top) { src = arr.top.sample; arrMode = true; from = arr.top.rows; groupsTotal = arr.order.length; }
      else { fallback(full.top ? 'ตอนอื่นใช้ข้อสอบร่วมกับตอนเฉพาะ คัดลอกไม่ได้' : 'ตอนอื่นตอบไม่เหมือนกันและจำนวนเท่ากัน (ต้องตัดสินใจเอง)'); return; }
    }
    if (hasOfficial && sibStr_(src.Exam_Mode) !== 'central' && sibStr_(src.Exam_Mode) !== 'online') {   // ตอนนี้อยู่ในตารางทะเบียนแต่ตอนอื่นตอบแบบอื่นที่ไม่ใช่ตาราง/ออนไลน์ → ต้องตัดสินใจเอง
      skipped.push(Object.assign({ reason: 'ตอนนี้อยู่ในตารางสอบทะเบียน แต่ตอนอื่นตอบว่าไม่ใช่สอบในตาราง (ต้องตัดสินใจเอง)' }, info)); return;
    }
    if (sibStr_(src.Exam_Mode) === 'central' && sibStr_(src.Schedule_Confirmed) !== 'เลือกวัน/เวลาเอง' && !hasOfficial) {
      skipped.push(Object.assign({ reason: 'สอบในตารางทะเบียนแต่ตอนนี้ไม่มีวัน–เวลาในชีต Schedules' }, info)); return;
    }
    var values = {};
    if (arrMode) { AF.ARR.forEach(function (k) { values[k] = src[k] === undefined ? '' : src[k]; }); values.File_Mode = 'later'; }   // ไฟล์/วัสดุแตกต่างกันไม่คัดลอก → ส่งภายหลัง
    else AF.COPY.forEach(function (k) { values[k] = src[k] === undefined ? '' : src[k]; });
    fills.push(Object.assign({ kind: arrMode ? 'arrangement' : 'copy', values: values, from: from.map(sibLabel_), groupSize: from.length, groupsTotal: groupsTotal }, info));
  });
  return { fills: fills, skipped: skipped };
}

/** หลังวันครบกำหนดหรือยัง (todayIso/hhmm เวลาไทย) */
function afPastDeadline_(info, todayIso, hhmm) {
  if (!info.lastDayIso) return false;
  return todayIso > info.lastDayIso || (todayIso === info.lastDayIso && hhmm > info.lastTime);
}

/* =====================================================================
 * อ่าน/เขียนชีต
 * ===================================================================== */

function afRead_() {
  var sh = eexamDb_().getSheetByName('Exam_Responses');
  if (!sh || sh.getLastRow() < 2) throw new Error('ไม่พบข้อมูลในชีต Exam_Responses');
  var width = sh.getLastColumn(), head = sh.getRange(1, 1, 1, width).getValues()[0], idx = {};
  head.forEach(function (h, i) { if (idx[String(h)] === undefined) idx[String(h)] = i; });     // หัวซ้ำใช้ตัวแรก
  var missing = AF.REQUIRED.filter(function (h) { return idx[h] === undefined; });
  if (missing.length) throw new Error('ชีต Exam_Responses หัวตารางไม่ครบ: ' + missing.join(', '));
  var data = sh.getRange(2, 1, sh.getLastRow() - 1, width).getValues();
  var objs = data.map(function (r) { var o = {}; Object.keys(idx).forEach(function (k) { o[k] = r[idx[k]]; }); return o; });
  return { sh: sh, head: head, idx: idx, width: width, data: data, objs: objs };
}

function afNow_() {
  var now = new Date();
  return { todayIso: Utilities.formatDate(now, AF.TZ, 'yyyy-MM-dd'), hhmm: Utilities.formatDate(now, AF.TZ, 'HH:mm'),
           stamp: Utilities.formatDate(now, AF.TZ, 'dd/MM/yyyy HH:mm'), fileStamp: Utilities.formatDate(now, AF.TZ, 'yyyyMMdd_HHmm') };
}

function afSessionAndPlan_() {
  SIB_SCHED_ = null;
  var session = eexamActiveSession_();
  if (!session) throw new Error('ไม่มีรอบสอบที่เปิดใช้งาน');
  var t = afRead_();
  return { session: session, t: t, plan: afPlan_(t.objs, session.sessionId, sibScheduleMap_()), info: remSessionInfo_(session.sessionId) };
}

/** ดูแผน ไม่เขียนอะไร */
function previewAutoFill() {
  var p = afSessionAndPlan_(), n = afNow_();
  var msg = 'รอบ ' + p.session.sessionId + ' · จะเติม ' + p.plan.fills.length + ' ตอน · ข้าม ' + p.plan.skipped.length + ' ตอน · ' +
            (afPastDeadline_(p.info, n.todayIso, n.hhmm) ? 'เลยวันครบกำหนดแล้ว' : 'ยังไม่ถึงวันครบกำหนด (' + p.info.lastDayIso + ' ' + p.info.lastTime + ')');
  console.log(msg);
  p.plan.fills.forEach(function (f) {
    var how = f.kind === 'registrar' ? 'ตามตารางสอบทะเบียน ' + f.values.Requested_Exam_Date + ' ' + f.values.Requested_Start_Time + '-' + f.values.Requested_End_Time
      : f.kind === 'no_exam' ? 'ไม่จัดสอบ — ' + String(f.reasonText || '').replace(/^AUTO_FILL (ไม่จัดสอบ: )?/, '')
      : (f.kind === 'arrangement' ? 'เฉพาะการจัดสอบ ไฟล์=ส่งภายหลัง ← ' : '← ') + f.from.join(', ') + ' (ตอบเหมือนกัน ' + f.groupSize + ' ตอน · วิชานี้มี ' + f.groupsTotal + ' กลุ่มคำตอบ)';
    console.log('เติม ' + f.course + ' ' + f.label + ' ' + how);
  });
  p.plan.skipped.forEach(function (s) { console.log('ข้าม ' + s.course + ' ' + s.label + ': ' + s.reason); });
  return { fills: p.plan.fills.length, skipped: p.plan.skipped.length, plan: p.plan };
}

/**
 * เติมจริง
 * @param {{apply:boolean, confirm?:boolean, force?:boolean}} opts  apply ต้องเป็น true (ไม่ส่ง = แค่ดูแผน)
 */
function applyAutoFillFromSiblings(opts) {
  opts = opts || {};
  var p = afSessionAndPlan_(), n = afNow_();
  if (opts.apply !== true) { console.log('ยังไม่ได้สั่ง apply: แสดงแผนเท่านั้น'); return previewAutoFill(); }
  if (!opts.force && !afPastDeadline_(p.info, n.todayIso, n.hhmm)) {
    throw new Error('ยังไม่ถึงวันครบกำหนด (' + (p.info.lastDayIso || 'ไม่พบ') + ' ' + p.info.lastTime + ') — ถ้าต้องการทำก่อนกำหนดให้ส่ง {force:true}');
  }
  if (!p.plan.fills.length) { console.log('ไม่มีตอนที่ต้องเติม'); return { filled: 0, skipped: p.plan.skipped.length }; }

  var ok = false;
  try { ok = Browser.msgBox('ยืนยันการเติมคำตอบ', 'จะเติมคำตอบให้ ' + p.plan.fills.length + ' ตอนจากตอนอื่นในวิชาเดียวกัน (ข้าม ' + p.plan.skipped.length + ' ตอน) สำรองแถวเดิมไว้แล้วย้อนกลับได้ ดำเนินการหรือไม่?', Browser.Buttons.OK_CANCEL) === 'ok'; }
  catch (e) { ok = opts.confirm === true; if (!ok) throw new Error('ไม่มีกล่องยืนยัน: เรียก applyAutoFillFromSiblings({apply:true, confirm:true})'); }
  if (!ok) { console.log('ยกเลิก'); return { filled: 0, cancelled: true }; }

  return eexamLock_(function () {
    var t = afRead_();                                                    // อ่านใหม่ใน lock กันข้อมูลเปลี่ยนระหว่างรอ
    var plan = afPlan_(t.objs, p.session.sessionId, sibScheduleMap_());
    var rowOf = {};
    t.objs.forEach(function (o, i) { if (sibStr_(o.Session_ID) === sibStr_(p.session.sessionId)) rowOf[sibStr_(o.Section_Key)] = i; });

    // 1) สำรองแถวเดิมทั้งแถว
    var backupName = AF.BACKUP_PREFIX + n.fileStamp, db = eexamDb_(), bk = db.insertSheet(backupName);
    bk.getRange(1, 1, 1, t.width).setValues([t.head]);
    plan.fills.forEach(function (f, k) { bk.getRange(2 + k, 1, 1, t.width).setValues([t.data[rowOf[f.sectionKey]]]); });

    // 2) เขียนทีละแถว (เฉพาะแถวที่แก้)
    plan.fills.forEach(function (f) {
      var i = rowOf[f.sectionKey], row = t.data[i].slice();
      Object.keys(f.values).forEach(function (k) { if (t.idx[k] !== undefined) row[t.idx[k]] = k === 'Requested_Exam_Date' ? sibDateCell_(f.values[k]) : f.values[k]; });
      row[t.idx.Status] = SIB.DONE_STATUS; row[t.idx.Submitted_At] = n.stamp; row[t.idx.Updated_At] = n.stamp;
      row[t.idx.Reviewed_By] = AF.MARK_BY; row[t.idx.Reviewed_At] = n.stamp;
      row[t.idx.Review_Reason] = (f.reasonText || ('AUTO_FILL จาก ' + f.from.join(', '))) + ' (' + n.stamp + ')';
      if (t.idx.Draft_Step !== undefined) row[t.idx.Draft_Step] = '7';
      if (t.idx.Auto_Saved_At !== undefined) row[t.idx.Auto_Saved_At] = n.stamp;
      t.sh.getRange(2 + i, 1, 1, t.width).setValues([row]);
    });
    eexamAudit_({ email: (typeof Session !== 'undefined' && Session.getActiveUser().getEmail()) || 'system' }, 'autofill_applied', 'Session', p.session.sessionId,
              'filled=' + plan.fills.length + ';skipped=' + plan.skipped.length + ';backup=' + backupName);
    console.log('เติมแล้ว ' + plan.fills.length + ' ตอน · ข้าม ' + plan.skipped.length + ' ตอน · สำรองไว้ที่ชีต ' + backupName);
    return { filled: plan.fills.length, skipped: plan.skipped.length, backup: backupName, skippedList: plan.skipped };
  });
}

/** ย้อนกลับ: เขียนแถวเดิมจากชีตสำรองกลับเข้า Exam_Responses (จับคู่ด้วย Section_Key + Session_ID) */
function undoAutoFillFromSiblings(sheetName) {
  if (!sheetName || sheetName.indexOf(AF.BACKUP_PREFIX) !== 0) throw new Error('ระบุชื่อชีตสำรอง (ขึ้นต้นด้วย ' + AF.BACKUP_PREFIX + ')');
  return eexamLock_(function () {
    var bk = eexamDb_().getSheetByName(sheetName);
    if (!bk || bk.getLastRow() < 2) throw new Error('ไม่พบชีตสำรองหรือไม่มีข้อมูล: ' + sheetName);
    var t = afRead_(), bw = bk.getLastColumn();
    var bhead = bk.getRange(1, 1, 1, bw).getValues()[0];
    if (JSON.stringify(bhead) !== JSON.stringify(t.head)) throw new Error('หัวตารางของชีตสำรองไม่ตรงกับ Exam_Responses ปัจจุบัน ย้อนกลับอัตโนมัติไม่ได้');
    var rowOf = {};
    t.objs.forEach(function (o, i) { rowOf[sibStr_(o.Session_ID) + '|' + sibStr_(o.Section_Key)] = i; });
    var restored = 0;
    bk.getRange(2, 1, bk.getLastRow() - 1, bw).getValues().forEach(function (r) {
      var i = rowOf[sibStr_(r[t.idx.Session_ID]) + '|' + sibStr_(r[t.idx.Section_Key])];
      if (i === undefined) return;
      t.sh.getRange(2 + i, 1, 1, t.width).setValues([r]); restored++;
    });
    eexamAudit_({ email: (typeof Session !== 'undefined' && Session.getActiveUser().getEmail()) || 'system' }, 'autofill_undone', 'Sheet', sheetName, 'restored=' + restored);
    console.log('ย้อนกลับแล้ว ' + restored + ' แถว');
    return { restored: restored };
  });
}

// ======================================================================
// backend-staff-entry.gs
// ======================================================================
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

// ======================================================================
// backend-roster-sync.gs
// ======================================================================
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
