// สร้างไฟล์เดียวสำหรับวางใน Apps Script: node build-email-bundle.js  → apps-script/EmailReminder.gs
// รวมไฟล์ต้นทางเป็นไฟล์เดียวต่อชุด; รวม backend-common.gs + backend-sibling-answers.gs (ไลบรารีล้วน) + backend-reminder-email.gs และตรวจว่าชื่อระดับบนสุดทุกตัวไม่ชนกับโค้ดเดิม
const fs = require('fs'), path = require('path');
const BUNDLES = [
  { out: 'EmailReminder.gs', files: ['backend-common.gs', 'backend-sibling-answers.gs', 'backend-reminder-email.gs'], note: '' },
  { out: 'StaffTools.gs', files: ['backend-autofill.gs', 'backend-staff-entry.gs', 'backend-roster-sync.gs'], note: ' ต้องวางหลัง EmailReminder.gs (ใช้ฟังก์ชันร่วมจากไฟล์นั้น)' }
];
const seenAll = {};
for (const B of BUNDLES) {
const FILES = B.files;
const ALLOWED = /^(eexam[A-Za-z_]*|EEXAM|sib[A-Za-z_]*|SIB|SIB_SCHED_|rem[A-Za-z_]*|REM|REM_[A-Z_]+|setupReminderSettings|previewReminders|sendReminderTestToMe|sendRemindersToAll|af[A-Za-z_]*|AF|stf[A-Za-z_]*|STF|previewAutoFill|applyAutoFillFromSiblings|undoAutoFillFromSiblings|previewStaffEntries|applyStaffEntries|undoStaffEntries|rsy[A-Za-z_]*|RSY|previewRosterSync|applyRosterSync|undoRosterSync)$/;
let out = '/**\n * e-EXAM — ' + B.out + ' (ไฟล์เดียว วางเป็นไฟล์ใหม่ในโปรเจกต์ Apps Script)' + B.note + '\n * สร้างอัตโนมัติด้วย build-email-bundle.js จาก: ' + FILES.join(', ') + '\n * ห้ามแก้ไฟล์นี้ตรง ๆ — แก้ที่ไฟล์ต้นทางแล้วสร้างใหม่\n * ชื่อระดับบนสุดทุกตัวขึ้นต้นด้วย eexam / sib / rem (หรือเป็นฟังก์ชันที่กดรัน) จึงไม่ชนกับโค้ดเดิมของโปรเจกต์\n */\n';
const names = [];
for (const f of FILES) {
  const src = fs.readFileSync(path.join(__dirname, f), 'utf8');
  for (const m of src.matchAll(/^(?:function\s+([A-Za-z0-9_$]+)|var\s+([A-Za-z0-9_$]+))/gm)) names.push([f, m[1] || m[2]]);
  out += '\n// ======================================================================\n// ' + f + '\n// ======================================================================\n' + src.trimEnd() + '\n';
}
const bad = names.filter(([, n]) => !ALLOWED.test(n));
if (bad.length) { console.error('ชื่อที่อาจชนกับโค้ดเดิม:', bad.map(b => b.join(':')).join(', ')); process.exit(1); }
for (const [f, n] of names) { if (seenAll[n] && seenAll[n] !== f) { console.error('ชื่อซ้ำข้ามไฟล์:', n); process.exit(1); } seenAll[n] = f; }
fs.mkdirSync(path.join(__dirname, 'apps-script'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'apps-script', B.out), out);
console.log('สร้าง apps-script/' + B.out + ' แล้ว: ' + out.split('\n').length + ' บรรทัด, ชื่อระดับบนสุด ' + names.length + ' ตัว ผ่านการตรวจชื่อ');
}
