/**
 * API ที่หน้าเว็บเรียก: listSiblingAnswers(token) — ใช้ไลบรารีใน backend-sibling-answers.gs
 * พึ่ง requireUser_ (ADAPTER ใน backend-student-list.gs หรือของระบบเดิม) และ eexamActiveSession_ (backend-common.gs)
 */
/** @return {Object<string, Object[]>} sectionKey ของตอนที่ฉันยังไม่ตอบ → คำตอบของตอนอื่นในวิชาเดียวกัน */
function listSiblingAnswers(token) {
  SIB_SCHED_ = null;
  var user = requireUser_(token);
  var session = eexamActiveSession_();
  if (!session) return {};
  var me = sibLower_(user.email);
  if (!me) return {};
  return sibBuildMap_(sibReadRows_(), session.sessionId, me);
}
