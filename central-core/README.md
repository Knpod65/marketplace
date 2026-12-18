# central-core — Phase 1: ชีต Core + ETL ซิงก์เงา

อ่านคู่กับ `docs/central-data-design.md` และ `docs/central-data-dictionary.md`

**Phase 1 ไม่แตะระบบจริง**: ETL อ่าน "e-EXAM Data (ETL snapshots)" อย่างเดียว เขียนเฉพาะไฟล์ `core_public` / `core_private` ใหม่ ยังไม่มีแอปไหนอ่าน Core

## ไฟล์
| ไฟล์ | หน้าที่ |
|---|---|
| `Schema.gs` | นิยามตาราง/คอลัมน์ Core (ต้องตรง dictionary) |
| `Transform.gs` | ฟังก์ชันล้วน: ULID, คีย์ตอน, กันสูตรแฝง, แปลงวัน/เวลา, `planUpsert` (+ การ์ดกันล้างข้อมูล) |
| `Build.gs` | แปลงแถวต้นทาง → แถว Core ตามตาราง |
| `Reconcile.gs` | Phase 2: `reconcileCore` (ฟังก์ชันล้วน) ตรวจเทียบ Core กับต้นทางจาก "ข้อความที่แสดงในชีต" |
| `Etl.gs` | ตัวขับซิงก์ (`syncCore`) + อะแดปเตอร์ Apps Script (`setupCoreSheets`, `dryRunShadowSync`, `runShadowSync`) |
| `core-etl-bundle.gs` | ไฟล์รวม 4 ไฟล์ข้างบน วางใน Apps Script ไฟล์เดียว (สร้างด้วย `node central-core/build-bundle.js`) |
| `test.js` | เทสต์ 29 เคส ข้อมูลสมมติ: `TZ=Asia/Bangkok node central-core/test.js` |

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

## Phase 2.5 — ห้องและที่นั่ง (จาก PUB_Search)
เพิ่ม Script Property **`SRC_PUB_ID`** = ไฟล์ PUB_Search (ถ้าไม่ตั้ง ETL ข้ามขั้นนี้) แล้วรัน `runShadowSync()` → `rooms` + `exam_seat_assignments`
- ที่นั่งผูกกับตารางสอบด้วย (รอบ, รหัสวิชา, ตอน) PUB ไม่มี lab: ถ้าตรงหลาย lab ใช้วัน-เวลาช่วยตัดสิน ถ้ายังกำกวมจะปฏิเสธ (ไม่เดา) และรายงานเป็นจำนวนแถวต่อรายวิชา-ตอน
- `rooms` จาก PUB มีแค่รหัส/ชื่อ (ห้องคณะอื่นที่มี `(คณะ…)` ต่อท้ายถูกทำเครื่องหมาย `is_borrowed`) ความจุ/ตึกจะมาจาก changePeriod ทีหลัง
- `runReconcile()` เพิ่มการเทียบกับ PUB: ห้องตรงกัน, ที่นั่งที่เข้า Core ไม่ได้, และ **วัน-เวลาที่นั่ง (ที่ประกาศ) ตรงกับตารางสอบทางการหรือไม่**

## ตรวจครบในครั้งเดียว
รัน **`runAllChecks()`** = ซิงก์ รอบ 1 → ซิงก์ รอบ 2 (ต้องไม่มีการเปลี่ยนแปลง) → `runReconcile` (ประมาณ 2–3 นาที) บันทึกสั้นพอคัดลอกส่งได้

## Phase 3a — มุมมอง `v_exam_seat_public` (ยังไม่แตะระบบจริง)
`runShadowSync` สร้างชีต `v_exam_seat_public` ใน `core_private` ใหม่ทั้งชีตทุกครั้ง คอลัมน์/รูปแบบเหมือน `PUB_Search.exam_seat_public` ทุกตัว (12 คอลัมน์) แล้ว `runReconcile` เทียบกับ PUB ทุกคอลัมน์
**เกณฑ์ก่อนสลับหน้าค้นหาให้อ่านจากมุมมองนี้ (Phase 3b):** ข้อ "v_exam_seat_public เหมือน PUB ทุกคอลัมน์" = PASS
(ชีตมีชื่อ+รหัสนักศึกษา: สิทธิ์เท่า core_private)

## Phase 2 — ตรวจเทียบ (อ่านอย่างเดียว)
รัน `runReconcile()` ใน editor แล้วดู Execution log: สรุป PASS/FAIL/WATCH ต่อหัวข้อ (ตอน, นักศึกษา, ลงทะเบียน, บุคลากร, ผู้สอน, รอบสอบ, ตารางสอบ, ความสมบูรณ์ของ Core)
- เทียบกับ **ค่าที่แสดงในชีตต้นทาง** (getDisplayValues) ไม่ใช่ค่าที่ ETL แปลง จึงจับบั๊กอย่างวันสอบเลื่อน 1 วันได้
- รายงานมีเฉพาะจำนวนและรหัสวิชา/ตอน ไม่มีชื่อ อีเมล หรือรหัสนักศึกษา
- เกณฑ์ผ่าน: FAIL = 0 · WATCH ต้องอธิบายได้ (เช่น ผู้สอนที่จับคู่ไม่ได้, จำนวนนักศึกษาของตอนไม่ตรงจำนวนลงทะเบียนในต้นทางเอง)
- ใช้ clasp: ไฟล์ที่ส่งขึ้นเพิ่ม `Reconcile.gs` (อยู่ใน `.claspignore` แล้ว)

## ติดตั้งด้วย clasp (ทางเลือก แทนการวางโค้ดเอง) — ใช้ใน Codespaces / VS Code terminal ได้
ทำครั้งเดียว ในโฟลเดอร์ `central-core/` (ไฟล์ `appsscript.json` และ `.claspignore` เตรียมไว้แล้ว: ส่งขึ้นเฉพาะ 4 ไฟล์ `.gs`, **ไม่ส่งไฟล์ bundle** เพราะจะประกาศตัวแปรซ้ำ)
1. เปิด https://script.google.com/home/usersettings แล้วเปิด **Google Apps Script API**
2. `npm i -g @google/clasp`
3. `clasp login --no-localhost` (เปิดลิงก์ในเบราว์เซอร์ที่ล็อกอิน Google ของคุณ แล้ววางโค้ดที่ได้กลับใน terminal) — ทำใน terminal ของคุณเอง ไม่ต้องส่งรหัสให้ใคร
4. `clasp create --type standalone --title core-etl --rootDir .`
5. `clasp push`
6. `clasp open` แล้วตั้ง Script Properties (`SRC_EXAM_ID`, `CORE_PUBLIC_ID`, `CORE_PRIVATE_ID`) และรัน `setupCoreSheets` → `dryRunShadowSync`
อย่า commit ไฟล์ `.clasp.json` และ `~/.clasprc.json` (มี ID โปรเจกต์/โทเคน)

## Phase 3b-1: ตัวเผยแพร่ (dry-run เท่านั้น)

`Publish.gs` เตรียมแถวสำหรับ `PUB_Search.exam_seat_public` จาก `v_exam_seat_public` (ตรวจแถวซ้ำ/ขาดข้อมูล, guard แถวหายเกิน 50%, รายงานแถวเพิ่ม/เปลี่ยน/หาย โดยไม่มีข้อมูลส่วนบุคคลใน log)

- `dryRunPublishPub()` เขียนลง **สำเนา** ของ PUB เท่านั้น ไม่แตะไฟล์ PUB จริง
- Script Properties ที่ต้องตั้ง: `PUB_COPY_ID` (สำเนา ต้องไม่ใช่ `SRC_PUB_ID`), `PUB_ROUND_LABEL` (เช่น `กลางภาค 2/2569`)
- การเขียน PUB จริง (3b-5) ยังไม่มี ต้องอนุมัติแยก ดู `docs/central-data-phase3b-plan.md`
- หลังแก้ ต้องรัน `node central-core/build-bundle.js` แล้ว `clasp push` ตามเดิม

## Phase 5 เตรียมไว้: DDL ของ MySQL

`node central-core/gen-mysql.js` สร้าง `docs/central-data-mysql.sql` จาก data dictionary (16 ตาราง, PK/UNIQUE/FK/CHECK ของ enum, ENGINE InnoDB utf8mb4) ไม่มีข้อมูลจริง ใช้เป็นต้นแบบ Laravel migration ได้ เทสต์ตรวจว่าทุกคอลัมน์ใน `Schema.gs` มีใน DDL
ยังไม่ได้ลองรันบน MySQL จริง ตรวจไวยากรณ์ด้วยตัวแยก SQL เท่านั้น และยังไม่ตัดสินใจ ULID กับ auto-increment (ตอนนี้ใช้ `CHAR(26)` ตามเอกสารออกแบบ)
