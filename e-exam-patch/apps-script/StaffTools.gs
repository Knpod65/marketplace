/**
 * e-EXAM — StaffTools.gs (ไฟล์เดียว วางเป็นไฟล์ใหม่ในโปรเจกต์ Apps Script) ต้องวางหลัง EmailReminder.gs (ใช้ฟังก์ชันร่วมจากไฟล์นั้น)
 * สร้างอัตโนมัติด้วย build-email-bundle.js จาก: backend-autofill.gs, backend-staff-entry.gs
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
      Object.keys(f.values).forEach(function (k) { if (t.idx[k] !== undefined) row[t.idx[k]] = f.values[k]; });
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
      Object.keys(c.values).forEach(function (k) { if (t.idx[k] !== undefined) row[t.idx[k]] = c.values[k]; });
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
