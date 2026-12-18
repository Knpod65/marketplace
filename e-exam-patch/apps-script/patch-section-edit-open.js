// ใช้: node patch-section-edit-open.js <โฟลเดอร์ที่มี App.gs>   (รันซ้ำได้ ไม่แก้ซ้ำ)
// แก้ fileRoundAllowsSection_ ใน App.gs ให้ยอมรับตอนที่อยู่ในชีต Section_Edit_Open (ดู SectionEditOpen.gs)
const fs = require('fs'), path = require('path');
const dir = process.argv[2] || '.', file = path.join(dir, 'App.gs');
const src = fs.readFileSync(file, 'utf8');
const MARK = 'sectionEditOpenKeys_()';
const OLD = "  if (automaticFilesOnly_(context)) {\n    return !!response && isCentralMode_(response.Exam_Mode, response.Exam_Format);\n  }";
const NEW = "  if (automaticFilesOnly_(context)) {\n" +
  "    if (!response) return false;\n" +
  "    // ตอนที่เจ้าหน้าที่เปิดให้แก้เป็นรายตอน (ชีต Section_Edit_Open) แก้ได้แม้ไม่ใช่ central\n" +
  "    if (sectionEditOpenKeys_()[String(response.Section_Key || '').trim()]) return true;\n" +
  "    return isCentralMode_(response.Exam_Mode, response.Exam_Format);\n" +
  "  }";
if (src.indexOf(MARK) !== -1) { console.log('แพตช์อยู่แล้ว ไม่ต้องทำซ้ำ'); process.exit(0); }
if (src.split(OLD).length !== 2) { console.error('ไม่พบข้อความเดิมที่จะแก้ (App.gs เปลี่ยนไปจากที่คาดไว้) — ไม่แก้อะไร'); process.exit(1); }
fs.writeFileSync(file + '.bak', src);
fs.writeFileSync(file, src.replace(OLD, NEW));
console.log('แก้ App.gs แล้ว (สำรองไว้ที่ App.gs.bak)');
