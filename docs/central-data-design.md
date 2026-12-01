# ออกแบบข้อมูลกลาง (Central Data) — schema + แผนย้าย

สถานะ: **ร่างรออนุมัติ** · วันที่ 1 ธ.ค. 2569 · ยังไม่แตะระบบจริง
ข้อห้าม: เอกสารนี้ใช้ชื่อคอลัมน์และข้อมูลสมมติเท่านั้น ไม่มีชื่อ อีเมล รหัสนักศึกษา หรือ ID ของสเปรดชีตจริง

## 1. เป้าหมาย

1. ให้ทุกระบบอ่าน "ข้อเท็จจริงชุดเดียวกัน" (ภาค/รอบสอบ, วิชา-ตอน, บุคลากร, นักศึกษาที่ลงทะเบียน, ตารางสอบ-ห้อง)
2. ใช้ได้ **ตอนนี้บน Google Sheets** และย้ายขึ้น **Laravel + MySQL** ได้โดยไม่ต้องออกแบบใหม่
3. เลิกการคัดลอกข้อมูลซ้ำหลายที่ และเลิกจับคู่ด้วยตำแหน่งคอลัมน์หรือข้อความภาษาไทย

ไม่อยู่ในขอบเขตรอบนี้: สร้างชีตจริง, เขียนสคริปต์ซิงก์, แก้ e-EXAM / changePeriod / seachingEexam / ReportExam

## 2. ระบบเดิมและปัญหาที่ต้องแก้

| ระบบ | อ่านจาก | เขียนอะไร |
|---|---|---|
| e-Overloadpay (ต้นทาง) | — | ภาค, วิชา-ตอน, ผู้สอน, นักศึกษา, Contacts |
| e-EXAM | e-Overloadpay | คำตอบอาจารย์, ตารางสอบทางการ, ไฟล์ข้อสอบ, Users |
| changePeriod (exchangeExam) | e-EXAM Data + e-Overloadpay | รอบ, วิชา-ตอนที่เข้าระบบเวร, เวร, คำขอแลก, ห้อง |
| seachingEexam | ไฟล์ CSV / PUB_Search | รายชื่อ-ห้อง-เวลาสอบของนักศึกษา (เพื่อค้นหา) |
| ReportExam | seachingEexam หรือ PUB_Search | กรรมการ, รายงานผลรายห้อง, รายชื่อพิเศษ |

ปัญหา (ยืนยันจากโค้ด):

- **Contacts ซ้ำ 3 ที่** ซิงก์แยกกัน
- **คีย์วิชา-ตอนไม่ตรงกัน**: `Course_Code+Sec+Lab` / `Section_Key` / ข้อความ "วิชา-ตอน"
- **รายชื่อนักศึกษาซ้ำ 3 สำเนา**: `Students_Import`, `ชีต1`, `exam_seat_public`
- **ชื่อคอลัมน์ไทยปนอังกฤษ** และลำดับคอลัมน์จริงเคยเลื่อนจาก schema ในโค้ด
- **ค่าคงที่ฝังในโค้ด** (ID ชีต, อีเมลผู้ดูแล, อีเมลผู้ส่ง) ควรย้ายไป Script Properties / `.env` ก่อนขึ้นเซิร์ฟเวอร์
- เวลาเคยถูกเก็บเป็นข้อความ ISO แล้วเพี้ยน 7 ชั่วโมง/ผิดวัน

## 3. สถาปัตยกรรม 3 ชั้น

```
Raw (ต้นทาง ห้ามแก้)        Core (ข้อมูลกลาง)              Serving (ของแต่ละแอป)
e-Overloadpay  ──ETL──►   terms, exam_rounds,    ──อ่าน──►  e-EXAM: exam_responses, exam_materials
CSV นำเข้า     ──ETL──►   persons, students,                  changePeriod: duties, swaps, room_slots
                          courses, sections,                  ReportExam: room_reports, special_students
                          section_instructors,                seachingEexam: view ค้นหา (อ่านอย่างเดียว)
                          enrollments, rooms,
                          exam_schedules,
                          exam_seat_assignments
```

กฎ:
- Core เขียนโดย ETL เท่านั้น (แอปอ่านอย่างเดียว) ยกเว้นตารางที่ระบุว่า "แอดมินแก้ได้"
- Serving อ้าง Core ด้วย `*_id` เท่านั้น ไม่เก็บสำเนาชื่อ/จำนวนนักศึกษา (เก็บ snapshot ได้เฉพาะที่ตั้งใจ "ตรึง" เช่น จำนวนนักศึกษาตอนล็อกเวร ซึ่ง changePeriod ใช้นโยบาย FROZEN อยู่แล้ว)
- ทุกแถวใน Core ระบุแหล่งที่มา: `source_system`, `import_batch_id`

## 4. กติกาการตั้งชื่อ (ให้ Laravel รับได้ตรงๆ)

| เรื่อง | กติกา | เหตุผล |
|---|---|---|
| ชื่อตาราง/คอลัมน์ | `snake_case` อังกฤษล้วน, ตารางเป็นพหูพจน์ | ตรง convention ของ Eloquent |
| PK | `id` ชนิด **ULID** (ข้อความ 26 ตัว) | สร้างได้ทั้งใน Apps Script และ Laravel (`HasUlids`) ไม่ชนกันข้ามระบบ |
| คีย์ธรรมชาติ | เป็น `UNIQUE` ที่เขียนไว้ชัด (ดูแต่ละตาราง) | ใช้ upsert ใน ETL |
| เวลา | `*_at` เก็บเป็น UTC, ชีตแสดงเวลาไทยด้วย number format | ตรง `timestamps()` และเลี่ยงบั๊ก ISO |
| วัน/เวลาแยก | `*_date` เป็น DATE, `*_time` เป็น TIME `HH:mm` | ตรงกับที่ e-EXAM ใช้อยู่ |
| ลบ | `deleted_at` (soft delete) ไม่ลบจริง | ตรง `SoftDeletes` และมาตรฐาน TA-Connect ข้อ 5 |
| บูลีน | `is_*` ชีตใช้ `TRUE/FALSE`, MySQL ใช้ `TINYINT(1)` | |
| enum | เก็บเป็นข้อความ + ตารางค่าที่อนุญาตใน data dictionary | แก้ง่ายกว่า MySQL ENUM |
| ข้อความ | ก่อนเขียนชีตต้องกัน formula injection (`= + - @`) | มี `neutralizeFormula_` ใน e-EXAM แล้ว ใช้ต่อ |
| ภาษาไทย | utf8mb4 / `utf8mb4_unicode_ci` | |

## 5. ตารางใน Core

ตัวย่อ: 🔑 = PK/unique · ➡ = FK

### 5.1 ER diagram

```mermaid
erDiagram
  terms ||--o{ exam_rounds : has
  terms ||--o{ sections : has
  courses ||--o{ sections : has
  sections ||--o{ section_instructors : taught_by
  persons ||--o{ section_instructors : teaches
  sections ||--o{ enrollments : has
  students ||--o{ enrollments : enrolls
  exam_rounds ||--o{ exam_schedules : schedules
  sections ||--o{ exam_schedules : examined
  exam_schedules ||--o{ exam_seat_assignments : seats
  students ||--o{ exam_seat_assignments : seated
  rooms ||--o{ exam_seat_assignments : in
  import_batches ||--o{ sections : loaded_by
```

### 5.2 รายตาราง

**terms** — ภาคการศึกษา
`id`🔑, `academic_year` (พ.ศ.), `semester` (1/2/3), `starts_on`, `ends_on`, `status`, timestamps · UNIQUE(`academic_year`,`semester`)
มาจาก: Academic_Terms (e-EXAM), Sessions.Semester/Academic_Year (e-Overloadpay)

**exam_rounds** — รอบสอบ (กลางภาค/ปลายภาค)
`id`🔑, `term_id`➡, `code` (เช่น `2569-1-FINAL`), `round_type` (MID/FINAL/…), `name`, `open_at`, `close_at`, `files_close_at`, `phase`, `status`, timestamps · UNIQUE(`code`)
มาจาก: Exam_Sessions (e-EXAM), Sessions (changePeriod) — คอลัมน์ `phase`/`*_close_at` ย้ายมาจากตั้งค่าช่วงรับข้อมูลที่ PR #1 ทำไว้
หมายเหตุ: เวรของ changePeriod มี status ของตัวเอง (Setup→…→Closed) ให้อยู่ใน Serving ไม่ปนกับ status นี้

**persons** — บุคลากร (แทน Contacts + Users ที่ซ้ำ)
`id`🔑, `email` (UNIQUE, ตัวพิมพ์เล็ก), `display_name`, `unit`, `mobile`, `person_type` (faculty/support), `is_active`, `source_system`, timestamps, `deleted_at`
สิทธิ์ใช้งานของแต่ละแอป (role: admin/teacher ฯลฯ) **ไม่อยู่ใน persons** → ตาราง `app_roles` (5.3) เพื่อให้คนเดียวมีบทบาทต่างกันในแต่ละแอป

**students** — นักศึกษา (ข้อมูลส่วนบุคคล แยกตารางเพื่อคุมสิทธิ์)
`id`🔑, `student_code` (UNIQUE), `full_name`, `short_name`, `major`, timestamps, `deleted_at`

**courses** — รายวิชา
`id`🔑, `course_code` (UNIQUE), `title_th`, `title_en`, `credits`, `course_tag`, timestamps

**sections** — วิชา-ตอน ต่อภาค (ศูนย์กลางของทุกการเชื่อม)
`id`🔑, `term_id`➡, `course_id`➡, `sec`, `lab`, `course_type`, `student_count`, `section_key` (ข้อความมาตรฐาน), `is_manual`, `is_excluded`, `exclusion_reason`, `import_batch_id`➡, timestamps, `deleted_at`
UNIQUE(`term_id`,`course_id`,`sec`,`lab`) · `section_key` = `{academic_year}-{semester}:{course_code}:{sec}:{lab}` (สร้างอัตโนมัติ ใช้เป็นคีย์สื่อสารระหว่างชีต ส่วน MySQL ใช้ `id`)
มาจาก: Courses_Import + Manual_Sections + Section_Exclusions (e-EXAM), Sections (changePeriod)

**section_instructors** — ผู้สอนต่อตอน
`id`🔑, `section_id`➡, `person_id`➡ (NULL ได้ถ้าจับคู่ไม่ได้), `raw_name`, `role` (lecturer/co), `teach_fraction`, `match_method`, timestamps · UNIQUE(`section_id`,`person_id`,`role`)
มาจาก: Registrations_Import + Unmatched_Instructors + Instructor_Aliases
(ตาราง `instructor_aliases` อยู่ใน Core ด้วย: `alias_name`, `person_id`)

**enrollments** — นักศึกษา × ตอน
`id`🔑, `section_id`➡, `student_id`➡, `registration_type`, `import_batch_id`➡, timestamps, `deleted_at` · UNIQUE(`section_id`,`student_id`)
มาจาก: Students_Import (e-EXAM)

**rooms** — ห้อง
`id`🔑, `room_code` (UNIQUE), `name`, `building`, `floor`, `zone`, `capacity`, `is_active`, timestamps
มาจาก: Rooms (changePeriod), ข้อความห้องใน ReportExam/seachingEexam

**exam_schedules** — ตารางสอบทางการ (ตอน × รอบ)
`id`🔑, `exam_round_id`➡, `section_id`➡, `exam_date`, `start_time`, `end_time`, `exam_mode` (onsite/online), `is_central`, `status`, `locked_by_person_id`➡, `locked_at`, timestamps · UNIQUE(`exam_round_id`,`section_id`)
มาจาก: Schedules (e-EXAM), Sections.Exam_Date/Period (changePeriod)

**exam_seat_assignments** — นักศึกษา × ห้อง × เวลา (แหล่งเดียวของหน้าค้นหา)
`id`🔑, `exam_schedule_id`➡, `student_id`➡, `room_id`➡, `seat_no` (ถ้ามี), timestamps · UNIQUE(`exam_schedule_id`,`student_id`)
มาจาก: `ชีต1` / `exam_seat_public` (7 คอลัมน์: รหัส, ชื่อ, วิชา, ตอน, วัน, เวลา, ห้อง) — คอลัมน์ที่ซ้ำกับตารางอื่นถูกแยกออก

### 5.3 ตารางระบบ (Core)

- **app_roles**: `id`, `person_id`➡, `app` (e_exam/exchange/report), `role`, `is_active`, `valid_from`, `valid_to`
- **import_batches**: `id`, `source_system`, `target_table`, `started_at`, `finished_at`, `rows_read`, `rows_written`, `rows_rejected`, `status`, `note`
- **audit_logs**: `id`, `actor_person_id`➡, `action`, `entity_table`, `entity_id`, `old_value` (JSON), `new_value` (JSON), `reason`, `created_at` (append-only)
- **config**: `key`, `value`, `description`, timestamps (ค่าตั้งต้นต่อแอป; **ห้ามเก็บรหัสผ่าน/โทเคน**)

### 5.4 ที่อยู่ใน Serving (ไม่ย้ายเข้า Core)

| แอป | ตาราง (ชื่อใหม่ ← เดิม) | อ้าง Core ผ่าน |
|---|---|---|
| e-EXAM | `exam_responses` ← Exam_Responses · `exam_materials` ← Exam_Materials · `notifications` · `auth_sessions` | `section_id`, `person_id`, `exam_round_id` |
| changePeriod | `duties`, `duty_events`, `swap_requests`, `swap_offers`, `locked_snapshots`, `stack_baselines`, `room_openers`, `external_invigilators`… | `section_id`, `person_id`, `room_id`, `exam_schedule_id` |
| ReportExam | `room_reports` ← รายงาน · `special_students` ← รายชื่อพิเศษ · `invigilator_assignments` ← กรรมการ | `exam_schedule_id`, `room_id`, `person_id`, `student_id` |
| seachingEexam | ไม่มีตารางของตัวเอง ใช้ view `v_exam_seat_public` (อ่านอย่างเดียว) | — |

## 6. ใช้บน Google Sheets ตอนนี้ — กติกาของ "ชีต Core"

- ชีตชื่อเดียวกับตาราง หัวคอลัมน์ตรง schema ทุกตัวอักษร และ ETL **ตรวจหัวคอลัมน์ทุกครั้ง** (แบบที่ e-EXAM ทำกับ e-Overloadpay) ไม่อ่านตามตำแหน่ง
- ไฟล์แยก: `core_public` (ไม่มีข้อมูลบุคคล: terms, rounds, courses, sections, rooms, exam_schedules) กับ `core_private` (persons, students, enrollments, exam_seat_assignments, app_roles)
- ชีตหน้าค้นหาสาธารณะ (PUB) เป็นสำเนาจำกัดคอลัมน์ที่ ETL สร้างจาก Core ไม่ใช่ตัวจริง
- ETL เขียนเป็นชุด (batch) ด้วย LockService, soft delete, Audit_Log, กัน formula injection — ตามมาตรฐาน TA-Connect ข้อ 5
- อ่านข้ามไฟล์ด้วย `SpreadsheetApp.openById` ต้องเก็บ ID ใน Script Properties ไม่ฝังโค้ด

## 7. ย้ายขึ้น Laravel + MySQL

- แต่ละตารางใน §5 = 1 migration, 1 model; ชนิดข้อมูล: ULID→`char(26)` (`$table->ulid('id')->primary()`), เวลา→`timestamp` (UTC, `config/app.timezone = UTC`, แสดงผลเป็น `Asia/Bangkok`)
- `deleted_at` → `softDeletes()`, `created_at/updated_at` → `timestamps()`
- UNIQUE ที่ระบุใน §5.2 = unique index; FK ทุกตัวมี index
- `audit_logs.old_value/new_value` → `json`
- ชั้นอ่านของแอปเดิมเรียก API แทนอ่านชีต: `GET /api/v1/sections?term=…`, `/exam-schedules`, `/seat-search?student_code=…` (รูปข้อมูลตรงกับคอลัมน์ Core จึงสลับได้ด้วย flag เดียวเหมือน LEGACY/PUB ที่มีอยู่)
- ล็อกอิน: ใช้ `persons.email` + `app_roles` (CMU/Google OAuth ตามที่หน่วยงานอนุญาต) แทนการส่ง OTP ทางอีเมลของ e-EXAM/ReportExam เมื่อถึงเวลา
- ข้อมูลบุคคล (PDPA): `students` และ `persons.mobile` เข้ารหัสระหว่างส่ง, จำกัดสิทธิ์ตามบทบาท, มีนโยบายเก็บ/ลบตามภาค; บันทึกการเข้าถึงลง `audit_logs`

## 8. แผนย้าย (ทำทีละ Phase, ผ่านเกณฑ์ก่อนไปต่อ)

| Phase | งาน | แตะระบบจริง? | เกณฑ์ผ่าน |
|---|---|---|---|
| 0 | อนุมัติเอกสารนี้ + data dictionary รายคอลัมน์ + ตารางจับคู่เดิม→ใหม่ | ไม่ | ผู้ใช้อนุมัติ |
| 1 | สร้าง `core_public`/`core_private` ชีตเปล่า + สคริปต์ ETL **ซิงก์จาก Raw (เงา)** โดยไม่มีแอปไหนอ่าน | ไม่ (อ่าน Raw อย่างเดียว) | ซิงก์ซ้ำได้ผลเดิม, ไม่มีหัวคอลัมน์ drift |
| 2 | ตรวจเทียบ (reconcile): จำนวนตอน/นักศึกษา/ห้อง Core vs ระบบเดิม ต่อภาค 2/69 | ไม่ | ผลต่าง = 0 หรืออธิบายได้ทุกแถว |
| 3 | สลับผู้อ่านทีละแอปด้วย flag: seachingEexam → ReportExam → changePeriod → e-EXAM (ตัวหลังสุดเพราะกำลังใช้งานจริง) | ใช่ (ทีละแอป ย้อนกลับได้ทันที) | หนึ่งรอบสอบโดยไม่มีข้อร้องเรียน/ผลต่าง |
| 4 | ให้ Core เป็นแหล่งเขียนของ persons/แอดมินแก้ (เลิกซิงก์ Contacts 3 ที่) | ใช่ | |
| 5 | สร้าง Laravel + MySQL จาก migration, โหลด Core เข้า, รัน dual-read เทียบกับชีต | ไม่กระทบเดิม | ผลเทียบตรง 100% |
| 6 | สลับแอปไปอ่าน API; ชีตเป็น backup/export | ใช่ | |

ย้อนกลับ: ทุกการสลับใช้ flag (`LEGACY|CORE`) แบบเดียวกับ `STUDENT_SOURCE` ที่ ReportExam มีอยู่ ไม่ต้อง deploy ใหม่

## 9. ความเสี่ยง

- การจับคู่ผู้สอนด้วยชื่อ (ไม่มีอีเมลในต้นทางบางแถว) → ต้องมี `instructor_aliases` และรายงาน unmatched ทุกครั้ง
- รูปแบบ `Sec`/`Lab` (ตัวเลข/ข้อความ/ว่าง) → เก็บเป็นข้อความเสมอ เติมศูนย์นำหน้าเป็นมาตรฐานเดียว
- ตอนที่คณะเพิ่มเอง (`is_manual`) ต้องไม่ถูกล้างตอนซิงก์ใหม่ (e-EXAM ทำแบบนี้อยู่แล้ว)
- จำนวนนักศึกษา "ตรึง" (FROZEN) ของ changePeriod ต่างจากจำนวนปัจจุบันของ Core → เก็บเป็น snapshot ใน Serving ตามเจตนาเดิม
- งานบน PR #1 (ช่วงรับข้อมูล, รายชื่อนักศึกษาต่อตอน) ใช้ `exam_rounds.phase` และ `enrollments` — ต้องไม่ขัดกันตอนสลับผู้อ่าน

## 10. คำถามที่ต้องตัดสินใจก่อนเริ่ม Phase 1

1. ให้ `persons` เป็นของคณะเดียวหรือต้องรองรับหลายหน่วยงาน (มีผลต่อ `unit` เป็นตารางแยกหรือไม่)
2. รหัสนักศึกษา เก็บแบบชัดเจน หรือเก็บแฮชใน Core แล้วเปิดดูเฉพาะแอปที่จำเป็น
3. ระยะเวลาเก็บข้อมูลนักศึกษาย้อนหลังกี่ภาคการศึกษา
4. ใช้ ULID (แนะนำ) หรือ auto-increment ใน MySQL
5. เซิร์ฟเวอร์ปลายทาง: หน่วยงานให้โฮสต์เอง หรือเช่า (กระทบเรื่อง PDPA และการล็อกอิน)
