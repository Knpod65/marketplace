# central-core — Phase 1: ชีต Core + ETL ซิงก์เงา

อ่านคู่กับ `docs/central-data-design.md` และ `docs/central-data-dictionary.md`

**Phase 1 ไม่แตะระบบจริง**: ETL อ่าน "e-EXAM Data (ETL snapshots)" อย่างเดียว เขียนเฉพาะไฟล์ `core_public` / `core_private` ใหม่ ยังไม่มีแอปไหนอ่าน Core

## ไฟล์
| ไฟล์ | หน้าที่ |
|---|---|
| `Schema.gs` | นิยามตาราง/คอลัมน์ Core (ต้องตรง dictionary) |
| `Transform.gs` | ฟังก์ชันล้วน: ULID, คีย์ตอน, กันสูตรแฝง, แปลงวัน/เวลา, `planUpsert` (+ การ์ดกันล้างข้อมูล) |
| `Build.gs` | แปลงแถวต้นทาง → แถว Core ตามตาราง |
| `Etl.gs` | ตัวขับซิงก์ (`syncCore`) + อะแดปเตอร์ Apps Script (`setupCoreSheets`, `dryRunShadowSync`, `runShadowSync`) |
| `core-etl-bundle.gs` | ไฟล์รวม 4 ไฟล์ข้างบน วางใน Apps Script ไฟล์เดียว (สร้างด้วย `node central-core/build-bundle.js`) |
| `test.js` | เทสต์ 17 เคส ข้อมูลสมมติ: `TZ=Asia/Bangkok node central-core/test.js` |

## วิธีติดตั้ง (ทำเอง ครั้งเดียว)
1. สร้างโปรเจกต์ Apps Script **ใหม่** (แยกจาก e-EXAM) แล้ววางเนื้อหา `core-etl-bundle.gs` ทั้งไฟล์ลงใน `Code.gs` (ไฟล์เดียวจบ)
2. Script Properties: `SRC_EXAM_ID` = ไฟล์ e-EXAM Data · ถ้ามีชีต Core ที่สร้างไว้แล้วให้ใส่ `CORE_PUBLIC_ID`, `CORE_PRIVATE_ID`
3. รัน `setupCoreSheets()` (สร้างชีต/หัวคอลัมน์/รูปแบบ ถ้าหัวไม่ตรงจะหยุด ไม่เขียนทับ)
4. รัน `dryRunShadowSync()` ดูรายงานใน Logs (ไม่เขียนอะไร) → รัน `runShadowSync()`
5. รันซ้ำได้ ผลต้องเท่าเดิม (idempotent)

## ขอบเขต Phase 1
ซิงก์: terms, exam_rounds, courses, sections, persons, students, enrollments, section_instructors, exam_schedules + import_batches/audit_logs
ยังไม่ซิงก์: rooms, exam_seat_assignments, instructor_aliases, app_roles (ชีตสร้างไว้เปล่า)

## เกณฑ์ผ่าน Phase 1 (ก่อนไป Phase 2 reconcile)
- ซิงก์ซ้ำชุดเดิม ไม่มีแถว inserted/updated/removed
- หัวคอลัมน์ต้นทางไม่ drift (ETL หยุดและบอกคอลัมน์ที่ขาด)
- `rejected` อธิบายได้ทุกแถว

## ติดตั้งด้วย clasp (ทางเลือก แทนการวางโค้ดเอง) — ใช้ใน Codespaces / VS Code terminal ได้
ทำครั้งเดียว ในโฟลเดอร์ `central-core/` (ไฟล์ `appsscript.json` และ `.claspignore` เตรียมไว้แล้ว: ส่งขึ้นเฉพาะ 4 ไฟล์ `.gs`, **ไม่ส่งไฟล์ bundle** เพราะจะประกาศตัวแปรซ้ำ)
1. เปิด https://script.google.com/home/usersettings แล้วเปิด **Google Apps Script API**
2. `npm i -g @google/clasp`
3. `clasp login --no-localhost` (เปิดลิงก์ในเบราว์เซอร์ที่ล็อกอิน Google ของคุณ แล้ววางโค้ดที่ได้กลับใน terminal) — ทำใน terminal ของคุณเอง ไม่ต้องส่งรหัสให้ใคร
4. `clasp create --type standalone --title core-etl --rootDir .`
5. `clasp push`
6. `clasp open` แล้วตั้ง Script Properties (`SRC_EXAM_ID`, `CORE_PUBLIC_ID`, `CORE_PRIVATE_ID`) และรัน `setupCoreSheets` → `dryRunShadowSync`
อย่า commit ไฟล์ `.clasp.json` และ `~/.clasprc.json` (มี ID โปรเจกต์/โทเคน)
