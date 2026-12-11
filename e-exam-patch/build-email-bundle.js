// สร้างไฟล์เดียวสำหรับวางใน Apps Script: node build-email-bundle.js  → apps-script/EmailReminder.gs
// รวม backend-common.gs + backend-sibling-answers.gs (ไลบรารีล้วน) + backend-reminder-email.gs และตรวจว่าชื่อระดับบนสุดทุกตัวไม่ชนกับโค้ดเดิม
const fs = require('fs'), path = require('path');
const FILES = ['backend-common.gs', 'backend-sibling-answers.gs', 'backend-reminder-email.gs'];
const ALLOWED = /^(eexam[A-Za-z_]*|EEXAM|sib[A-Za-z_]*|SIB|SIB_SCHED_|rem[A-Za-z_]*|REM|REM_[A-Z_]+|setupReminderSettings|previewReminders|sendReminderTestToMe|sendRemindersToAll)$/;
let out = '/**\n * e-EXAM — อีเมลสรุป/เตือนอาจารย์ (ไฟล์เดียว วางเป็นไฟล์ใหม่ในโปรเจกต์ Apps Script เช่น EmailReminder.gs)\n * สร้างอัตโนมัติด้วย build-email-bundle.js จาก: ' + FILES.join(', ') + '\n * ห้ามแก้ไฟล์นี้ตรง ๆ — แก้ที่ไฟล์ต้นทางแล้วสร้างใหม่\n * ชื่อระดับบนสุดทุกตัวขึ้นต้นด้วย eexam / sib / rem (หรือเป็นฟังก์ชันที่กดรัน) จึงไม่ชนกับโค้ดเดิมของโปรเจกต์\n */\n';
const names = [];
for (const f of FILES) {
  const src = fs.readFileSync(path.join(__dirname, f), 'utf8');
  for (const m of src.matchAll(/^(?:function\s+([A-Za-z0-9_$]+)|var\s+([A-Za-z0-9_$]+))/gm)) names.push([f, m[1] || m[2]]);
  out += '\n// ======================================================================\n// ' + f + '\n// ======================================================================\n' + src.trimEnd() + '\n';
}
const bad = names.filter(([, n]) => !ALLOWED.test(n));
if (bad.length) { console.error('ชื่อที่อาจชนกับโค้ดเดิม:', bad.map(b => b.join(':')).join(', ')); process.exit(1); }
const seen = {}; for (const [f, n] of names) { if (seen[n] && seen[n] !== f) { console.error('ชื่อซ้ำข้ามไฟล์:', n); process.exit(1); } seen[n] = f; }
fs.mkdirSync(path.join(__dirname, 'apps-script'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'apps-script', 'EmailReminder.gs'), out);
console.log('สร้าง apps-script/EmailReminder.gs แล้ว: ' + out.split('\n').length + ' บรรทัด, ชื่อระดับบนสุด ' + names.length + ' ตัว ผ่านการตรวจชื่อ');
