# Backend patch: ช่วงรับข้อมูลแบบสลับอัตโนมัติ (รอบกลางภาค 2/69)

> หมายเหตุ: ไฟล์ backend (Apps Script) ไม่ได้อยู่ใน repo นี้ โค้ดด้านล่างจึงเป็นแพตช์อ้างอิง
> ที่เขียนตามชื่อ API ที่หน้าบ้านเรียกอยู่จริง (`createExamSession`, `updateSessionDeadlines`,
> `getActiveExamSession`, `setExamPhase`, `getFileRoundPreview`) ชื่อฟังก์ชันภายใน/ชื่อชีตให้ปรับให้ตรงกับของจริง

## ตารางเวลา (ตั้งผ่านหน้า Admin ไม่ hard code)

| ช่วง | ฟิลด์ | ตัวอย่าง 2/69 | อาจารย์ทำได้ |
|---|---|---|---|
| ช่วงที่ 1 | `openAt` → `closeAt` | 1 ธ.ค. → 11 ธ.ค. 69 23:59 | เลือกวัน/เวลาสอบ **และ** ส่งข้อสอบ |
| ช่วงที่ 2 | `closeAt` → `filesCloseAt` | 12 ธ.ค. → 29 ธ.ค. 69 23:59 | ส่งข้อสอบอย่างเดียว (วัน/เวลาถูกล็อก) |
| ปิด | หลัง `filesCloseAt` | 30 ธ.ค. 69 เป็นต้นไป | บันทึกไม่ได้ |

หน้าบ้านรับเวลานาฬิกาไทย (UTC+7) จากแอดมินแล้ว **แปลงเป็นเวลาสากล (UTC, ISO 8601 ลงท้าย `Z`) ก่อนส่ง** backend เก็บและเทียบเป็น UTC ล้วน ไม่ต้องตีความ timezone เอง

## 1) ชีตรอบสอบ (Sessions): เพิ่มคอลัมน์เดียว

เพิ่ม `phaseMode` ต่อท้ายหัวตาราง (`auto` | `manual`) แถวเก่าที่ว่าง = `manual` (พฤติกรรมเดิมไม่เปลี่ยน)
`openAt`, `closeAt`, `filesCloseAt` มีอยู่แล้ว

## 2) ฟังก์ชันกลางที่ใช้คำนวณช่วง (ต้องใช้ทุกที่ที่ตรวจสิทธิ์)

```js
/** คืน 'collect' | 'files' | 'closed' — เซิร์ฟเวอร์เป็นผู้ตัดสิน ไม่เชื่อเวลาจากเบราว์เซอร์ */
function computePhase_(session, nowMs) {
  nowMs = nowMs || Date.now();
  if (String(session.phaseMode || 'manual') !== 'auto') {
    return String(session.phase || 'collect') === 'files' ? 'files' : 'collect';   // โหมดเดิม
  }
  var c = session.closeAt ? new Date(session.closeAt).getTime() : NaN;
  var f = session.filesCloseAt ? new Date(session.filesCloseAt).getTime() : NaN;
  if (!isNaN(c) && nowMs > c) return (!isNaN(f) && nowMs > f) ? 'closed' : 'files';
  if (isNaN(c) && !isNaN(f) && nowMs > f) return 'closed';
  return 'collect';
}

/** รับ ISO 8601 (UTC) จากหน้าบ้าน ตรวจรูปแบบแล้วเก็บเป็น UTC */
function parseInstant_(v) {
  if (!v) return '';
  var d = new Date(v);
  if (isNaN(d.getTime())) throw new Error('รูปแบบวันเวลาไม่ถูกต้อง');
  return d.toISOString();
}
```

## 3) `getActiveExamSession`: ส่งช่วงปัจจุบันกลับไปให้หน้าบ้าน

```js
// ใน object ที่ return
session.phaseMode = session.phaseMode === 'auto' ? 'auto' : 'manual';
session.phase     = computePhase_(session) === 'collect' ? 'collect' : 'files';  // 'closed' ส่งเป็น files + หน้าบ้านดู closeAt/filesCloseAt เอง
session.phaseState = computePhase_(session);          // 'collect' | 'files' | 'closed' (ตรง ๆ)
session.serverNow = Date.now();                       // หน้าบ้านใช้ชดเชยนาฬิกาเครื่อง
```

## 4) `createExamSession` / `updateSessionDeadlines`

```js
function applyDeadlines_(row, p) {
  var mode = p.phaseMode === 'auto' ? 'auto' : 'manual';
  var close = parseInstant_(p.closeAt), files = parseInstant_(p.filesCloseAt);
  if (mode === 'auto') {
    if (!close || !files) throw new Error('โหมดอัตโนมัติต้องระบุทั้ง closeAt และ filesCloseAt');
    if (new Date(files) <= new Date(close)) throw new Error('filesCloseAt ต้องอยู่หลัง closeAt');
  }
  row.phaseMode = mode; row.closeAt = close; row.filesCloseAt = files;
  if (mode === 'auto') row.phase = computePhase_(row) === 'collect' ? 'collect' : 'files'; // เก็บไว้ให้ชีต/รายงานอ่านง่าย
}
```
- `createExamSession`: รับ `openAt, closeAt, filesCloseAt, phaseMode` (หน้าบ้านส่งมาแล้ว) แล้วเรียก `applyDeadlines_`
- `updateSessionDeadlines`: รับ `{closeAt, filesCloseAt, phaseMode}` เรียก `applyDeadlines_` กับรอบที่ active

## 5) `setExamPhase` (ปุ่มกดสลับเอง)

ใช้ได้เฉพาะ `phaseMode === 'manual'` ถ้าเป็น `auto` ให้โยน error:
`'รอบนี้สลับช่วงอัตโนมัติตามวันที่ กรุณาแก้วันที่ที่หน้ากำหนดปิดรับ'`

## 6) บังคับสิทธิ์จริง (จุดสำคัญ)

ทุก endpoint ที่อาจารย์เรียกต้องใช้ `computePhase_` ตัวเดียวกัน:

| การกระทำ | collect | files | closed |
|---|---|---|---|
| เลือก/แก้วัน-เวลาสอบ, รูปแบบการสอบ, ขอเปลี่ยนวันสอบ | ✅ | ❌ (ล็อก) | ❌ |
| อัปโหลด/แก้ไฟล์ข้อสอบ | ✅ | ✅ เฉพาะตอนที่ `phaseEditable` | ❌ |
| ดูสรุป | ✅ | ✅ | ✅ |

```js
function assertWritable_(session, kind /* 'schedule' | 'file' */) {
  var ph = computePhase_(session);
  if (ph === 'closed') throw new Error('ปิดรับแล้ว');
  if (ph === 'files' && kind === 'schedule') throw new Error('หมดช่วงเลือกวัน/เวลาสอบแล้ว ตอนนี้ส่งข้อสอบได้อย่างเดียว');
}
```
- เรียก `assertWritable_(session,'schedule')` ในฟังก์ชันบันทึกวัน/เวลา/รูปแบบสอบ
- เรียก `assertWritable_(session,'file')` ในฟังก์ชันอัปโหลดไฟล์
- `phaseEditable` (ตอนที่ส่งไฟล์ได้ในช่วงที่ 2) และ `getFileRoundPreview` ให้คำนวณตาม `computePhase_` แทน `session.phase` ตรง ๆ

## 7) ข้อควรตัดสินใจก่อนใช้งานจริง

1. **ตอนที่ยังไม่มีวัน/เวลาสอบ** (opencourse 2/2569 มี `MID_DAY` 51 จาก 167 แถว) ให้อาจารย์เลือกเองในช่วงที่ 1 (1–11 ธ.ค.)
   แล้วส่งข้อสอบต่อได้ทันทีจนถึง 29 ธ.ค. ไม่ต้องรอ admin `phaseEditable` ของช่วงที่ 2 ต้องนับตอนที่อาจารย์เลือกวันไว้แล้วด้วย
   (ไม่ใช่เฉพาะวันจาก opencourse) ส่วนตอนที่ไม่เลือกภายใน 11 ธ.ค. จะถูกจัดเป็น “ไม่อยู่ในช่วงนี้” ตามกลไกเดิม
2. **ผู้สอนร่วม (`coinstruc`) และรายชื่อนักศึกษา**: นำเข้าที่ e-Overloadpay แล้วให้ `triggerEtlPull` ดึงมา ดูหัวข้อ 8
3. **ตั้งค่า 2/69** (กรอกในหน้า Admin เป็นเวลาไทย ระบบเก็บเป็นเวลาสากล)

| ฟิลด์ | เวลาไทย (UTC+7) | เวลาสากล (UTC) |
|---|---|---|
| openAt | 1 ธ.ค. 2026 00:00 | 2026-11-30T17:00:00Z |
| closeAt | 11 ธ.ค. 2026 23:59 | 2026-12-11T16:59:00Z |
| filesCloseAt | 29 ธ.ค. 2026 23:59 | 2026-12-29T16:59:00Z |


## 8) `triggerEtlPull`: ดึงนักศึกษา (พร้อมชื่อ) และผู้สอนร่วมจาก e-Overloadpay

### ลำดับงานของแอดมิน
1. ที่ **e-Overloadpay** นำเข้า 3 ไฟล์ของภาค 2/2569: `opencourse`, `coinstruc`, รายชื่อนักศึกษา (`studentfacofregistall`)
2. ที่ **e-exam** กด “ซิงก์ข้อมูลภาคนี้” → เรียก `triggerEtlPull(termId)` (ไม่ต้องอัปโหลดไฟล์ใน e-exam และไม่ต้องมีตัวอ่าน xlsx)
3. สร้างรอบ MID แล้วตั้งวันที่ตามหัวข้อ 4

### ข้อมูลต้นทางที่ e-Overloadpay ต้องเปิดให้ดึง (ตรวจจากไฟล์จริงแล้ว)

| ชุดข้อมูล | คอลัมน์ | ใช้ทำอะไรใน e-exam |
|---|---|---|
| วิชา–ตอน (opencourse) | `COURESNO, TITLE, SECLEC, SECLAB, LECTURER, MID_DAY, MID_TIME, …` | มีอยู่แล้ว (ตารางสอบ/ผู้สอนหลัก) |
| ผู้สอนร่วม (coinstruc) | `COURESNO, SECLEC, SECLAB, LECTURER` | เพิ่มผู้สอนของตอนนั้น |
| นักศึกษา | `ID, NAME, SNAME, COURSENO, SECLEC, SECLAB, TYPE_REGIST, MAJOR, FAC_ID, FAC_NAME` | รายชื่อนักศึกษาต่อตอน (ใหม่) |

ไม่ต้องดึง `GRADE` (ว่างทั้งหมด), `CRELEC/CRELAB`, `TRM/SEMESTER/YEAR` (ใช้ `termId` ของการซิงก์แทน)

คีย์ของตอน = `(COURESNO, SECLEC, SECLAB)` ใช้คีย์เดียวกับ opencourse/ชีตวิชา–ตอนของ e-exam
บังคับรูปแบบก่อนเทียบ: `COURESNO` เป็นสตริง 6 หลัก, `SECLEC/SECLAB` เป็นสตริง 3 หลักเติม 0 นำหน้า (`"001"`, `"000"`)

### ผลตรวจข้อมูล 2/2569 (ใช้เป็น acceptance check หลังซิงก์)

| รายการ | ค่าที่ควรได้ |
|---|---|
| วิชา–ตอนใน opencourse | 167 ตอน / 95 วิชา |
| ตอนที่มีนักศึกษา | 161 ตอน / 92 วิชา (**ทุกตอนในไฟล์นักศึกษามีใน opencourse** ไม่มีตอนกำพร้า) |
| ตอนที่ไม่มีนักศึกษา | 6 ตอน (ปกติ ไม่ต้อง error) |
| แถวนักศึกษา | 7,806 แถว / ประมาณ 5,074 คน / 20 คณะ |
| ผู้สอนร่วม | 15 แถว / 13 ตอน (131202-701 และ 131206-701 มี 2 คน), ทั้ง 13 ตอนมีใน opencourse |
| ข้อมูลไม่สมบูรณ์ที่ต้องรับได้ | `SNAME` ว่าง 169 แถว, `MAJOR` ว่าง 6 แถว |

### ที่เก็บข้อมูลใน e-exam (ตามมาตรฐาน TA-Connect BLUEPRINT หัวข้อ 5)

ชีต `Students` หนึ่งแถวต่อ (นักศึกษา × ตอน) หัวตาราง:

`studentRowId, termId, studentId, firstName, lastName, courseNo, secLec, secLab, registType, major, facId, facName, pulledAt, Created_By, Created_At, Updated_By, Updated_At, Is_Deleted`

- `studentRowId` เป็น Primary Key ข้อความ (`STU-B<เวลาซิงก์>-<ลำดับ>`) ไม่ซ้ำข้ามรอบซิงก์ โค้ดอ้างคอลัมน์ด้วย “ชื่อหัว” เสมอ จึงสลับลำดับคอลัมน์ได้
- ซิงก์ซ้ำเป็น **soft delete**: แถว active เดิมของภาคนั้นถูกติด `Is_Deleted=TRUE` แล้วเพิ่มชุดใหม่ ภาคอื่นไม่ถูกแตะ และเขียนชุดใหม่สำเร็จก่อนจึงลบชุดเดิม
- แถว soft delete ยังมีชื่อนักศึกษาอยู่ จึงมี `purgeDeletedStudents_(วัน, ผู้สั่ง)` (เรียกด้วยมือโดยแอดมิน ไม่เปิดให้หน้าเว็บเรียก) ล้างของที่เกินกำหนดออกจริง ควรกำหนดรอบล้างตามนโยบายของคณะ
- ช่องข้อความอิสระ (`firstName, lastName, major, facName`) ใส่ `'` นำหน้าถ้าขึ้นต้นด้วย `= + - @` กัน formula injection และถอดออกตอนอ่าน; คอลัมน์รหัส/ตอน/วันที่ตั้งเป็นข้อความ
- ทุกการเขียนผ่าน `stuWithLock_` (ลองใหม่แบบ backoff, ปล่อย lock ใน `finally`)
- ผู้สอนร่วมให้เขียนเข้าตารางผู้สอนต่อตอนเดิม (ไม่ต้องมีชีตแยก) ตอนที่มีผู้สอนมากกว่า 1 คนเข้ากลไก “รอผู้รับผิดชอบกดยืนยัน” ที่มีอยู่แล้ว (`autoAssignedCount` นับเฉพาะตอนที่มีผู้สอนคนเดียว)

### ผลลัพธ์ของ `triggerEtlPull` (หน้าบ้านอ่านฟิลด์เดิมอยู่ จึงเพิ่มฟิลด์ใหม่ได้โดยไม่กระทบ)

```js
return {
  sessionId, coursesCount, matchedCount, unmatchedCount, autoAssignedCount,   // เดิม
  studentRows: n,        // จำนวนแถวนักศึกษาที่เขียน
  studentCount: m,       // จำนวนนักศึกษาไม่ซ้ำ
  sectionsWithStudents: k,
  orphanStudentRows: o,  // แถวที่ไม่มีตอนใน opencourse (ควรเป็น 0) เก็บไว้แต่ไม่ผูกกับตอน
  coInstructorRows: c    // แถวผู้สอนร่วมที่เพิ่มสำเร็จ
};
```
บันทึกตัวเลขเหล่านี้ลง import log ด้วย (หน้า “ซิงก์ล่าสุด” อ่านจาก log) **ห้ามบันทึกชื่อ/รหัสนักศึกษาลง log**

### API ใหม่: `getSectionStudents(token, sectionKey)` — โค้ดเต็มอยู่ที่ `backend-student-list.gs`

ไฟล์นั้นมีทั้งหมดนี้ (Apps Script V8): ชีต `Students` + `Audit_Log` (ชีตกลางตาม blueprint), `etlPullStudents_` (เรียกจาก `triggerEtlPull`),
`replaceTermStudents_` (soft delete ทั้งภาคใน lock เดียว ตั้งคอลัมน์รหัส/ตอนเป็นข้อความกันเลข 0 นำหน้าหาย), `purgeDeletedStudents_`,
`getSectionStudents`, `canViewStudents_` และ Audit_Log (`student_list_view/denied/not_found`, `students_synced`, `students_purged`) ที่ไม่มีข้อมูลส่วนบุคคล
จุดเชื่อมกับระบบเดิม 4 จุดอยู่ในบล็อก ADAPTERS ที่หัวไฟล์: `requireUser_`, `getActiveSession_`, `getSectionByKey_`, `fetchOverloadStudents_`
ทดสอบด้วย `node backend-student-list.test.js` (16 กรณี: สิทธิ์ผู้สอน/ผู้สอนร่วม/แอดมิน, ผู้อื่นถูกปฏิเสธ, ไม่มี token, audit ไม่รั่วข้อมูล,
soft delete เฉพาะภาคเดียว, สลับคอลัมน์ได้, PK ไม่ชน, กัน formula injection, lock backoff, ต้นทางว่างต้องไม่ลบข้อมูลเดิม, purge, normalize ตอน/รหัสวิชา, สกุลว่าง)

หลักการที่บังคับในโค้ด
- สิทธิ์: `ALLOWED_ROLES` (ค่าเริ่มต้น `admin`) + ผู้สอนทุกคนของตอน (รวมผู้สอนร่วม) + ผู้รับผิดชอบ; นอกนั้นโยน “ไม่มีสิทธิ์ดูรายชื่อนักศึกษา”
- ไม่ฝังรายชื่อใน `listSections`, ไม่ใช้ CacheService เก็บรายชื่อ, ไม่เขียนชื่อ/รหัสลง log, DTO ส่งเฉพาะ 5 ฟิลด์ (ไม่ส่ง PK/Created_*/pulledAt)
- ชีต `Students` ซ่อนไว้ ต้องจำกัดสิทธิ์แชร์สเปรดชีตเท่าที่จำเป็น (ใครเปิดไฟล์ได้ก็เห็นชื่อ นศ. ถ้าไม่ได้จำกัด)

### งานฝั่งหน้าบ้านที่ตามมา (ยังไม่ได้ทำ)
หน้ารายชื่อนักศึกษาต่อตอนที่เรียก `getSectionStudents` (รอเลือกตำแหน่งปุ่ม เช่น ในหน้ารายละเอียดของแต่ละตอน)

## 9) ตอนอื่นในวิชาเดียวกันตอบไว้ว่าอย่างไร (`listSiblingAnswers`)

เมื่อตอนของผู้สอนยังไม่ได้ตอบ หน้าบ้านจะแสดงคำตอบที่ส่งแล้วของตอนอื่นในวิชาเดียวกัน: รูปแบบการสอบ · วัน–เวลา · รูปแบบการส่งไฟล์ · รายละเอียดอื่น ๆ
(หมายเหตุ คำสั่งพิเศษ อุปกรณ์เสริม) โค้ดเต็มและชุดทดสอบ: `backend-sibling-answers.gs`, `backend-sibling-answers.test.js` (`node backend-sibling-answers.test.js`, 7 เคส)

- API เดียว `listSiblingAnswers(token)` คืนแผนที่ `sectionKey ของฉันที่ยังไม่ตอบ → [คำตอบของตอนอื่น]` เรียกครั้งเดียวตอนเปิดหน้าหลัก (หน้าบ้านดักข้อผิดพลาด จึงใช้กับ backend เดิมที่ยังไม่มี API นี้ได้โดยไม่พัง)
- เฉพาะวิชาเดียวกันในรอบสอบที่เปิดอยู่ และเฉพาะตอนที่สถานะ `submitted` (ร่างไม่เปิดเผย) ไม่ส่งชื่อ/อีเมลผู้ตอบ ไม่ส่งชื่อไฟล์ และไม่ใช้ `Student_Notes`
- ต้องปรับ ADAPTERS 4 จุดให้ตรงระบบจริง: `sibIsMine_` (นิยาม "ตอนของฉัน" ให้ตรง `listMySections`), `sibOfficialSlot_` (วัน–เวลาตามตารางทางการ),
  `sibMaterials_` / `sibNote_` (คอลัมน์ที่เก็บอุปกรณ์เสริมและหมายเหตุ) และ `sibFileCount_` (นับไฟล์จาก `Exam_Materials`)
- ไฟล์นี้พึ่ง `requireUser_` และ `getActiveSession_` จาก `backend-student-list.gs` ต้อง deploy ทั้งสองไฟล์ในโปรเจกต์เดียวกัน และเพิ่ม `listSiblingAnswers` ใน whitelist ของ `apiCall`

## 10) อีเมลสรุป/เตือนอาจารย์ทุกคน (`backend-reminder-email.gs`)

อีเมลหนึ่งฉบับต่ออาจารย์หนึ่งคน (ผู้รับผิดชอบตอน) จัดเป็น 3 กล่อง + ปุ่มเข้าเว็บ + ข้อความ "ถึงวันครบกำหนดแล้วยังไม่กรอก ระบบจะใช้ตามตอนอื่นในวิชานั้นที่กรอกเสร็จแล้ว"
และท้ายอีเมลบอกให้ติดต่อเรื่องสอบที่ `atikant.s@cmu.ac.th` (ตั้งได้ที่ `REM_CONTACT_EMAIL`) HTML ใช้ตาราง + inline style เพื่อให้ตัวอักษรชิดซ้ายและจัดตำแหน่งตรงทุกโปรแกรมอีเมล
ทดสอบด้วย `node backend-reminder-email.test.js` (7 เคส)

ฟังก์ชันที่กดรันในตัวแก้ไข Apps Script
1. `setupReminderSettings()` — แก้ค่าในฟังก์ชัน (ลิงก์เว็บ `REM_APP_URL`, ชื่อรอบ ฯลฯ) แล้วรันครั้งเดียว ไม่มีค่าฝังในโค้ด **วันครบกำหนดไม่ต้องตั้ง** อ่านจากแถวรอบสอบในชีต `Exam_Sessions` (`Close_At`; เวลา 00:00 = สิ้นสุดวันก่อนหน้า) ทุกครั้งที่ส่ง `REM_DEADLINE_TEXT` ใช้เป็นค่าสำรองเมื่ออ่านไม่ได้เท่านั้น
2. `previewReminders()` — ดูแผนโดยไม่ส่ง (จำนวนผู้รับ ค้าง/ครบ โควตาอีเมลที่เหลือ)
3. `sendReminderTestToMe()` — ส่งตัวอย่างของอาจารย์ที่ตั้งใน `REM_TEST_AS` ให้ผู้รันเองเท่านั้น
4. `sendRemindersToAll()` — ส่งให้ทุกคน (ยืนยันก่อนส่ง, กันส่งซ้ำในวันเดียวกัน, ตรวจโควตา, ผู้รับบางคนล้มเหลวไม่หยุดคนอื่น, บันทึก `Audit_Log`)
   ตัวเลือก `{onlyPending:true}` ส่งเฉพาะคนที่ยังค้าง, `{force:true}` ข้ามกันส่งซ้ำ, `{confirm:true}` ใช้เมื่อรันนอกบริบทที่มีกล่องยืนยัน

หมายเหตุ
- ต้องตั้ง Script Property `DB_SPREADSHEET_ID` (โปรเจกต์ e-EXAM เป็นแบบ standalone ใช้ `getActive()` ไม่ได้) และ deploy ไฟล์ .gs ทั้ง 3 ไฟล์ในโปรเจกต์เดียวกัน
- **ผู้ส่ง:** ต้องตั้ง `REM_FROM_ADDRESS` เป็นอีเมลหน่วยงานที่เป็น "Send mail as" ของบัญชีเจ้าของสคริปต์ (ตรวจกับ `GmailApp.getAliases()`) ไม่ตั้ง/ตั้งผิด = ปฏิเสธการส่งทั้งหมด จะส่งจากบัญชีเจ้าของสคริปต์ได้เมื่อสั่ง `{allowDefaultSender:true}` เท่านั้น ตั้ง Reply-To เป็นอีเมลติดต่อ
- ข้อความ "ระบบจะใช้ตามตอนอื่นในวิชานั้น" เป็นข้อความในอีเมล **ระบบยังไม่มีโค้ดที่ทำเช่นนั้นให้เองเมื่อถึงกำหนด** ต้องมีขั้นตอนเติมคำตอบจากตอนอื่นเข้าตอนที่ค้าง (ยังไม่ได้ทำ)

อีเมลแสดงวันจริงจากระบบ: **ค้างมาแล้ว N วัน** (นับจาก `Open_At` ของรอบถึงวันนี้) และ **เหลืออีก N วัน** ถึงวันครบกำหนด (`Close_At`) ป้ายตอนเรียกว่า "ตอน" เสมอ
(วิชาที่มีเฉพาะเลขแล็บ เช่น สหกิจ/ค้นคว้าอิสระ แสดงเป็น "ตอน 803") และสอบในตารางที่ไม่ได้เลือกวันเองจะแสดงวัน–เวลาจริงจากชีต `Schedules` พร้อมป้าย "(ตามตารางทะเบียน)"

## 11) เติมคำตอบจากตอนอื่นในวิชาเดียวกัน (`backend-autofill.gs`)

ทำให้ข้อความในอีเมล "ถึงวันครบกำหนดแล้วยังไม่กรอก ระบบจะใช้ตามตอนอื่นในวิชานั้น" เป็นจริง **เรียกด้วยมือเท่านั้น** ไม่ผูก trigger และไม่ถูกเรียกจากขั้นดึงข้อมูลไปส่วน optimize
(ถ้าขั้นปลายทางรับข้อมูลที่ไม่ครบไปจัดการเองอยู่แล้ว ไม่จำเป็นต้องรันฟังก์ชันนี้) ทดสอบด้วย `node backend-autofill.test.js` (6 เคส)

- `previewAutoFill()` ดูแผนโดยไม่เขียนอะไร (ตอนไหนเติมจากตอนไหน, ตอนไหนข้ามและเพราะอะไร)
- `applyAutoFillFromSiblings({apply:true, confirm:true})` เติมจริง — ต้องสั่ง `apply:true` และผ่านการยืนยัน ก่อนเลยวันครบกำหนด (จาก `Exam_Sessions.Close_At`) จะไม่ทำ เว้นแต่ส่ง `{force:true}`
- `undoAutoFillFromSiblings('AutoFillBackup_…')` ย้อนกลับจากชีตสำรอง (ชีตสำรองเก็บแถวเดิมทั้งแถวก่อนแก้)

กติกา (ปลอดภัยไว้ก่อน ไม่แน่ใจจะข้ามและรายงาน): ใช้คำตอบที่มีมากที่สุดของตอนอื่นที่ส่งแล้วในวิชาเดียวกัน; ข้ามเมื่อเสมอกัน, ตอนอื่นเลือกใช้ข้อสอบร่วมกับตอนเฉพาะ,
สอบในตารางทะเบียนแต่ไม่มีวัน–เวลาใน `Schedules`, ไม่มีตอนอื่นที่ส่งแล้ว, หรือ **ตอนนี้มีวันสอบในตารางทะเบียนแล้วแต่ตอนอื่นตอบว่าไม่ใช่สอบในตาราง** (เช่น ตอนออนไลน์ของ 140104)
ไม่คัดลอกไฟล์ข้อสอบ ผู้รับผิดชอบ หรือบันทึกเกี่ยวกับนักศึกษา แถวที่เติมมี `Status=submitted`, `Reviewed_By=system:auto-fill-from-siblings`, `Review_Reason=AUTO_FILL …`
และบันทึก `Audit_Log` (`autofill_applied` / `autofill_undone`)

## 12. การนำขึ้น Apps Script (อีเมลเตือน) และลำดับไฟล์

- โปรเจกต์ e-EXAM เป็น standalone → ตั้ง Script Property `DB_SPREADSHEET_ID` เป็น ID ของชีตฐานข้อมูล
- ไฟล์ช่วยร่วม `backend-common.gs` (`eexamDb_`, `eexamLock_`, `eexamActiveSession_`, `eexamAudit_`) ต้องโหลดก่อนไฟล์อื่น; `eexamAudit_` เขียน Audit_Log ตามชื่อหัวคอลัมน์จริง (`Id, Actor_Email, Action, Entity_Key, Detail, Created_At, Old_Value, New_Value, Reason`)
- `backend-sibling-answers.gs` เป็นไลบรารีล้วน; endpoint `listSiblingAnswers` อยู่ใน `backend-sibling-api.gs` (ต้องมี `requireUser_`)
- วางเฉพาะอีเมล: รัน `node build-email-bundle.js` ได้ `apps-script/EmailReminder.gs` ไฟล์เดียว (ชื่อระดับบนสุดขึ้นต้น eexam/sib/rem จึงไม่ชนโค้ดเดิม) ทดสอบด้วย `BUNDLE=1 node backend-reminder-email.test.js`
- ลำดับรัน: `setupReminderSettings()` → ตั้ง `REM_APP_URL`, `REM_FROM_ADDRESS` (ต้องเป็น Send-mail-as alias ของเจ้าของสคริปต์) → `sendReminderTestToMe()` → `previewReminders()` → `sendRemindersToAll({confirm:true})`

## 13. บันทึกแทนอาจารย์ + เติมจากตอนอื่น (StaffTools.gs)

- `apps-script/StaffTools.gs` = `backend-autofill.gs` + `backend-staff-entry.gs` (ต้องวางหลัง EmailReminder.gs) สร้างด้วย `node build-email-bundle.js`
- `previewStaffEntries()` → `applyStaffEntries({apply:true, confirm:true})` บันทึกคำตอบที่อาจารย์แจ้งทางข้อความตามรายการใน `stfEntries_()` (เฉพาะรหัสวิชา ไม่มีชื่อบุคคล): ไฟล์ข้อสอบไม่ระบุ = `later`, ลงชื่อผู้รันใน Confirmed_By/Reviewed_By/Audit_Log, สำรองชีต `StaffEntryBackup_*`, ไม่เขียนทับตอนที่อาจารย์ส่งเองแล้ว, รายการที่มี `hold` จะไม่ถูกเขียน
- ลำดับ: บันทึกแทนอาจารย์ก่อน → `previewAutoFill()` → `applyAutoFillFromSiblings({apply:true, confirm:true})` (ตอนที่ถูกบันทึกแทนนับเป็นตอนที่ตอบแล้ว จึงเป็นแหล่งให้ตอนอื่นในวิชาเดียวกัน)

### 13.1 ลำดับตัดสินของ applyAutoFillFromSiblings (อัปเดต)
1. คำตอบเต็มของตอนอื่นที่ตอบแล้ว: เสียงข้างมาก → คัดลอกทั้งชุด (ตอนอื่นตอบ "ออนไลน์" ก็คัดลอก แม้ตอนนี้มีวันในตารางทะเบียน เช่น 140104)
2. เสมอ/ตอนอื่นใช้ไฟล์ร่วม → ตัดสินจาก "การจัดสอบ" (รูปแบบ+วัน–เวลา) อย่างเดียว ถ้าตรงกัน เติมเฉพาะการจัดสอบ และ File_Mode = later
3. ตกลงไม่ได้ และตอนนี้มีวันทะเบียน → ตามตารางสอบทะเบียน (ไฟล์ = later)
4. ไม่มีตอนอื่นให้อิงเลย: ไม่มีวันทะเบียน → ไม่จัดสอบ; มีวันทะเบียน → ถ้าอาจารย์ผู้รับผิดชอบกรอกวิชาอื่นแล้ว (ไม่นับที่ระบบเติมเอง) ถือว่าไม่จัดสอบวิชานี้ ไม่งั้นตามตารางทะเบียน
5. ที่เหลือข้ามและรายงานเหตุผล (เช่น เสมอกันโดยไม่มีวันทะเบียน, ตอนอื่นไม่ได้สอบในตาราง/ออนไลน์ แต่ตอนนี้มีวันทะเบียน)
6. กติการะดับวิชาที่เจ้าหน้าที่ตัดสินแล้ว (`AF.RULES`, ใช้รหัสวิชาเท่านั้น) มาก่อนกติกาข้างบน: `registrar` = ตอนที่ยังไม่ตอบใช้ตารางสอบทะเบียนของตอนนั้นทุกตอน (ไฟล์ = later); `mode:<Exam_Mode>` = ทำตามการจัดสอบของตอนอื่นที่ตอบโหมดนั้น (ไฟล์ = later)
