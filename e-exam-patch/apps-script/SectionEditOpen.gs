/**
 * SectionEditOpen.gs — เปิดให้อาจารย์แก้ข้อมูล/ส่งไฟล์ "เป็นรายตอน" ในรอบที่ 2 (ช่วงส่งไฟล์)
 *
 * ปกติรอบที่ 2 เปิดให้แก้เฉพาะตอนที่ Exam_Mode = central ตอนแบบอื่น (no_exam, online, self_arranged, other) ถูกล็อกทั้งหมด
 * ชีต Section_Edit_Open เป็นรายการยกเว้น (รูปแบบเดียวกับ Section_Exclusions): ตอนที่มีแถว Active=TRUE จะถูกนับว่าแก้ได้
 * ช่องที่อาจารย์แก้ได้ยังเป็นชุดเดิมของรอบที่ 2 (ไฟล์ อุปกรณ์ หมายเหตุ ฯลฯ) — วัน/เวลา/รูปแบบสอบยังถูกล็อก
 *
 * ต้องใช้คู่กับแพตช์ patch-section-edit-open.js ซึ่งแก้ fileRoundAllowsSection_ ใน App.gs ให้เรียก sectionEditOpenKeys_()
 * ไม่มีข้อมูลส่วนบุคคลในไฟล์นี้ (มีแต่ Section_Key)
 */
var SEO_ = {
  SHEET: 'Section_Edit_Open',
  HEADERS: ['Section_Key', 'Course_Code', 'Reason', 'Active', 'Added_By', 'Added_At', 'Removed_By', 'Removed_At']
};

/** Section_Key → true ของตอนที่เปิดให้แก้ (Active=TRUE และยังไม่มี Removed_At) อ่านสดทุกครั้ง ไม่ใช้แคช */
function sectionEditOpenKeys_() {
  var out = {};
  var rows = sheetRowsAsObjects_(getOrCreateTargetSheet_(SEO_.SHEET, SEO_.HEADERS));
  rows.forEach(function (row) {
    var active = row.Active === true || String(row.Active).toLowerCase() === 'true';
    var key = String(row.Section_Key || '').trim();
    if (active && key && !String(row.Removed_At || '').trim()) out[key] = true;
  });
  return out;
}

/** ดูรายการที่เปิดไว้ (ไม่แก้อะไร) */
function previewSectionEditOpen() {
  var keys = Object.keys(sectionEditOpenKeys_());
  var msg = 'ตอนที่เปิดให้แก้ในรอบที่ 2: ' + keys.length + ' ตอน' + (keys.length ? ' — ' + keys.join(', ') : '');
  console.log(msg);
  return msg;
}
