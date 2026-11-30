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

เวลาจาก `datetime-local` ไม่มี timezone ให้ backend ตีความเป็น **Asia/Bangkok** เสมอ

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

/** วันเวลาจาก datetime-local ("2026-12-11T23:59") ตีความเป็นเวลาไทย */
function parseBangkokLocal_(v) {
  if (!v) return '';
  var m = String(v).match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/);
  if (!m) throw new Error('รูปแบบวันเวลาไม่ถูกต้อง');
  return new Date(m[1] + 'T' + m[2] + ':00+07:00').toISOString();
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
  var close = parseBangkokLocal_(p.closeAt), files = parseBangkokLocal_(p.filesCloseAt);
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

1. **ตอนที่ไม่ได้เลือกวัน/เวลาภายใน 11 ธ.ค.** ใน opencourse 2/2569 มีเพียง 51 จาก 167 แถวที่มี `MID_DAY` ส่วนที่เหลือ
   ถ้าไม่ได้เลือกในช่วงที่ 1 พฤติกรรมเดิมของช่วงที่ 2 จะปิดตอนนั้นไว้ ต้องเลือกว่าจะให้ admin จัดให้ หรือเปิดช่องทางอื่น
2. **ผู้สอนร่วม (`coinstruc`)**: ยังไม่มีตัวนำเข้า ถ้าต้องการ ให้เพิ่ม `importCoInstructors(csv)` ที่อ่าน
   `COURESNO, SECLEC, SECLAB, LECTURER` แล้วเพิ่มผู้สอนให้ตอนนั้น (131202/131206 เซค 701 มี 2 คน → รอผู้รับผิดชอบกดยืนยัน)
3. **ตั้งค่า 2/69**: closeAt = `2026-12-11T23:59`, filesCloseAt = `2026-12-29T23:59`, openAt = `2026-12-01T00:00`
