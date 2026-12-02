// สร้าง core-etl-bundle.gs จากไฟล์แยก: node central-core/build-bundle.js
const fs = require('fs'), path = require('path');
const head = '/**\n * core-etl-bundle.gs — รวม Schema + Transform + Build + Reconcile + Etl + Publish เป็นไฟล์เดียว สำหรับวางใน Apps Script (Code.gs)\n * สร้างจากไฟล์แยกในโฟลเดอร์นี้ ห้ามแก้ที่ไฟล์นี้ ให้แก้ไฟล์ต้นทางแล้วสร้างใหม่ด้วย: node central-core/build-bundle.js\n */\n';
const body = ['Schema', 'Transform', 'Build', 'Reconcile', 'Etl', 'Publish'].map(n => '\n// ═══════════ ' + n + '.gs ═══════════\n' + fs.readFileSync(path.join(__dirname, n + '.gs'), 'utf8')).join('');
fs.writeFileSync(path.join(__dirname, 'core-etl-bundle.gs'), head + body);
