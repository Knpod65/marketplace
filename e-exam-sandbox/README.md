# e-EXAM SANDBOX — ทดลองเป็นแอดมิน/อาจารย์ โดยไม่แตะระบบจริง

สำเนาแยกของ e-EXAM ที่มี **ชีตข้อมูลใหม่เปล่าของตัวเอง** + ข้อมูลสมมติ (วิชา `TEST…`, นักศึกษา `T…`) ใช้กรอกฟอร์ม/ลองกดทุกอย่างได้ ไม่กระทบอาจารย์จริง รายงาน Core หรือ changePeriod

## ข้อควรระวัง (สำคัญ)
- **ห้ามรัน clasp ในโฟลเดอร์ที่มี `.clasp.json` ของ e-EXAM จริง** (scriptId ขึ้นต้น `1149ETc…`) — จะทับของจริง ขั้นตอนข้างล่างลบไฟล์นี้และตรวจซ้ำก่อน push
- ใน sandbox **อย่ากดปุ่ม "ซิงก์ข้อมูล"** ของแอดมิน (โค้ดอ่านจาก e-Overloadpay จริง จะดึงข้อมูลบุคคลจริงมาลงชีต sandbox)
- เข้าสู่ระบบด้วยรหัส OTP ทางอีเมล: ใช้ได้เฉพาะอีเมลที่คุณเปิดกล่องจดหมายได้เอง

## ขั้นตอน (ประมาณ 15 นาที) ใช้ `--user core` (บัญชี pungpoundpound)
1. ดึงโค้ด e-EXAM จริงมาเป็นสำเนา (อ่านอย่างเดียว):
   ```
   mkdir -p ~/eexam-sandbox && cd ~/eexam-sandbox
   clasp clone 1149ETcf_X68FfDiYJpZLXAFnThRB3FJ6z1ZSEz1UstA7EEYj6Y7HLE7g --user core
   rm .clasp.json
   ```
2. สร้างโปรเจกต์ **ใหม่** แล้วตรวจว่าไม่ใช่ของจริง:
   ```
   clasp create --type standalone --title "e-EXAM SANDBOX" --rootDir . --user core
   cat .clasp.json     # scriptId ต้องไม่ใช่ 1149ETcf_X68FfDiYJpZLXAFnThRB3FJ6z1ZSEz1UstA7EEYj6Y7HLE7g
   ```
   ถ้าถามเรื่อง manifest ให้ **ไม่เขียนทับ** (ใช้ของที่ clone มา: มี `webapp` ตั้งค่าไว้แล้ว)
3. คัดลอก `SeedSandbox.gs` จากโฟลเดอร์นี้ (ใน repo) ไปไว้ข้างไฟล์ที่ clone แล้ว `clasp push --user core` และ `clasp open-script --user core`
4. ใน editor ตั้ง Script Properties: `SANDBOX_MODE=true`, `SANDBOX_ADMIN_EMAIL=<อีเมลของคุณ>`, `SANDBOX_TEACHER_EMAIL=<อีเมลของคุณอีกอัน หรือเว้นให้ใช้อันเดียวกับแอดมิน>`
5. รัน `seedSandbox` (ครั้งแรกกดอนุญาตสิทธิ์) — จะสร้างชีตข้อมูล sandbox ใหม่ + ผู้ใช้ + รอบสอบ `2/2569-MID` + 4 วิชา-ตอนสมมติ + นักศึกษา 12 คน ดูผลใน Execution log
6. Deploy → New deployment → Web app (Execute as: Me, Who has access: Anyone) แล้วเปิดลิงก์ `/exec` เข้าสู่ระบบด้วยอีเมลที่ตั้งไว้ (รับ OTP ทางอีเมล)

## ที่ลองได้
- แอดมิน: เปิด/ปิดรอบ ตั้งวันที่ปิดรับ ดูรายอาจารย์ที่ส่ง/ยังไม่ส่ง และ **โหมดสวมดูหน้าอาจารย์ (อ่านอย่างเดียว)**
- อาจารย์: เลือกวัน/รูปแบบการสอบ แนบไฟล์หรือเลือกส่งภายหลัง กดยืนยัน (TEST101 มีตารางสอบทางการ, TEST202/TEST303 ยังไม่มี → ลองเลือกวันเอง)
- ลองเปลี่ยนวันปิดรับให้ผ่านไปแล้ว เพื่อดูตอนรอบส่งไฟล์ (Phase 2) และหลังปิดรอบ

## เก็บกวาด
ลบโปรเจกต์ sandbox + ไฟล์ข้อมูล sandbox ใน Drive ได้ทุกเมื่อ ไม่มีผลกับของจริง
