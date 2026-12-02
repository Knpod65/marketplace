# Data Dictionary — Core (ข้อมูลกลาง)

คู่กับ `docs/central-data-design.md` (Phase 0) · ร่างรอตรวจ · ข้อมูลตัวอย่างเป็นข้อมูลสมมติทั้งหมด

## 0. วิธีอ่าน

- **ชนิด** ใช้ชนิด MySQL เป็นหลัก; ในชีตเก็บเป็นข้อความ/ตัวเลข/วันที่ตามที่ระบุ
- **Null**: N = ห้ามว่าง, Y = ว่างได้
- **ที่มา** = `ระบบ.ชีต.คอลัมน์` ของระบบเดิม (E=e-EXAM, C=changePeriod, S=seachingEexam, R=ReportExam, O=e-Overloadpay); `—` = สร้างใหม่ใน Core
- คอลัมน์ร่วมของทุกตาราง (ไม่ซ้ำในแต่ละตาราง): `created_at` timestamp N · `updated_at` timestamp N · และ `deleted_at` timestamp Y เฉพาะตารางที่ระบุว่า "soft delete"
- ชนิดมาตรฐาน: `ulid` = `CHAR(26)`, `thai_text` = `VARCHAR(n) utf8mb4_unicode_ci`
- **วัน/เวลาในชีต Core เก็บเป็นข้อความ ISO** (`*_at` = ISO UTC, `*_date`/`*_on` = `yyyy-MM-dd`, `*_time` = `HH:mm`) ไม่ใช่ค่า Date ของ Sheets เพราะการเขียน/อ่านค่า Date คลาดตามโซนเวลาของไฟล์ (พบจริง: _at เลื่อน -7 ชม., exam_date เลื่อน -1 วัน) ตอนย้ายขึ้น MySQL แปลงเป็น DATE/TIME/TIMESTAMP ตอนโหลด
- ค่าอนุญาตของ enum อยู่ที่ §14

## 1. terms — ภาคการศึกษา (soft delete ไม่ใช้)

| คอลัมน์ | ชนิด | Null | คีย์ | คำอธิบาย / กติกา | ที่มา |
|---|---|---|---|---|---|
| id | ulid | N | PK | | — |
| academic_year | SMALLINT | N | UQ(1) | ปี พ.ศ. 4 หลัก เช่น 2569 | E.Academic_Terms.Academic_Year / O.Sessions.Academic_Year |
| semester | TINYINT | N | UQ(1) | 1, 2 หรือ 3 (ภาคฤดูร้อน) | E.Academic_Terms.Semester / O.Sessions.Semester |
| starts_on | DATE | Y | | วันเริ่มภาค | E.Academic_Terms.Start_Date |
| ends_on | DATE | Y | | วันสิ้นสุดภาค ต้อง ≥ starts_on | E.Academic_Terms.End_Date |
| status | VARCHAR(16) | N | | `planned/active/closed` | E.Academic_Terms.Status |
| source_term_id | VARCHAR(40) | Y | | รหัสเดิมของระบบต้นทาง ใช้ตอนจับคู่ครั้งแรก | E.Academic_Terms.Term_ID |

## 2. exam_rounds — รอบสอบ

| คอลัมน์ | ชนิด | Null | คีย์ | คำอธิบาย / กติกา | ที่มา |
|---|---|---|---|---|---|
| id | ulid | N | PK | | — |
| term_id | ulid | N | FK→terms | | E.Exam_Sessions.Term_ID |
| code | VARCHAR(32) | N | UQ | รหัสอ่านได้ `{ปี}-{ภาค}-{MID\|FINAL}` เช่น `2569-2-MID` | C.Sessions.Session_ID (รูป `1/2569-FINAL` ต้องแปลง) |
| round_type | VARCHAR(8) | N | | `MID/FINAL/OTHER` | E.Exam_Sessions.Session_Type |
| name | VARCHAR(120) | N | | ชื่อแสดงผล | E/C.Name |
| open_at | TIMESTAMP | Y | | เริ่มรับข้อมูล (UTC) | E.Exam_Sessions.Open_At |
| close_at | TIMESTAMP | Y | | ปิดรับเลือกวัน/เวลาสอบ (ช่วง 1) ≥ open_at | E.Exam_Sessions.Close_At |
| files_close_at | TIMESTAMP | Y | | ปิดรับไฟล์ข้อสอบ (ช่วง 2) ≥ close_at | E.Exam_Sessions.Files_Close_At |
| phase | VARCHAR(16) | N | | `collect/files/closed` · E.Phase=`auto` → คำนวณจาก close_at/files_close_at ณ เวลาซิงก์ · E.Phase=`collect`/`files` → คงค่า (manual) · ว่าง → `collect` (manual) | E.Exam_Sessions.Phase |
| phase_mode | VARCHAR(8) | N | | `auto/manual` ค่าเริ่ม `auto` | PR #1 `phaseMode` |
| status | VARCHAR(16) | N | | `open/paused/closed` | E.Exam_Sessions.Status |

หมายเหตุ: วันที่ที่แอดมินกรอกเป็นเวลาไทย เก็บ UTC เสมอ · สถานะวงจรเวรของ changePeriod (`Setup→…→Closed`) อยู่ใน Serving ไม่ใช่คอลัมน์นี้

## 3. persons — บุคลากร (soft delete)

| คอลัมน์ | ชนิด | Null | คีย์ | คำอธิบาย / กติกา | ที่มา |
|---|---|---|---|---|---|
| id | ulid | N | PK | | — |
| email | VARCHAR(190) | N | UQ | ตัวพิมพ์เล็ก ตัดช่องว่าง เป็นคีย์ผู้ใช้ทุกแอป | O/E/C.Contacts.Email |
| display_name | VARCHAR(190) | N | | ชื่อพร้อมคำนำหน้า | Contacts.Name |
| unit | VARCHAR(190) | Y | | หน่วยงาน/สำนักวิชา | Contacts.Unit |
| mobile | VARCHAR(32) | Y | | **ข้อมูลอ่อนไหว** แสดงเฉพาะแอดมิน/คู่แลกเวร | Contacts.Mobile |
| person_type | VARCHAR(16) | N | | `faculty/support` | Contacts.Type |
| is_active | TINYINT(1) | N | | เปิด/ปิดบัญชี ค่าเริ่ม 1 | E.Users.Active |
| source_system | VARCHAR(16) | N | | `O/E/MANUAL` | — |

กติกา: Core ไม่เก็บ role ในตารางนี้ (ดู app_roles) · แถวที่หายจากต้นทางตั้ง `is_active=0` ไม่ลบ

## 4. students — นักศึกษา (soft delete · ข้อมูลส่วนบุคคล)

| คอลัมน์ | ชนิด | Null | คีย์ | คำอธิบาย / กติกา | ที่มา |
|---|---|---|---|---|---|
| id | ulid | N | PK | | — |
| student_code | VARCHAR(16) | N | UQ | **ข้อความเสมอ** ห้ามแปลงเป็นตัวเลข (เลขศูนย์นำหน้า) | E.Students_Import.Student_ID / S.รหัสนักศึกษา |
| given_name | VARCHAR(190) | N | | ชื่อตามทะเบียน (ช่อง NAME อาจรวมคำนำหน้า) | E.Students_Import.Name |
| surname | VARCHAR(190) | Y | | นามสกุล (ช่อง SNAME; บางแถวว่างในต้นฉบับ) | E.Students_Import.SName |
| major | VARCHAR(120) | Y | | สาขา | E.Students_Import.Major |

กติกา: ข้อมูลของนักศึกษาหนึ่งคนที่อยู่หลายภาค = ภาคใหม่สุดชนะ ค่าว่างไม่ทับค่าเดิม · ชื่อเต็มที่แสดงในหน้าค้นหา = `given_name` + เว้นวรรค + `surname` (PUB.student_name)

## 5. courses — รายวิชา

| คอลัมน์ | ชนิด | Null | คีย์ | คำอธิบาย / กติกา | ที่มา |
|---|---|---|---|---|---|
| id | ulid | N | PK | | — |
| course_code | VARCHAR(16) | N | UQ | **ข้อความ** เช่น `127101` | O.Courses.Course_Code |
| title_th | VARCHAR(255) | N | | | O.Courses.Course_Title |
| title_en | VARCHAR(255) | Y | | | — |
| credits | VARCHAR(8) | Y | | ข้อความ (`3(3-0-6)`) | O.Courses.Credits |
| course_tag | VARCHAR(32) | Y | | แท็กของต้นทาง | O.Courses.Course_Tag |

## 6. sections — วิชา-ตอน ต่อภาค (soft delete)

| คอลัมน์ | ชนิด | Null | คีย์ | คำอธิบาย / กติกา | ที่มา |
|---|---|---|---|---|---|
| id | ulid | N | PK | | — |
| term_id | ulid | N | FK, UQ(1) | | O.Courses.Session_ID → terms |
| course_id | ulid | N | FK, UQ(2) | | O.Courses.Course_Code → courses |
| sec | VARCHAR(8) | N | UQ(3) | **ข้อความ** เติมศูนย์นำหน้าเป็น 3 หลัก (`001`) | Courses.Sec |
| lab | VARCHAR(8) | N | UQ(4) | ข้อความ ว่างหรือ 0 ใช้ `000` ตามกติกาเดิมของ e-EXAM (ห้าม NULL เพื่อให้ UNIQUE ทำงาน) | Courses.Lab |
| section_key | VARCHAR(64) | N | UQ | `{ปี}-{ภาค}:{รหัสวิชา}:{sec}:{lab}` สร้างโดย ETL ห้ามแก้มือ | C.Sections.Section_Key / E.Exam_Responses.Section_Key |
| legacy_section_key | VARCHAR(64) | N | UQ | คีย์เดิมของ e-EXAM รูปภาค `{ภาค/ปี}\|{รหัสวิชา}\|{sec}\|{lab}` ใช้จับคู่ตอนย้ายและตอนเทียบผล (ตารางสอบเดิมนำหน้าด้วยรหัสรอบ `2/2569-MID\|...` ETL แปลงเป็นรูปภาคก่อนเทียบ) | E.Schedules.Section_Key / E.Exam_Responses.Section_Key |
| course_type | VARCHAR(16) | Y | | ประเภทวิชา | Courses.Course_Type |
| student_count | INT | N | | จำนวนนักศึกษาตามต้นทาง ≥ 0 | Courses.Students |
| is_manual | TINYINT(1) | N | | 1 = คณะเพิ่มเอง ไม่ถูกล้างตอนซิงก์ | E.Manual_Sections.Active (มีแถว) |
| is_excluded | TINYINT(1) | N | | 1 = ตัดออกจากระบบสอบ | E.Section_Exclusions.Active |
| exclusion_reason | VARCHAR(255) | Y | | บังคับเมื่อ is_excluded=1 | E.Section_Exclusions.Reason |
| import_batch_id | ulid | Y | FK→import_batches | ชุดซิงก์ที่เขียนแถวนี้ล่าสุด | Courses_Import.Import_Batch_ID |

## 7. section_instructors — ผู้สอนต่อตอน

| คอลัมน์ | ชนิด | Null | คีย์ | คำอธิบาย / กติกา | ที่มา |
|---|---|---|---|---|---|
| id | ulid | N | PK | | — |
| section_id | ulid | N | FK, UQ(1) | | Registrations.(Course_Code,Sec,Lab) |
| person_id | ulid | Y | FK, UQ(2) | NULL = ยังจับคู่ไม่ได้ (ต้องมี raw_name) | E.Registrations_Import.Resolved_Email |
| raw_name | VARCHAR(190) | Y | | ชื่อดิบจากต้นทาง | Registrations.Instructor_Name |
| role | VARCHAR(12) | N | UQ(3) | `lecturer/co` | Registrations.Source_Role |
| teach_fraction | DECIMAL(5,4) | N | | สัดส่วนการสอน 0–1 | Registrations.Co_Teach_Fraction |
| student_share | INT | Y | | จำนวนนักศึกษาที่รับผิดชอบ | Registrations.Students_Count |
| match_method | VARCHAR(16) | Y | | `email/name/alias/manual/none` | E.Registrations_Import.Match_Method |

**instructor_aliases**: `id` ulid PK · `alias_name` VARCHAR(190) N UQ · `person_id` ulid N FK · `note` VARCHAR(255) Y — ที่มา E.Instructor_Aliases (Alias_Name, Canonical_Name→person_id, Note)

## 8. enrollments — นักศึกษา × ตอน (soft delete)

| คอลัมน์ | ชนิด | Null | คีย์ | คำอธิบาย / กติกา | ที่มา |
|---|---|---|---|---|---|
| id | ulid | N | PK | | — |
| section_id | ulid | N | FK, UQ(1) | | E.Students_Import.(Course_Code,Sec,Lab) |
| student_id | ulid | N | FK, UQ(2) | | E.Students_Import.Student_ID |
| registration_type | VARCHAR(16) | Y | | | E.Students_Import.Type_Regist |
| import_batch_id | ulid | Y | FK | | E.Students_Import.Import_Batch_ID |

## 9. rooms — ห้อง

| คอลัมน์ | ชนิด | Null | คีย์ | คำอธิบาย / กติกา | ที่มา |
|---|---|---|---|---|---|
| id | ulid | N | PK | | — |
| room_code | VARCHAR(32) | N | UQ | รหัสห้องคงที่ ห้ามเปลี่ยนเมื่อเคยใช้ | C.Rooms.Room_Code |
| name | VARCHAR(120) | N | | | C.Rooms.Room_Name / S.ห้องสอบ |
| building | VARCHAR(80) | Y | | | C.Rooms.Building |
| floor | VARCHAR(8) | Y | | | C.Rooms.Floor |
| zone | VARCHAR(8) | Y | | แท็กโซน เช่น PS, EC | C.Rooms.Zone |
| owner_faculty | VARCHAR(120) | Y | | | C.Rooms.Owner_Faculty |
| is_borrowed | TINYINT(1) | N | | | C.Rooms.Is_Borrowed |
| capacity | INT | Y | | ความจุปกติ | C.Rooms.Capacity |
| exam_capacity | INT | Y | | ความจุตอนสอบ ≤ capacity ใช้คำนวณจริง | C.Rooms.Exam_Capacity |
| opener_side | VARCHAR(8) | Y | | `ours/theirs` | C.Rooms.Opener_Side |
| contact_name / contact_phone | VARCHAR | Y | | **ข้อมูลอ่อนไหว** | C.Rooms.Contact_* |
| notes | VARCHAR(500) | Y | | | C.Rooms.Notes |
| is_active | TINYINT(1) | N | | ห้ามลบห้องที่เคยใช้ ให้ตั้ง 0 | C.Rooms.Active |

## 10. exam_schedules — ตารางสอบทางการ

| คอลัมน์ | ชนิด | Null | คีย์ | คำอธิบาย / กติกา | ที่มา |
|---|---|---|---|---|---|
| id | ulid | N | PK | | E.Schedules.Id |
| exam_round_id | ulid | N | FK, UQ(1) | | E.Schedules.Session_ID |
| section_id | ulid | N | FK, UQ(2) | | E.Schedules.Section_Key |
| exam_date | DATE | N | | วันสอบ (วันตามเวลาไทย) | E.Schedules.Exam_Date |
| start_time | TIME | N | | `HH:mm` | E.Schedules.Start_Time |
| end_time | TIME | N | | > start_time | E.Schedules.End_Time |
| exam_mode | VARCHAR(8) | N | | `onsite/online` | E.Exam_Responses.Exam_Mode |
| is_central | TINYINT(1) | N | | 1 = สอบรวมที่คณะจัด | C.Sections.Is_Central |
| status | VARCHAR(12) | N | | `draft/proposed/confirmed/locked/cancelled` · แปลงจาก E: `confirmed_by_registrar`→confirmed, `proposed`→proposed | E.Schedules.Status |
| locked_by_person_id | ulid | Y | FK | | E.Schedules.Locked_By |
| locked_at | TIMESTAMP | Y | | | E.Schedules.Locked_At |

กติกา: วันที่ต้องเก็บเป็น DATE จริง ห้ามเก็บ ISO UTC (เคยทำให้วันสอบผิดไปหนึ่งวัน)

## 11. exam_seat_assignments — นักศึกษา × ตอน × รอบ → ห้อง + วัน-เวลาที่ประกาศจริง

เก็บ "สิ่งที่ประกาศแก่นักศึกษา" ไว้กับที่นั่งเอง เพราะอาจต่างจากตารางสอบทางการ (ตารางยังเป็น `proposed`, หรือสอบสั้นกว่าช่อง) ถ้าอ่านจากตารางทางการอย่างเดียว วัน-เวลาที่นักศึกษาเห็นจะเปลี่ยน

| คอลัมน์ | ชนิด | Null | คีย์ | คำอธิบาย / กติกา | ที่มา |
|---|---|---|---|---|---|
| id | ulid | N | PK | | — |
| exam_round_id | ulid | N | FK, UQ(1) | | PUB.exam_round_id |
| section_id | ulid | N | FK, UQ(2) | ผูกด้วย (ภาค, รหัสวิชา, ตอน) PUB ไม่มี lab: หลายตอนตรง -> เลือกตอนที่มีตารางสอบในรอบนั้น แล้วใช้วัน-เวลาตัดสิน ยังกำกวมจะปฏิเสธ | PUB.course_code, sec |
| student_id | ulid | N | FK, UQ(3) | | PUB.student_id |
| room_id | ulid | N | FK→rooms | | PUB.room_code |
| exam_date | DATE (ข้อความ ISO ในชีต) | N | | วันที่ประกาศ | PUB.exam_date |
| start_time / end_time | TIME (`HH:mm`) | N | | เวลาที่ประกาศ | PUB.start_time / end_time |
| exam_schedule_id | ulid | **Y** | FK→exam_schedules | ตารางสอบทางการของตอนนี้ในรอบนี้ (ว่างได้ถ้ายังไม่มี) ใช้เทียบ ไม่ใช้กำหนดเวลา | จับคู่ตอน+รอบ |
| seat_no | VARCHAR(8) | Y | | PUB ไม่มีเลขที่นั่ง จึงว่างไว้ก่อน (changePeriod.Seat_Assignments มี Seat_Seq) | — |

กติกาคุณภาพ: ห้องต้องมีใน `rooms` · ห้ามเดาตอนเมื่อกำกวม · เมื่อได้ ID ฐานข้อมูล changePeriod แล้วจะเปลี่ยนแหล่งหลักเป็น Seat_Assignments และใช้ PUB เป็นตัวตรวจเทียบ

## 11.5 v_exam_seat_public — มุมมองสำหรับหน้าค้นหา/รายงานผล (สร้างจาก exam_seat_assignments)

ชีตที่ ETL **สร้างใหม่ทั้งชีตทุกครั้งที่ซิงก์** (ไม่ใช่ตารางต้นทาง ไม่มี id) คอลัมน์และรูปแบบตรงกับ `PUB_Search.exam_seat_public` ทุกตัว เพื่อให้หน้าค้นหา/ReportExam สลับมาอ่านได้โดยไม่แก้โค้ดอ่านข้อมูล (ตอนย้ายขึ้น MySQL = VIEW หรือ API)

| คอลัมน์ | ตัวอย่าง | ที่มา |
|---|---|---|
| student_id | รหัสนักศึกษา | students.student_code |
| student_name | ชื่อ-นามสกุล (`given_name surname`) | students.given_name + surname |
| course_code / sec | `127716` / `001` | courses.course_code / sections.sec |
| exam_date | `2026-10-19` | exam_seat_assignments.exam_date |
| exam_date_th | `วันจันทร์ที่ 19 ตุลาคม 2569` | คำนวณจาก exam_date |
| start_time / end_time | `13:00` / `16:00` | exam_seat_assignments |
| room_code / room_name | `PSB1303` / `PSB 1303` | rooms.room_code / name |
| exam_round_id | `1/2569-FINAL` (รหัสรอบแบบเดิม ไม่ใช่ ULID) | exam_rounds.code แปลงรูป |
| round_label | `ปลายภาค 1/2569` | คำนวณจากรอบ |

เกณฑ์ก่อนสลับหน้าค้นหาให้อ่านจากมุมมองนี้: `runReconcile` ต้องรายงาน "v_exam_seat_public เหมือน PUB ทุกคอลัมน์" = PASS (ไฟล์นี้มีข้อมูลบุคคล สิทธิ์เข้าถึงเท่า core_private)

## 12. ตารางระบบ

**app_roles** (ที่มา E.Users.Role, C.System_Users)
| คอลัมน์ | ชนิด | Null | คีย์ | กติกา |
|---|---|---|---|---|
| id | ulid | N | PK | |
| person_id | ulid | N | FK, UQ(1) | |
| app | VARCHAR(16) | N | UQ(2) | `e_exam/exchange/report` |
| role | VARCHAR(16) | N | UQ(3) | e_exam: `admin/teacher` · exchange: `Admin/RoomAdmin/ETLAdmin/Approver` · report: `admin/invigilator/owner` |
| is_active | TINYINT(1) | N | | |
| valid_from / valid_to | DATE | Y | | ใช้แทน Program_Staff_Assignment (บทบาทเจ้าหน้าที่หลักสูตรถูกตัดแล้ว ไม่ย้าย) |

**import_batches**: `id` ulid PK · `source_system` VARCHAR(16) N · `target_table` VARCHAR(40) N · `started_at`/`finished_at` TIMESTAMP · `rows_read`/`rows_written`/`rows_rejected` INT N · `status` (`running/ok/failed/partial`) · `note` VARCHAR(500) Y — ที่มา E.Import_Log

**audit_logs** (append-only, ห้าม update/delete): `id` ulid PK · `actor_person_id` ulid Y FK · `action` VARCHAR(40) N · `entity_table` VARCHAR(40) N · `entity_id` ulid Y · `old_value`/`new_value` JSON Y · `reason` VARCHAR(500) Y · `created_at` N — ที่มา E.Audit_Log, C.Admin_Audit, R.บันทึกการใช้งาน

**config**: `key` VARCHAR(64) PK · `value` TEXT · `description` VARCHAR(255) · `updated_by` ulid Y · timestamps — ห้ามเก็บรหัสผ่าน โทเคน หรืออีเมลส่วนบุคคล (ค่าลับไป Script Properties / `.env`)

## 13. ตารางจับคู่เดิม → ใหม่ (สรุประดับชีต)

| ระบบ.ชีตเดิม | → Core | หมายเหตุ |
|---|---|---|
| O.Contacts, E.Contacts, C.Contacts | persons | รวมเป็นตารางเดียว |
| E.Users | persons + app_roles | แยกตัวตนกับสิทธิ์ |
| E.Program_Staff_Assignment | — | ตัด (บทบาทเลิกใช้) |
| E.Academic_Terms, O.Sessions | terms | |
| E.Exam_Sessions, C.Sessions | exam_rounds | |
| O.Courses, E.Courses_Import | courses + sections | |
| E.Manual_Sections, E.Section_Exclusions | sections (`is_manual`, `is_excluded`) | |
| O.Registrations, E.Registrations_Import | section_instructors | |
| E.Unmatched_Instructors | section_instructors (`person_id` NULL) + รายงาน | |
| E.Instructor_Aliases | instructor_aliases | |
| E.Students_Import | students + enrollments | |
| E.Schedules, C.Sections (วัน/เวลา) | exam_schedules | |
| C.Rooms | rooms | |
| S.ชีต1, PUB.exam_seat_public | exam_seat_assignments + view | |
| E.Import_Log | import_batches | |
| E.Audit_Log, C.Admin_Audit, R.บันทึกการใช้งาน | audit_logs | |
| E.Auth_Sessions, E.Notifications, E.Exam_Responses, E.Exam_Materials, E.Change_Requests | Serving (e-EXAM) | Change_Requests ตัดตามผล brainstorm ถ้าอนุมัติ |
| C.Duties, Duty_Events, Swap_*, Room_*, Locked/Final_Snapshot ฯลฯ | Serving (changePeriod) | |
| R.กรรมการ, รายงาน, รายชื่อพิเศษ, เจ้าของตอน, เตือนเวร* | Serving (ReportExam) | `เจ้าของตอน` อาจแทนด้วย section_instructors |

## 14. ค่าที่อนุญาต (enum)

| ฟิลด์ | ค่า |
|---|---|
| terms.status | planned, active, closed |
| exam_rounds.round_type | MID, FINAL, OTHER |
| exam_rounds.phase | collect, files, closed |
| exam_rounds.phase_mode | auto, manual |
| exam_rounds.status | open, paused, closed |
| persons.person_type | faculty, support |
| section_instructors.role | lecturer, co |
| section_instructors.match_method | email, name, alias, manual, none |
| rooms.opener_side | ours, theirs |
| exam_schedules.exam_mode | onsite, online |
| exam_schedules.status | draft, proposed, confirmed, locked, cancelled |
| import_batches.status | running, ok, failed, partial |

## 15. กฎคุณภาพข้อมูล (ใช้ตรวจใน ETL และใน Laravel validation)

1. `sec`/`lab`/`course_code`/`student_code` เป็นข้อความเสมอ ตรวจรูปแบบ regex ก่อนเขียน
2. `email` เป็นตัวพิมพ์เล็กและตรงรูปแบบอีเมล ซ้ำไม่ได้
3. ทุกวันที่ในชีตเป็นค่าวันที่จริง (ไม่ใช่ข้อความ) ทุกเวลาเป็น `HH:mm`
4. ทุกข้อความที่ขึ้นต้นด้วย `= + - @` ถูกกันสูตรก่อนเขียนชีต
5. FK ที่ไม่พบปลายทางไม่ถูกเขียน → ไปที่ `rows_rejected` พร้อมเหตุผลใน import_batches.note
6. ผลซิงก์ซ้ำชุดเดิมต้องเท่าเดิม (idempotent) และจำนวนแถวไม่ลดฮวบผิดปกติ (การ์ดกันล้างข้อมูลแบบที่ seachingEexam ใช้)
7. แถวที่หายจากต้นทางใช้ soft delete / `is_active=0` ไม่ลบจริง
8. ห้ามมีข้อมูลบุคคลจริงใน repo, ตัวอย่าง, หรือ log
