/**
 * e-exam backend — ฟังก์ชันกลางที่ชื่อไม่ชนกับโค้ดเดิม (ทุกชื่อขึ้นต้นด้วย eexam)
 *   eexamDb_()             เปิดสเปรดชีตฐานข้อมูล (Script Property DB_SPREADSHEET_ID; ไม่ตั้ง = ชีตที่ผูกกับสคริปต์)
 *   eexamLock_(fn)         ล็อกสคริปต์ + ลองใหม่แบบ backoff, ปล่อย lock ใน finally เสมอ
 *   eexamActiveSession_()  รอบสอบที่เปิดอยู่ (ชีต Exam_Sessions แถวที่ Status = open)
 *   eexamAudit_(...)       บันทึก Audit_Log ตามหัวตารางจริง: Id, Actor_Email, Action, Entity_Key, Detail, Created_At, ...
 */
var EEXAM = { AUDIT_SHEET: 'Audit_Log', AUDIT_HEADERS: ['Id', 'Actor_Email', 'Action', 'Entity_Key', 'Detail', 'Created_At', 'Old_Value', 'New_Value', 'Reason'],
              LOCK_TRIES: 3, LOCK_WAIT_MS: 10000, TZ: 'Asia/Bangkok' };

function eexamDb_() {
  var id = typeof PropertiesService !== 'undefined' ? PropertiesService.getScriptProperties().getProperty('DB_SPREADSHEET_ID') : '';
  var db = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActive();
  if (!db) throw new Error('ไม่พบสเปรดชีตฐานข้อมูล: ตั้ง Script Property DB_SPREADSHEET_ID');
  return db;
}

function eexamLock_(fn, waitMs) {
  var lock = LockService.getScriptLock(), got = false;
  for (var i = 0; i < EEXAM.LOCK_TRIES && !got; i++) {
    got = lock.tryLock(waitMs || EEXAM.LOCK_WAIT_MS);
    if (!got && i < EEXAM.LOCK_TRIES - 1) Utilities.sleep(250 * Math.pow(2, i));
  }
  if (!got) throw new Error('ระบบกำลังประมาณผลอยู่ กรุณาลองใหม่อีกครั้งในอีกสักครู่'.replace('ประมาณผล', 'ประมวลผล'));
  try { return fn(); } finally { lock.releaseLock(); }
}

function eexamActiveSession_() {
  var sh = eexamDb_().getSheetByName('Exam_Sessions');
  if (!sh || sh.getLastRow() < 2) return null;
  var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0], c = {};
  head.forEach(function (h, i) { c[String(h)] = i; });
  if (c.Status === undefined || c.Session_ID === undefined) return null;
  var rows = sh.getRange(2, 1, sh.getLastRow() - 1, head.length).getValues();
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i][c.Status]).toLowerCase() === 'open') return { sessionId: String(rows[i][c.Session_ID]), termId: c.Term_ID !== undefined ? String(rows[i][c.Term_ID]) : '' };
  }
  return null;
}

/** ไม่เขียนชื่อ/รหัสนักศึกษาลง Detail — ใส่เฉพาะจำนวน/รหัสรอบ. ล้มเหลวต้องไม่ทำให้งานหลักล้ม แต่ต้องมีร่องรอยใน log */
function eexamAudit_(user, action, entity, entityId, detail) {
  try {
    eexamLock_(function () {
      var db = eexamDb_(), sh = db.getSheetByName(EEXAM.AUDIT_SHEET);
      if (!sh) { sh = db.insertSheet(EEXAM.AUDIT_SHEET); sh.getRange(1, 1, 1, EEXAM.AUDIT_HEADERS.length).setValues([EEXAM.AUDIT_HEADERS]); sh.setFrozenRows(1); }
      var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0], at = {};
      head.forEach(function (h, i) { at[String(h)] = i; });
      var missing = ['Id', 'Actor_Email', 'Action', 'Entity_Key', 'Detail', 'Created_At'].filter(function (h) { return at[h] === undefined; });
      if (missing.length) throw new Error('Audit_Log หัวตารางไม่ครบ: ' + missing.join(', '));
      var row = new Array(head.length); for (var i = 0; i < row.length; i++) row[i] = '';
      row[at.Id] = typeof Utilities.getUuid === 'function' ? Utilities.getUuid() : 'LOG-' + new Date().getTime() + Math.floor(Math.random() * 1000);
      row[at.Actor_Email] = user && user.email || 'system'; row[at.Action] = action;
      row[at.Entity_Key] = entityId && entityId !== '-' ? entity + ':' + entityId : entity; row[at.Detail] = detail;
      row[at.Created_At] = Utilities.formatDate(new Date(), EEXAM.TZ, 'dd/MM/yyyy HH:mm');
      sh.appendRow(row);
    }, 5000);
  } catch (e) { console.error('audit failed: ' + e.message); }
}
