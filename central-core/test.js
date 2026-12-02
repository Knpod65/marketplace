// รัน: TZ=Asia/Bangkok node central-core/test.js   (ไม่ต้องติดตั้งอะไร)  ข้อมูลทั้งหมดเป็นข้อมูลสมมติ
process.env.TZ = 'Asia/Bangkok';
const vm = require('vm'), fs = require('fs'), path = require('path'), assert = require('assert');
const ctx = { console, JSON, Date, Math };
vm.createContext(ctx);
['Schema.gs', 'Transform.gs', 'Build.gs', 'Reconcile.gs', 'Etl.gs', 'Publish.gs'].forEach(f => vm.runInContext(fs.readFileSync(path.join(__dirname, f), 'utf8'), ctx, { filename: f }));
const R = vm.runInContext('({buildStudents,thaiLongDate,buildRooms,reconcileCore,coerceTermText,canonicalLegacyKey,parseDisplayDate,newUlid,normalizeSectionPart,parseTermId,parseRoundId,coreSectionKey,legacySectionKey,parseLegacySectionKey,neutralizeFormula,cellToText,textToCell,missingHeaders,planUpsert,syncCore,CORE_TABLES,CORE_NATURAL_KEYS})', ctx);
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok -', name); };
const fmt = (d, p) => { const z = x => String(x).padStart(2, '0'); return p === 'HH:mm' ? z(d.getHours()) + ':' + z(d.getMinutes()) : d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()); };

// ---------- schema ↔ dictionary ----------
t('ทุกตารางมี id หรือ key เป็นคอลัมน์แรก (ยกเว้นมุมมอง) และไม่มีคอลัมน์ซ้ำ', () => {
  for (const [k, d] of Object.entries(R.CORE_TABLES)) {
    assert.ok(d.derived || d.columns[0] === 'id' || d.columns[0] === 'key', k);
    assert.strictEqual(new Set(d.columns).size, d.columns.length, k);
    if (d.softDelete) assert.ok(d.columns.includes('deleted_at'), k + ' deleted_at');
    assert.ok(d.columns.every(c => /^[a-z][a-z0-9_]*$/.test(c)), k + ' snake_case');
  }
});
t('คีย์ธรรมชาติอ้างคอลัมน์ที่มีจริง', () => {
  for (const [k, cols] of Object.entries(R.CORE_NATURAL_KEYS)) cols.forEach(c => assert.ok(R.CORE_TABLES[k].columns.includes(c), k + '.' + c));
});
t('ตารางใน dictionary ตรงกับ schema (ชื่อคอลัมน์ตัวหนาในหัวข้อ)', () => {
  const md = fs.readFileSync(path.join(__dirname, '../docs/central-data-dictionary.md'), 'utf8');
  for (const k of Object.keys(R.CORE_TABLES)) assert.ok(md.includes(k), 'dictionary ไม่มี ' + k);
});

// ---------- helper ----------
t('ULID: 26 ตัว เรียงตามเวลา', () => {
  const a = R.newUlid(1700000000000, () => 0.1), b = R.newUlid(1700000001000, () => 0.1);
  assert.strictEqual(a.length, 26); assert.ok(a < b); assert.ok(/^[0-9A-HJKMNP-TV-Z]{26}$/.test(a));
});
t('normalizeSectionPart ตรงกับ e-EXAM', () => {
  assert.strictEqual(R.normalizeSectionPart('1'), '001'); assert.strictEqual(R.normalizeSectionPart(''), '000');
  assert.strictEqual(R.normalizeSectionPart('0'), '000'); assert.strictEqual(R.normalizeSectionPart('A<b>'), 'Ab');
  assert.strictEqual(R.normalizeSectionPart(' 12 '), '012');
});
t('คีย์ตอน: core และ legacy', () => {
  const term = R.parseTermId('2/2569');
  assert.strictEqual(R.coreSectionKey(term, '900101', 1, ''), '2569-2:900101:001:000');
  assert.strictEqual(R.legacySectionKey('2/2569', '900101', 1, ''), '2/2569|900101|001|000');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(R.parseLegacySectionKey('2/2569|900101|001|000'))), { termId: '2/2569', roundId: '', courseCode: '900101', sec: '001', lab: '000' });
  assert.strictEqual(R.parseLegacySectionKey('bad'), null);
  // ตารางสอบจริงใช้รหัสรอบนำหน้า ('2/2569-MID|...') ต้องได้ภาคเดียวกัน
  assert.strictEqual(R.canonicalLegacyKey('2/2569-MID|900101|1|'), '2/2569|900101|001|000');
  assert.strictEqual(R.canonicalLegacyKey('2/2569|900101|001|000'), '2/2569|900101|001|000');
});
t('รหัสรอบ', () => { assert.strictEqual(R.parseRoundId('2/2569-MID').code, '2569-2-MID'); assert.strictEqual(R.parseRoundId('x'), null); });
t('กัน formula injection', () => {
  assert.strictEqual(R.neutralizeFormula('=IMPORTXML(1)'), "'=IMPORTXML(1)"); assert.strictEqual(R.neutralizeFormula('+66123'), '+66123');
  assert.strictEqual(R.neutralizeFormula('-5'), '-5'); assert.strictEqual(R.neutralizeFormula('ปกติ'), 'ปกติ');
});
t('วัน/เวลา: Core เก็บเป็นข้อความ ISO ไม่ผ่านค่า Date (ไม่ขึ้นกับโซนเวลา)', () => {
  assert.strictEqual(R.textToCell('exam_date', '2026-12-11'), '2026-12-11'); assert.strictEqual(R.textToCell('open_at', '2026-12-11T16:59:00.000Z'), '2026-12-11T16:59:00.000Z');
  assert.strictEqual(R.textToCell('start_time', '09:05'), '09:05'); assert.strictEqual(R.textToCell('note', '=1+1'), "'=1+1");
  assert.strictEqual(R.cellToText('exam_date', '2026-12-11', fmt), '2026-12-11'); assert.strictEqual(R.cellToText('open_at', '2026-12-11T16:59:00.000Z', fmt), '2026-12-11T16:59:00.000Z');
  assert.strictEqual(R.cellToText('start_time', new Date(1899, 11, 30, 9, 5), fmt), '09:05'); assert.strictEqual(R.cellToText('start_time', '9:05', fmt), '09:05');
});
t('หัวคอลัมน์ตรวจตามชื่อ ไม่ตามตำแหน่ง', () => {
  assert.deepStrictEqual(R.missingHeaders(['b', 'a', 'x'], ['a', 'b']), []); assert.deepStrictEqual(R.missingHeaders(['a'], ['a', 'b']), ['b']);
});

// ---------- planUpsert ----------
const base = (o = {}) => Object.assign({ keyColumns: ['k'], compareColumns: ['v'], now: 'T2', newId: (() => { let i = 0; return () => 'ID' + (++i); })(), softDelete: true }, o);
t('planUpsert: insert / update / unchanged / soft delete / restore', () => {
  const ex = [{ id: 'A', k: 'a', v: '1', created_at: 'T1', updated_at: 'T1', deleted_at: '' }, { id: 'B', k: 'b', v: '1', created_at: 'T1', updated_at: 'T1', deleted_at: '' },
    { id: 'C', k: 'c', v: '1', created_at: 'T1', updated_at: 'T1', deleted_at: 'T0' }];
  const rm = (r, now) => Object.assign({}, r, { deleted_at: now });
  const p = R.planUpsert(ex, [{ k: 'a', v: '2' }, { k: 'c', v: '1' }, { k: 'd', v: '9' }], base({ onMissing: rm, guard: { minRatio: 0, minRows: 99 } }));
  const by = Object.fromEntries(p.rows.map(r => [r.k, r]));
  assert.strictEqual(by.a.v, '2'); assert.strictEqual(by.a.id, 'A'); assert.strictEqual(by.a.created_at, 'T1');
  assert.strictEqual(by.b.deleted_at, 'T2'); assert.strictEqual(by.c.deleted_at, ''); assert.strictEqual(by.d.id, 'ID1');
  const { inserted, updated, unchanged, removed, restored } = p.stats; assert.deepStrictEqual({ inserted, updated, unchanged, removed, restored }, { inserted: 1, updated: 1, unchanged: 0, removed: 1, restored: 1 });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(p.stats.changed)), { v: 1 });
});
t('planUpsert: การ์ดกันล้างข้อมูล', () => {
  const ex = Array.from({ length: 30 }, (_, i) => ({ id: 'I' + i, k: 'k' + i, v: '1', deleted_at: '' }));
  assert.throws(() => R.planUpsert(ex, [{ k: 'k1', v: '1' }], base()), /กันไม่ให้ล้างข้อมูลดี/);
});

// ---------- ETL ทั้งสาย (ข้อมูลสมมติ) ----------
const mkSrc = () => ({
  Exam_Sessions: [{ Session_ID: '2/2569-MID', Term_ID: '2/2569', Session_Type: 'MID', Name: 'กลางภาค', Open_At: '2026-11-01T00:00:00.000Z', Close_At: '2026-12-11T16:59:00.000Z', Status: 'open', Phase: 'auto', Files_Close_At: '2026-12-29T16:59:00.000Z' }],
  Courses_Import: [
    { Session_ID: '2/2569', Course_Code: '900101', Sec: '1', Lab: '', Course_Type: 'T', Credits: '3', Students: '40', Course_Title: 'วิชาตัวอย่าง ก', Course_Tag: '' },
    { Session_ID: '2/2569', Course_Code: '900101', Sec: '002', Lab: '000', Course_Type: 'T', Credits: '3', Students: '35', Course_Title: 'วิชาตัวอย่าง ก', Course_Tag: '' },
    { Session_ID: '2/2569', Course_Code: '900202', Sec: '001', Lab: '000', Course_Type: 'T', Credits: '2', Students: '20', Course_Title: 'วิชาตัวอย่าง ข', Course_Tag: '' }],
  Manual_Sections: [{ Section_Key: 'M1', Session_ID: '2/2569-MID', Term_ID: '2/2569', Course_Code: '900303', Sec: 'onsite', Lab: '0', Course_Title: 'ตอนเพิ่มเอง', Students: '10', Active: 'TRUE' }],
  Section_Exclusions: [{ Section_Key: '2/2569-MID|900202|001|000', Reason: 'ทดสอบ', Active: 'TRUE' }],
  Contacts: [{ Email: 'Teacher.A@example.org', Name: 'อาจารย์ ตัวอย่าง', Unit: 'หน่วย 1', Mobile: '+66000000000', Type: 'faculty' }, { Email: 'bad-email', Name: 'x', Unit: '', Mobile: '', Type: '' }],
  Registrations_Import: [
    { Session_ID: '2/2569', Course_Code: '900101', Sec: '1', Lab: '', Instructor_Name_Raw: 'อาจารย์ ตัวอย่าง', Students_Count: '40', Co_Teach_Fraction: '1', Source_Role: 'Lecturer', Resolved_Email: 'teacher.a@example.org', Match_Method: 'email' },
    { Session_ID: '2/2569', Course_Code: '900202', Sec: '1', Lab: '', Instructor_Name_Raw: 'ไม่พบชื่อ', Students_Count: '20', Co_Teach_Fraction: '0.5', Source_Role: 'Coinstructor', Resolved_Email: '', Match_Method: '' },
    { Session_ID: '2/2569', Course_Code: '999999', Sec: '1', Lab: '', Instructor_Name_Raw: 'ตอนไม่มี', Students_Count: '1', Co_Teach_Fraction: '1', Source_Role: 'Lecturer', Resolved_Email: '', Match_Method: '' }],
  Students_Import: [
    { Session_ID: '2/2569', Student_ID: '6600000001', Name: 'นักศึกษา หนึ่ง', SName: 'หนึ่ง', Course_Code: '900101', Sec: '001', Lab: '000', Type_Regist: 'R', Major: 'สาขา ก' },
    { Session_ID: '2/2569', Student_ID: '6600000001', Name: 'นักศึกษา หนึ่ง', SName: 'หนึ่ง', Course_Code: '900202', Sec: '001', Lab: '000', Type_Regist: 'R', Major: 'สาขา ก' },
    { Session_ID: '2/2569', Student_ID: '6600000002', Name: 'นักศึกษา สอง', SName: 'สอง', Course_Code: '900101', Sec: '002', Lab: '000', Type_Regist: 'R', Major: 'สาขา ข' }],
  Schedules: [{ Id: 'S1', Session_ID: '2/2569-MID', Section_Key: '2/2569-MID|900101|001|000', Exam_Date: '2026-12-20', Start_Time: '9:00', End_Time: '12:00', Status: 'confirmed_by_registrar', Locked_At: '' },
    { Id: 'S2', Session_ID: '2/2569-MID', Section_Key: '2/2569-MID|900202|001|000', Exam_Date: '2026-12-20', Start_Time: '9:00', End_Time: '12:00', Status: 'proposed', Locked_At: '' },
    { Id: 'S3', Session_ID: '2/2569-MID', Section_Key: '2/2569-MID|111111|001|000', Exam_Date: '2026-12-20', Start_Time: '9:00', End_Time: '12:00', Status: 'draft', Locked_At: '' }]
});
const mkIo = (src, core, pub) => { let i = 0, writes = 0; return { readPub: pub ? () => JSON.parse(JSON.stringify(pub)) : undefined, readSource: n => JSON.parse(JSON.stringify(src[n])), readCore: tb => JSON.parse(JSON.stringify(core[tb] || [])),
  writeCore: (tb, rows) => { writes++; core[tb] = JSON.parse(JSON.stringify(rows)); }, now: () => '2026-12-01T00:00:00.000Z', newId: () => 'ID' + String(++i).padStart(4, '0'), get writes() { return writes; } }; };

t('ETL: dry run ไม่เขียนอะไร', () => {
  const core = {}, io = mkIo(mkSrc(), core);
  const rep = R.syncCore(io, { dryRun: true });
  assert.strictEqual(io.writes, 0); assert.strictEqual(Object.keys(core).length, 0); assert.strictEqual(rep.tables.sections.inserted, 4);
});
const core = {}, src = mkSrc(), io1 = mkIo(src, core);
const rep = R.syncCore(io1, { dryRun: false });
const js = x => JSON.parse(JSON.stringify(x));
t('ETL: ผลการซิงก์ครั้งแรก', () => {
  assert.strictEqual(core.terms.length, 1); assert.strictEqual(core.terms[0].academic_year, '2569');
  assert.strictEqual(core.courses.length, 3); assert.strictEqual(core.sections.length, 4);
  const s = Object.fromEntries(core.sections.map(r => [r.section_key, r]));
  assert.ok(s['2569-2:900101:001:000']); assert.strictEqual(s['2569-2:900101:001:000'].legacy_section_key, '2/2569|900101|001|000');
  assert.strictEqual(s['2569-2:900202:001:000'].is_excluded, '1'); assert.strictEqual(s['2569-2:900303:onsite:000'].is_manual, '1');
  assert.strictEqual(core.persons.length, 1); assert.strictEqual(core.persons[0].email, 'teacher.a@example.org');
  assert.strictEqual(core.students.length, 2); assert.strictEqual(core.enrollments.length, 3);
  assert.strictEqual(core.section_instructors.length, 2); assert.strictEqual(core.section_instructors.filter(r => r.person_id === '').length, 1);
  assert.strictEqual(core.exam_rounds[0].code, '2569-2-MID'); assert.strictEqual(core.exam_schedules.length, 2);
  assert.deepStrictEqual(core.exam_schedules.map(r => r.status).sort(), ['confirmed', 'proposed']);
  assert.strictEqual(core.exam_rounds[0].phase_mode, 'auto'); assert.strictEqual(core.exam_rounds[0].phase, 'collect');
  assert.strictEqual(core.import_batches.length, 1); assert.strictEqual(core.audit_logs.length, 1);
  assert.strictEqual(rep.rejectedCount, 2); assert.strictEqual(core.import_batches[0].status, 'partial');
});
t('ETL: FK ทุกตัวชี้ id ที่มีจริง', () => {
  const ids = tb => new Set(core[tb].map(r => r.id));
  core.sections.forEach(r => { assert.ok(ids('terms').has(r.term_id)); assert.ok(ids('courses').has(r.course_id)); });
  core.enrollments.forEach(r => { assert.ok(ids('sections').has(r.section_id)); assert.ok(ids('students').has(r.student_id)); });
  core.exam_schedules.forEach(r => { assert.ok(ids('exam_rounds').has(r.exam_round_id)); assert.ok(ids('sections').has(r.section_id)); });
});
t('ETL: ซิงก์ซ้ำชุดเดิมได้ผลเท่าเดิม (idempotent) id ไม่เปลี่ยน', () => {
  const before = js(core);
  const rep2 = R.syncCore(mkIo(src, core), { dryRun: false });
  ['terms', 'courses', 'sections', 'persons', 'students', 'enrollments', 'section_instructors', 'exam_rounds', 'exam_schedules'].forEach(tb => {
    assert.deepStrictEqual(js(core[tb]), before[tb], tb);
    const s = rep2.tables[tb]; assert.ok(s.inserted === 0 && s.updated === 0 && s.removed === 0, tb + ' ' + JSON.stringify(s));
  });
});
t('ETL: ต้นทางเปลี่ยน -> update/soft delete แต่ตอนที่เพิ่มเองไม่ถูกลบ', () => {
  const s2 = mkSrc(); s2.Courses_Import = [s2.Courses_Import[0]]; s2.Courses_Import[0].Students = '41'; s2.Manual_Sections = [];
  const r = R.syncCore(mkIo(s2, core), { dryRun: false });
  const by = Object.fromEntries(core.sections.map(x => [x.section_key, x]));
  assert.strictEqual(by['2569-2:900101:001:000'].student_count, '41'); assert.strictEqual(by['2569-2:900101:002:000'].deleted_at !== '', true);
  assert.strictEqual(by['2569-2:900303:onsite:000'].deleted_at, '', 'ตอนที่เพิ่มเองต้องคงอยู่'); assert.strictEqual(r.tables.sections.updated, 1);
});
t('รูปแบบวันที่/เวลาที่แสดงใน e-EXAM (dd/MM/yyyy HH:mm เวลาไทย) -> ISO UTC', () => {
  assert.strictEqual(R.parseDisplayDate('12/12/2026 00:00', true), '2026-12-11T17:00:00.000Z');
  assert.strictEqual(R.parseDisplayDate('29/08/2026', false), '2026-08-29');
  assert.strictEqual(R.cellToText('Open_At', '01/12/2026 00:00', fmt), '2026-11-30T17:00:00.000Z');
  assert.strictEqual(R.cellToText('Exam_Date', '21/01/2027', fmt), '2027-01-21');
  assert.strictEqual(R.cellToText('Close_At', new Date('2026-12-11T17:00:00Z'), fmt), '2026-12-11T17:00:00.000Z', 'Close_At เป็นเวลา ไม่ใช่วันที่');
});
t('เฟสของรอบ: auto คำนวณจากเวลา, manual คงค่า', () => {
  const src2 = mkSrc(); const run = (now, phase) => { const c = {}; src2.Exam_Sessions[0].Phase = phase; const io = mkIo(src2, c); io.now = () => now; R.syncCore(io, { dryRun: false }); return c.exam_rounds[0]; };
  assert.strictEqual(run('2026-12-20T00:00:00.000Z', 'auto').phase, 'files');
  assert.strictEqual(run('2027-01-05T00:00:00.000Z', 'auto').phase, 'closed');
  const m = run('2027-01-05T00:00:00.000Z', 'files'); assert.strictEqual(m.phase, 'files'); assert.strictEqual(m.phase_mode, 'manual');
});
t('Term_ID ที่ Sheets แปลงเป็นวันที่ (1/2569 -> 2568-12-31) กลับเป็นภาคได้', () => {
  assert.strictEqual(R.coerceTermText('2568-12-31'), '1/2569'); assert.strictEqual(R.coerceTermText('2569-01-01'), '1/2569');
  assert.strictEqual(R.coerceTermText('2/2569'), '2/2569')
  assert.strictEqual(R.coerceTermText('2568-07-31'), '2568-07-31', 'เดือน 8 ไม่ใช่ภาคที่ถูกต้อง คืนค่าเดิม');
  const s2 = mkSrc(); s2.Manual_Sections[0].Term_ID = '2568-12-31'; s2.Manual_Sections[0].Session_ID = '1/2569-FINAL';
  const c2 = {}; const rep2 = R.syncCore(mkIo(s2, c2), { dryRun: false });
  assert.ok(c2.sections.some(x => x.section_key === '2569-1:900303:onsite:000'), 'ตอนที่เพิ่มเองต้องเข้าภาค 1/2569');
});
// ---------- Phase 2: reconcile ----------
const toDisp = (src) => {
  const d = JSON.parse(JSON.stringify(src)), z = n => String(n).padStart(2, '0');
  const ts = iso => { if (!iso) return ''; const t = new Date(new Date(iso).getTime() + 7 * 3600e3); return z(t.getUTCDate()) + '/' + z(t.getUTCMonth() + 1) + '/' + t.getUTCFullYear() + ' ' + z(t.getUTCHours()) + ':' + z(t.getUTCMinutes()); };
  d.Exam_Sessions.forEach(r => ['Open_At', 'Close_At', 'Files_Close_At'].forEach(k => r[k] = ts(r[k])));
  d.Schedules.forEach(r => { const m = r.Exam_Date.match(/^(\d{4})-(\d{2})-(\d{2})$/); if (m) r.Exam_Date = m[3] + '/' + m[2] + '/' + m[1]; });
  d.Unmatched_Instructors = []; return d;
};
const fresh = () => { const c = {}; R.syncCore(mkIo(mkSrc(), c), { dryRun: false }); return c; };
const status = (rep, part) => (rep.checks.find(c => c.name.includes(part)) || {}).status;
t('reconcile: Core ที่ซิงก์ถูกต้อง -> ไม่มี FAIL (มี WATCH ผู้สอนที่จับคู่ไม่ได้)', () => {
  const rep = R.reconcileCore(toDisp(mkSrc()), fresh());
  assert.strictEqual(rep.ok, true, JSON.stringify(rep.checks.filter(c => c.status === 'FAIL')));
  assert.strictEqual(status(rep, 'ผู้สอนที่จับคู่'), 'WATCH'); assert.strictEqual(status(rep, 'วัน/เวลาสอบ'), 'PASS');
});
t('reconcile: จับวันสอบที่เลื่อน 1 วัน (บั๊กที่เคยเกิดจริง)', () => {
  const c = fresh(); c.exam_schedules[0].exam_date = '2026-12-19';
  const rep = R.reconcileCore(toDisp(mkSrc()), c);
  assert.strictEqual(rep.ok, false); assert.strictEqual(status(rep, 'วัน/เวลาสอบ'), 'FAIL');
  assert.ok(JSON.stringify(rep.checks).includes('2026-12-19'));
});
t('reconcile: จับการลงทะเบียนที่หาย / จำนวนนักศึกษา / บุคลากร / ตอนที่ขาด', () => {
  let c = fresh(); c.enrollments.pop(); assert.strictEqual(status(R.reconcileCore(toDisp(mkSrc()), c), 'enrollments'), 'FAIL');
  c = fresh(); c.sections.find(s => s.course_id && s.section_key === '2569-2:900101:001:000').student_count = '99'; assert.strictEqual(status(R.reconcileCore(toDisp(mkSrc()), c), 'student_count ตรงต้นทาง'), 'FAIL');
  c = fresh(); c.persons.length = 0; assert.strictEqual(status(R.reconcileCore(toDisp(mkSrc()), c), 'persons'), 'FAIL');
  c = fresh(); c.sections.pop(); assert.strictEqual(R.reconcileCore(toDisp(mkSrc()), c).ok, false);
  c = fresh(); c.enrollments[0].student_id = 'NOPE'; assert.strictEqual(status(R.reconcileCore(toDisp(mkSrc()), c), 'FK'), 'FAIL');
});
t('reconcile: ผลลัพธ์ไม่มีชื่อ อีเมล หรือรหัสนักศึกษา', () => {
  const c = fresh(); c.exam_schedules[0].exam_date = '2026-12-19'; c.enrollments.pop();
  const txt = JSON.stringify(R.reconcileCore(toDisp(mkSrc()), c));
  ['teacher.a@example.org', 'นักศึกษา หนึ่ง', '6600000001', '6600000002', 'อาจารย์ ตัวอย่าง'].forEach(x => assert.ok(!txt.includes(x), 'รั่ว: ' + x));
});
// ---------- Phase 2.5: ห้อง + ที่นั่ง จาก PUB ----------
const mkPub = () => [
  { student_id: '6600000001', course_code: '900101', sec: '001', exam_date: '2026-12-20', start_time: '9:00', end_time: '12:00', room_code: 'R101', room_name: 'R 101', exam_round_id: '2/2569-MID' },
  { student_id: '6600000001', course_code: '900202', sec: '1', exam_date: '2026-12-20', start_time: '09:00', end_time: '12:00', room_code: 'ECB.9(คณะเศรษฐศาสตร์)', room_name: 'ECB 9', exam_round_id: '2/2569-MID' },
  { student_id: '6600000002', course_code: '900101', sec: '002', exam_date: '2026-12-20', start_time: '9:00', end_time: '12:00', room_code: 'R101', room_name: 'R 101', exam_round_id: '2/2569-MID' },
  { student_id: 'NOPE00001', course_code: '900101', sec: '001', exam_date: '2026-12-20', start_time: '9:00', end_time: '12:00', room_code: 'R101', room_name: 'R 101', exam_round_id: '2/2569-MID' }];
const withPub = () => { const c = {}, rep = R.syncCore(mkIo(mkSrc(), c, mkPub()), { dryRun: false }); return { c, rep }; };
t('PUB: สร้างห้อง (ห้องคณะอื่นถูกทำเครื่องหมายยืม) และผูกที่นั่งกับตารางสอบ', () => {
  const { c, rep } = withPub();
  assert.strictEqual(c.rooms.length, 2); const ecb = c.rooms.find(r => r.room_code.startsWith('ECB')); assert.strictEqual(ecb.is_borrowed, '1'); assert.strictEqual(ecb.owner_faculty, 'เศรษฐศาสตร์');
  // 3 ที่นั่งเข้า (รวมตอน 002 ที่ยังไม่มีตารางสอบทางการ) 1 แถวถูกปฏิเสธ (ไม่พบนักศึกษา)
  assert.strictEqual(c.exam_seat_assignments.length, 3, JSON.stringify(rep.tables.exam_seat_assignments));
  const txt = JSON.stringify(rep.rejected); assert.ok(txt.includes('ไม่พบนักศึกษา') && !txt.includes('ไม่พบตารางสอบ'));
  ['6600000001', '6600000002', 'NOPE00001'].forEach(x => assert.ok(!txt.includes(x), 'รั่ว: ' + x));
  assert.strictEqual(rep.seatRowsRejected, 1);
  const noSch = c.exam_seat_assignments.filter(x => !x.exam_schedule_id); assert.strictEqual(noSch.length, 1, 'ตอน 002 ไม่มีตารางทางการ exam_schedule_id ต้องว่าง');
  const s1 = c.exam_seat_assignments.find(x => x.exam_schedule_id); assert.strictEqual(s1.exam_date, '2026-12-20'); assert.strictEqual(s1.start_time, '09:00');
});
t('PUB: ไม่ตั้ง PUB = ข้ามขั้นห้อง/ที่นั่ง; ซิงก์ซ้ำที่นั่งได้ผลเดิม', () => {
  const c0 = {}, r0 = R.syncCore(mkIo(mkSrc(), c0), { dryRun: false }); assert.strictEqual(r0.pubSkipped, true); assert.ok(!c0.rooms);
  const { c } = withPub(); const before = JSON.stringify(c.exam_seat_assignments);
  const r2 = R.syncCore(mkIo(mkSrc(), c, mkPub()), { dryRun: false });
  assert.strictEqual(JSON.stringify(c.exam_seat_assignments), before); assert.ok(r2.tables.exam_seat_assignments.inserted === 0 && r2.tables.exam_seat_assignments.updated === 0);
  assert.ok(r2.tables.rooms.unchanged === 2);
});
t('reconcile+PUB: ผ่าน (WATCH ที่นั่งที่เข้าไม่ได้), จับห้องไม่ตรง, เทียบวัน-เวลาที่นั่งกับตารางทางการ', () => {
  const { c } = withPub(); delete c.v_exam_seat_public; /* fixture PUB นี้ไม่มีคอลัมน์ชื่อ/ป้ายรอบ จึงไม่ทดสอบการเทียบมุมมองตรงนี้ */ const d = toDisp(mkSrc());
  d.PUB_exam_seat_public = mkPub();
  let rep = R.reconcileCore(d, c); assert.strictEqual(rep.ok, true, JSON.stringify(rep.checks.filter(x => x.status === 'FAIL')));
  assert.strictEqual(status(rep, 'เข้า Core ครบ'), 'WATCH'); assert.strictEqual(status(rep, 'ห้องตรง PUB'), 'PASS'); assert.strictEqual(status(rep, 'เก็บใน Core ตรง PUB'), 'PASS');
  assert.strictEqual(status(rep, 'ยังไม่มีตารางสอบทางการ'), 'WATCH'); assert.strictEqual(status(rep, 'ต่างจากตารางสอบทางการ'), 'PASS');
  // PUB เปลี่ยนวันหลังซิงก์ -> Core ไม่ตรง PUB (FAIL) และต่างจากตารางทางการ
  const d2 = toDisp(mkSrc()); d2.PUB_exam_seat_public = mkPub(); d2.PUB_exam_seat_public[0].exam_date = '2026-12-21';
  rep = R.reconcileCore(d2, c); assert.strictEqual(status(rep, 'เก็บใน Core ตรง PUB'), 'FAIL'); assert.ok(JSON.stringify(rep.checks).includes('PUB=2026-12-21'));
  // ที่นั่งประกาศคนละเวลากับตารางทางการ -> WATCH พร้อมสถานะของตารางทางการ
  const c3 = JSON.parse(JSON.stringify(c)); const d3 = toDisp(mkSrc()); d3.PUB_exam_seat_public = mkPub(); d3.PUB_exam_seat_public[0].end_time = '11:00';
  c3.exam_seat_assignments.find(x => x.exam_schedule_id).end_time = '11:00';
  rep = R.reconcileCore(d3, c3); assert.strictEqual(status(rep, 'ต่างจากตารางสอบทางการ'), 'WATCH'); assert.ok(JSON.stringify(rep.checks).includes('byOfficialStatus'));
  const c2 = JSON.parse(JSON.stringify(c)); c2.exam_seat_assignments[0].room_id = c2.rooms.find(r => r.room_code !== 'R101').id;
  assert.strictEqual(status(R.reconcileCore(d, c2), 'ห้องตรง PUB'), 'FAIL');
  const txt = JSON.stringify(R.reconcileCore(d, c)); ['6600000001', 'นักศึกษา หนึ่ง', 'NOPE00001'].forEach(x => assert.ok(!txt.includes(x), 'รั่ว: ' + x));
});
// ---------- Phase 3a: มุมมอง v_exam_seat_public ----------
t('วันที่ภาษาไทยตรงรูปแบบ PUB', () => {
  assert.strictEqual(R.thaiLongDate('2026-10-19'), 'วันจันทร์ที่ 19 ตุลาคม 2569'); assert.strictEqual(R.thaiLongDate('2026-10-27'), 'วันอังคารที่ 27 ตุลาคม 2569');
  assert.strictEqual(R.thaiLongDate('2026-12-20'), 'วันอาทิตย์ที่ 20 ธันวาคม 2569'); assert.strictEqual(R.thaiLongDate('x'), '');
});
t('มุมมอง: 12 คอลัมน์ตาม PUB, เรียงตามวัน-เวลา, ป้ายรอบ/รหัสรอบแบบเดิม, เหมือน PUB เมื่อ PUB สร้างจาก Core', () => {
  const { c, rep } = withPub(); assert.strictEqual(rep.seatView.rows, 3); assert.strictEqual(c.v_exam_seat_public.length, 3);
  const v = c.v_exam_seat_public[0]; assert.deepStrictEqual(JSON.parse(JSON.stringify(Object.keys(v))), JSON.parse(JSON.stringify(R.CORE_TABLES.v_exam_seat_public.columns)));
  assert.strictEqual(v.exam_round_id, '2/2569-MID'); assert.strictEqual(v.round_label, 'กลางภาค 2/2569'); assert.strictEqual(v.exam_date_th, 'วันอาทิตย์ที่ 20 ธันวาคม 2569');
  const d = toDisp(mkSrc()); d.PUB_exam_seat_public = JSON.parse(JSON.stringify(c.v_exam_seat_public));
  const core = Object.assign({}, c);
  let rp = R.reconcileCore(d, core); assert.strictEqual(status(rp, 'เหมือน PUB ทุกคอลัมน์'), 'PASS');
  const d2 = JSON.parse(JSON.stringify(d)); d2.PUB_exam_seat_public[0].exam_date_th = 'วันจันทร์ที่ 21 ธันวาคม 2569'; d2.PUB_exam_seat_public[1].room_name = 'อื่น';
  rp = R.reconcileCore(d2, core); assert.strictEqual(status(rp, 'เหมือน PUB ทุกคอลัมน์'), 'FAIL');
  const txt = JSON.stringify(rp.checks.find(x => x.name.includes('เหมือน PUB ทุกคอลัมน์'))); ['6600000001', '6600000002'].forEach(x => assert.ok(!txt.includes(x), 'รั่ว: ' + x));
  const d3 = JSON.parse(JSON.stringify(d)); d3.PUB_exam_seat_public.pop(); assert.strictEqual(status(R.reconcileCore(d3, core), 'เหมือน PUB ทุกคอลัมน์'), 'FAIL');
});
t('นักศึกษาหลายภาค: ภาคใหม่สุดชนะ ค่าว่างไม่ทับค่าเดิม', () => {
  const rows = [
    { Session_ID: '1/2569', Student_ID: 'S1', Name: 'เก่า', SName: 'สกุลเก่า', Major: 'สาขา ก' },
    { Session_ID: '2/2569', Student_ID: 'S1', Name: 'ใหม่', SName: '', Major: '' },       // ภาคใหม่: ชื่อเปลี่ยน, สกุลและสาขาว่าง -> เก็บของเดิม
    { Session_ID: '1/2569', Student_ID: 'S2', Name: 'ตอนเก่า', SName: 'ก', Major: 'สาขา ข' },
    { Session_ID: '2/2568', Student_ID: 'S2', Name: 'ภาคเก่ากว่า', SName: 'ข', Major: 'สาขา ค' } // แถวภาคเก่ากว่ามาทีหลัง ต้องไม่ทับ
  ];
  const out = JSON.parse(JSON.stringify(R.buildStudents({ Students_Import: rows })));
  const by = Object.fromEntries(out.map(x => [x.student_code, x]));
  assert.deepStrictEqual(by.S1, { student_code: 'S1', given_name: 'ใหม่', surname: 'สกุลเก่า', major: 'สาขา ก' });
  assert.deepStrictEqual(by.S2, { student_code: 'S2', given_name: 'ตอนเก่า', surname: 'ก', major: 'สาขา ข' });
});
t('มุมมอง: student_name = given_name + เว้นวรรค + surname (ว่างสกุลไม่มีช่องว่างท้าย)', () => {
  const { c } = withPub(); const names = c.v_exam_seat_public.map(r => r.student_name);
  assert.ok(names.includes('นักศึกษา หนึ่ง หนึ่ง')); assert.ok(names.every(n => n === n.trim()));
});
t('มุมมอง vs PUB: ชื่อที่ทะเบียนแก้ภายหลัง = WATCH ไม่ใช่ FAIL, ชื่อต่างโดยไม่มีที่มา = FAIL, เว้นวรรคต่าง = WATCH', () => {
  const { c } = withPub(); const base = toDisp(mkSrc());
  const mk = (mut) => { const d = JSON.parse(JSON.stringify(base)); d.Students_Import.push({ Session_ID: '1/2569', Student_ID: '6600000001', Name: 'ชื่อเดิม', SName: 'สกุลเดิม', Course_Code: '900101', Sec: '001', Lab: '000', Type_Regist: 'R', Major: 'x' });
    d.PUB_exam_seat_public = JSON.parse(JSON.stringify(c.v_exam_seat_public)); mut(d.PUB_exam_seat_public); return R.reconcileCore(d, c); };
  const find = (rp) => rp.checks.find(x => x.name.includes('เหมือน PUB ทุกคอลัมน์'));
  let rp = mk(p => { p.find(r => r.student_id === '6600000001').student_name = 'ชื่อเดิม สกุลเดิม'; }); assert.strictEqual(find(rp).status, 'WATCH');
  assert.ok(find(rp).detail.studentName.seatsMatchOlderTermName >= 1 && find(rp).detail.studentName.seatsUnexplained === 0);
  rp = mk(p => { p[0].student_name = 'ชื่อที่ไม่มีที่มา'; }); assert.strictEqual(find(rp).status, 'FAIL');
  rp = mk(p => { const r = p.find(x => x.student_id === '6600000002'); r.student_name = r.student_name.replace(' ', '  '); }); assert.strictEqual(find(rp).status, 'WATCH');
  rp = mk(p => { p[0].room_name = 'อื่น'; }); assert.strictEqual(find(rp).status, 'FAIL');
  const txt = JSON.stringify(find(mk(p => { p[0].student_name = 'ชื่อที่ไม่มีที่มา'; }))); ['6600000001', '6600000002', 'ชื่อที่ไม่มีที่มา', 'สกุลเดิม'].forEach(x => assert.ok(!txt.includes(x), 'รั่ว: ' + x));
});

// ---------- Phase 3b-1: ตัวเผยแพร่ ----------
const PP = vm.runInContext('planPublish', ctx), PUBCOLS = vm.runInContext('PUB_COLUMNS', ctx);
const mkView = () => { const { c } = withPub(); return JSON.parse(JSON.stringify(c.v_exam_seat_public)); };
t('เผยแพร่: คอลัมน์ตรงกับมุมมองและ 12 คอลัมน์แบบ PUB', () => {
  assert.deepStrictEqual(JSON.parse(JSON.stringify(PUBCOLS)), JSON.parse(JSON.stringify(R.CORE_TABLES.v_exam_seat_public.columns)));
  const v = mkView(), label = v[0].round_label, p = PP(v, [], { roundLabel: label });
  assert.ok(p.ok, JSON.stringify(p.errors)); assert.strictEqual(p.rows.length, v.length); assert.strictEqual(p.rows[0].length, 12);
  assert.strictEqual(p.stats.added, v.length);
});
t('เผยแพร่: รันซ้ำกับผลเดิม = ไม่มีอะไรเปลี่ยน', () => {
  const v = mkView(), label = v[0].round_label, p1 = PP(v, [], { roundLabel: label });
  const existing = p1.rows.map(r => Object.fromEntries(PUBCOLS.map((c, i) => [c, r[i]])));
  const p2 = PP(v, existing, { roundLabel: label });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(p2.stats)), { total: v.length, added: 0, changed: 0, unchanged: v.length, removed: 0 }); assert.strictEqual(p2.warnings.length, 0);
});
t('เผยแพร่: ไม่ระบุรอบ/รอบที่ไม่มี/แถวซ้ำ/แถวขาดข้อมูล = ไม่ผ่าน', () => {
  const v = mkView(), label = v[0].round_label;
  assert.ok(!PP(v, [], {}).ok); assert.ok(!PP(v, [], { roundLabel: 'ไม่มีรอบนี้' }).ok);
  assert.ok(!PP(v.concat([v[0]]), [], { roundLabel: label }).ok);
  const bad = JSON.parse(JSON.stringify(v)); bad[0].room_name = ''; assert.ok(!PP(bad, [], { roundLabel: label }).ok);
});
t('เผยแพร่: guard ต้นทางหายเกิน 50% (เมื่อ PUB เดิม >= 20 แถว) และเตือนแถวเปลี่ยน/หาย', () => {
  const big = []; for (let i = 0; i < 30; i++) big.push({ student_id: 'S' + i, student_name: 'ก', course_code: '900101', sec: '001', exam_date: '2026-12-20', exam_date_th: 'x', start_time: '09:00', end_time: '12:00', room_code: 'R', room_name: 'ห้อง', exam_round_id: 'x', round_label: 'รอบ ก' });
  assert.ok(!PP(big.slice(0, 10), big, { roundLabel: 'รอบ ก' }).ok);
  const mod = JSON.parse(JSON.stringify(big.slice(0, 25))); mod[0].student_name = 'ข';
  const p = PP(mod, big, { roundLabel: 'รอบ ก' });
  assert.ok(p.ok); assert.strictEqual(p.stats.changed, 1); assert.strictEqual(p.stats.removed, 5); assert.strictEqual(p.warnings.length, 2);
});
t('เผยแพร่: ข้อความ errors/warnings ไม่มีรหัสนักศึกษาหรือชื่อ', () => {
  const v = mkView(), label = v[0].round_label, bad = JSON.parse(JSON.stringify(v)); bad[0].room_name = '';
  const txt = JSON.stringify(PP(bad, [], { roundLabel: label }).errors.concat(PP(v, [], { roundLabel: label }).warnings));
  v.forEach(r => { assert.ok(!txt.includes(r.student_id)); assert.ok(!txt.includes(r.student_name)); });
});

// ---------- DDL MySQL (สร้างจาก dictionary) ----------
t('DDL MySQL: มีทุกตารางและทุกคอลัมน์ของ Schema.gs (ยกเว้นมุมมอง) และตรงกับที่ gen-mysql.js สร้าง', () => {
  require('child_process').execFileSync(process.execPath, [path.join(__dirname, 'gen-mysql.js')]);
  const sql = fs.readFileSync(path.join(__dirname, '../docs/central-data-mysql.sql'), 'utf8');
  for (const [name, d] of Object.entries(R.CORE_TABLES)) {
    if (d.derived) continue;
    const m = sql.match(new RegExp('CREATE TABLE `' + name + '` \\(([\\s\\S]*?)\\) ENGINE'));
    assert.ok(m, 'ไม่มีตาราง ' + name);
    d.columns.forEach(c => assert.ok(m[1].includes('`' + c + '` '), name + '.' + c + ' ไม่มีใน DDL'));
  }
  assert.ok(!/(student_code|email)\s*=\s*'/.test(sql));
});
console.log('\nผ่านทั้งหมด ' + n + ' เคส');
