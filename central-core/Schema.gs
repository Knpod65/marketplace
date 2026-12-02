/**
 * Schema.gs — นิยามตาราง Core (ต้องตรงกับ docs/central-data-dictionary.md ทุกตัวอักษร)
 * file: 'public' = ไม่มีข้อมูลบุคคล · 'private' = มีข้อมูลบุคคล (สิทธิ์เข้าถึงแคบกว่า)
 * softDelete: ตารางที่มีคอลัมน์ deleted_at
 * ใช้ได้ทั้งใน Apps Script และ Node (ดูท้ายไฟล์)
 */
var CORE_TABLES = {
  terms: { file: 'public', softDelete: false, columns: [
    'id', 'academic_year', 'semester', 'starts_on', 'ends_on', 'status', 'source_term_id', 'created_at', 'updated_at'] },
  exam_rounds: { file: 'public', softDelete: false, columns: [
    'id', 'term_id', 'code', 'round_type', 'name', 'open_at', 'close_at', 'files_close_at',
    'phase', 'phase_mode', 'status', 'created_at', 'updated_at'] },
  courses: { file: 'public', softDelete: false, columns: [
    'id', 'course_code', 'title_th', 'title_en', 'credits', 'course_tag', 'created_at', 'updated_at'] },
  sections: { file: 'public', softDelete: true, columns: [
    'id', 'term_id', 'course_id', 'sec', 'lab', 'section_key', 'legacy_section_key', 'course_type', 'student_count',
    'is_manual', 'is_excluded', 'exclusion_reason', 'import_batch_id', 'created_at', 'updated_at', 'deleted_at'] },
  rooms: { file: 'public', softDelete: false, columns: [
    'id', 'room_code', 'name', 'building', 'floor', 'zone', 'owner_faculty', 'is_borrowed', 'capacity',
    'exam_capacity', 'opener_side', 'contact_name', 'contact_phone', 'notes', 'is_active', 'created_at', 'updated_at'] },
  exam_schedules: { file: 'public', softDelete: false, columns: [
    'id', 'exam_round_id', 'section_id', 'exam_date', 'start_time', 'end_time', 'exam_mode', 'is_central',
    'status', 'locked_by_person_id', 'locked_at', 'created_at', 'updated_at'] },
  import_batches: { file: 'public', softDelete: false, columns: [
    'id', 'source_system', 'target_table', 'started_at', 'finished_at', 'rows_read', 'rows_written',
    'rows_rejected', 'status', 'note', 'created_at', 'updated_at'] },
  config: { file: 'public', softDelete: false, columns: ['key', 'value', 'description', 'updated_by', 'created_at', 'updated_at'] },

  persons: { file: 'private', softDelete: true, columns: [
    'id', 'email', 'display_name', 'unit', 'mobile', 'person_type', 'is_active', 'source_system',
    'created_at', 'updated_at', 'deleted_at'] },
  students: { file: 'private', softDelete: true, columns: [
    'id', 'student_code', 'full_name', 'short_name', 'major', 'created_at', 'updated_at', 'deleted_at'] },
  enrollments: { file: 'private', softDelete: true, columns: [
    'id', 'section_id', 'student_id', 'registration_type', 'import_batch_id', 'created_at', 'updated_at', 'deleted_at'] },
  section_instructors: { file: 'private', softDelete: false, columns: [
    'id', 'section_id', 'person_id', 'raw_name', 'role', 'teach_fraction', 'student_share', 'match_method',
    'created_at', 'updated_at'] },
  instructor_aliases: { file: 'private', softDelete: false, columns: [
    'id', 'alias_name', 'person_id', 'note', 'created_at', 'updated_at'] },
  exam_seat_assignments: { file: 'private', softDelete: false, columns: [
    'id', 'exam_round_id', 'section_id', 'student_id', 'room_id', 'exam_date', 'start_time', 'end_time',
    'exam_schedule_id', 'seat_no', 'created_at', 'updated_at'] },
  // มุมมองสำหรับหน้าค้นหา/รายงานผล: คอลัมน์เหมือน PUB_Search.exam_seat_public ทุกตัว (ซิงก์สร้างใหม่ทั้งชีตทุกครั้ง ไม่ใช่ตารางต้นทาง)
  v_exam_seat_public: { file: 'private', softDelete: false, derived: true, columns: [
    'student_id', 'student_name', 'course_code', 'sec', 'exam_date', 'exam_date_th', 'start_time', 'end_time',
    'room_code', 'room_name', 'exam_round_id', 'round_label'] },
  app_roles: { file: 'private', softDelete: false, columns: [
    'id', 'person_id', 'app', 'role', 'is_active', 'valid_from', 'valid_to', 'created_at', 'updated_at'] },
  audit_logs: { file: 'private', softDelete: false, columns: [
    'id', 'actor_person_id', 'action', 'entity_table', 'entity_id', 'old_value', 'new_value', 'reason', 'created_at'] }
};

/** คีย์ธรรมชาติ (UNIQUE) ของแต่ละตาราง ใช้ upsert */
var CORE_NATURAL_KEYS = {
  terms: ['academic_year', 'semester'],
  exam_rounds: ['code'],
  courses: ['course_code'],
  sections: ['section_key'],
  exam_schedules: ['exam_round_id', 'section_id'],
  rooms: ['room_code'],
  exam_seat_assignments: ['exam_round_id', 'section_id', 'student_id'],
  persons: ['email'],
  students: ['student_code'],
  enrollments: ['section_id', 'student_id'],
  section_instructors: ['section_id', 'person_id', 'raw_name', 'role']
};

var CORE_ENUMS = {
  round_type: ['MID', 'FINAL', 'OTHER'],
  phase: ['collect', 'files', 'closed'],
  phase_mode: ['auto', 'manual'],
  person_type: ['faculty', 'support'],
  instructor_role: ['lecturer', 'co'],
  match_method: ['email', 'name', 'alias', 'manual', 'none'],
  exam_mode: ['onsite', 'online'],
  schedule_status: ['draft', 'proposed', 'confirmed', 'locked', 'cancelled'],
  batch_status: ['running', 'ok', 'failed', 'partial']
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { CORE_TABLES: CORE_TABLES, CORE_NATURAL_KEYS: CORE_NATURAL_KEYS, CORE_ENUMS: CORE_ENUMS };
}
