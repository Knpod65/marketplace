-- สร้างอัตโนมัติจาก docs/central-data-dictionary.md ด้วย: node central-core/gen-mysql.js  (ห้ามแก้มือ)
-- ใช้ตรวจ schema/เป็นต้นแบบ Laravel migration · ไม่มีข้อมูลจริง · มุมมอง v_exam_seat_public ยังไม่สร้างที่นี่ (วันที่ไทยทำที่ชั้นแอป)

SET NAMES utf8mb4;

CREATE TABLE `terms` (
  `id` CHAR(26) NOT NULL,
  `academic_year` SMALLINT NOT NULL,
  `semester` TINYINT NOT NULL,
  `starts_on` DATE NULL,
  `ends_on` DATE NULL,
  `status` VARCHAR(16) NOT NULL,
  CONSTRAINT `ck_terms_status` CHECK (`status` IN ('planned','active','closed')),
  `source_term_id` VARCHAR(40) NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_terms_natural` (`academic_year`,`semester`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `exam_rounds` (
  `id` CHAR(26) NOT NULL,
  `term_id` CHAR(26) NOT NULL,
  `code` VARCHAR(32) NOT NULL,
  `round_type` VARCHAR(8) NOT NULL,
  CONSTRAINT `ck_exam_rounds_round_type` CHECK (`round_type` IN ('MID','FINAL','OTHER')),
  `name` VARCHAR(120) NOT NULL,
  `open_at` TIME NULL,
  `close_at` TIME NULL,
  `files_close_at` TIME NULL,
  `phase` VARCHAR(16) NOT NULL,
  CONSTRAINT `ck_exam_rounds_phase` CHECK (`phase` IN ('collect','files','closed')),
  `phase_mode` VARCHAR(8) NOT NULL,
  CONSTRAINT `ck_exam_rounds_phase_mode` CHECK (`phase_mode` IN ('auto','manual')),
  `status` VARCHAR(16) NOT NULL,
  CONSTRAINT `ck_exam_rounds_status` CHECK (`status` IN ('open','paused','closed')),
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_exam_rounds_code` (`code`),
  CONSTRAINT `fk_exam_rounds_term_id` FOREIGN KEY (`term_id`) REFERENCES `terms` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `persons` (
  `id` CHAR(26) NOT NULL,
  `email` VARCHAR(190) NOT NULL,
  `display_name` VARCHAR(190) NOT NULL,
  `unit` VARCHAR(190) NULL,
  `mobile` VARCHAR(32) NULL,
  `person_type` VARCHAR(16) NOT NULL,
  CONSTRAINT `ck_persons_person_type` CHECK (`person_type` IN ('faculty','support')),
  `is_active` TINYINT(1) NOT NULL,
  `source_system` VARCHAR(16) NOT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `deleted_at` TIMESTAMP NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_persons_email` (`email`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `students` (
  `id` CHAR(26) NOT NULL,
  `student_code` VARCHAR(16) NOT NULL,
  `given_name` VARCHAR(190) NOT NULL,
  `surname` VARCHAR(190) NULL,
  `major` VARCHAR(120) NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `deleted_at` TIMESTAMP NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_students_student_code` (`student_code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `courses` (
  `id` CHAR(26) NOT NULL,
  `course_code` VARCHAR(16) NOT NULL,
  `title_th` VARCHAR(255) NOT NULL,
  `title_en` VARCHAR(255) NULL,
  `credits` VARCHAR(8) NULL,
  `course_tag` VARCHAR(32) NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_courses_course_code` (`course_code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `import_batches` (
  `id` CHAR(26) NOT NULL,
  `source_system` VARCHAR(16) NOT NULL,
  `target_table` VARCHAR(40) NOT NULL,
  `started_at` TIMESTAMP NULL,
  `finished_at` TIMESTAMP NULL,
  `rows_read` INT NOT NULL,
  `rows_written` INT NOT NULL,
  `rows_rejected` INT NOT NULL,
  `status` VARCHAR(16) NOT NULL,
  CONSTRAINT `ck_import_batches_status` CHECK (`status` IN ('running','ok','failed','partial')),
  `note` VARCHAR(500) NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `sections` (
  `id` CHAR(26) NOT NULL,
  `term_id` CHAR(26) NOT NULL,
  `course_id` CHAR(26) NOT NULL,
  `sec` VARCHAR(8) NOT NULL,
  `lab` VARCHAR(8) NOT NULL,
  `section_key` VARCHAR(64) NOT NULL,
  `legacy_section_key` VARCHAR(64) NOT NULL,
  `course_type` VARCHAR(16) NULL,
  `student_count` INT NOT NULL,
  `is_manual` TINYINT(1) NOT NULL,
  `is_excluded` TINYINT(1) NOT NULL,
  `exclusion_reason` VARCHAR(255) NULL,
  `import_batch_id` CHAR(26) NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `deleted_at` TIMESTAMP NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_sections_section_key` (`section_key`),
  UNIQUE KEY `uq_sections_legacy_section_key` (`legacy_section_key`),
  UNIQUE KEY `uq_sections_natural` (`term_id`,`course_id`,`sec`,`lab`),
  CONSTRAINT `fk_sections_term_id` FOREIGN KEY (`term_id`) REFERENCES `terms` (`id`),
  CONSTRAINT `fk_sections_course_id` FOREIGN KEY (`course_id`) REFERENCES `courses` (`id`),
  CONSTRAINT `fk_sections_import_batch_id` FOREIGN KEY (`import_batch_id`) REFERENCES `import_batches` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `section_instructors` (
  `id` CHAR(26) NOT NULL,
  `section_id` CHAR(26) NOT NULL,
  `person_id` CHAR(26) NULL,
  `raw_name` VARCHAR(190) NULL,
  `role` VARCHAR(12) NOT NULL,
  CONSTRAINT `ck_section_instructors_role` CHECK (`role` IN ('lecturer','co')),
  `teach_fraction` DECIMAL(5,4) NOT NULL,
  `student_share` INT NULL,
  `match_method` VARCHAR(16) NULL,
  CONSTRAINT `ck_section_instructors_match_method` CHECK (`match_method` IN ('email','name','alias','manual','none')),
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_section_instructors_natural` (`section_id`,`person_id`,`role`),
  CONSTRAINT `fk_section_instructors_section_id` FOREIGN KEY (`section_id`) REFERENCES `sections` (`id`),
  CONSTRAINT `fk_section_instructors_person_id` FOREIGN KEY (`person_id`) REFERENCES `persons` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `enrollments` (
  `id` CHAR(26) NOT NULL,
  `section_id` CHAR(26) NOT NULL,
  `student_id` CHAR(26) NOT NULL,
  `registration_type` VARCHAR(16) NULL,
  `import_batch_id` CHAR(26) NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `deleted_at` TIMESTAMP NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_enrollments_natural` (`section_id`,`student_id`),
  CONSTRAINT `fk_enrollments_section_id` FOREIGN KEY (`section_id`) REFERENCES `sections` (`id`),
  CONSTRAINT `fk_enrollments_student_id` FOREIGN KEY (`student_id`) REFERENCES `students` (`id`),
  CONSTRAINT `fk_enrollments_import_batch_id` FOREIGN KEY (`import_batch_id`) REFERENCES `import_batches` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `rooms` (
  `id` CHAR(26) NOT NULL,
  `room_code` VARCHAR(32) NOT NULL,
  `name` VARCHAR(120) NOT NULL,
  `building` VARCHAR(80) NULL,
  `floor` VARCHAR(8) NULL,
  `zone` VARCHAR(8) NULL,
  `owner_faculty` VARCHAR(120) NULL,
  `is_borrowed` TINYINT(1) NOT NULL,
  `capacity` INT NULL,
  `exam_capacity` INT NULL,
  `opener_side` VARCHAR(8) NULL,
  CONSTRAINT `ck_rooms_opener_side` CHECK (`opener_side` IN ('ours','theirs')),
  `contact_name` VARCHAR(190) NULL,
  `contact_phone` VARCHAR(190) NULL,
  `notes` VARCHAR(500) NULL,
  `is_active` TINYINT(1) NOT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_rooms_room_code` (`room_code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `exam_schedules` (
  `id` CHAR(26) NOT NULL,
  `exam_round_id` CHAR(26) NOT NULL,
  `section_id` CHAR(26) NOT NULL,
  `exam_date` DATE NOT NULL,
  `start_time` TIME NOT NULL,
  `end_time` TIME NOT NULL,
  `exam_mode` VARCHAR(8) NOT NULL,
  CONSTRAINT `ck_exam_schedules_exam_mode` CHECK (`exam_mode` IN ('onsite','online')),
  `is_central` TINYINT(1) NOT NULL,
  `status` VARCHAR(12) NOT NULL,
  CONSTRAINT `ck_exam_schedules_status` CHECK (`status` IN ('draft','proposed','confirmed','locked','cancelled')),
  `locked_by_person_id` CHAR(26) NULL,
  `locked_at` TIME NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_exam_schedules_natural` (`exam_round_id`,`section_id`),
  CONSTRAINT `fk_exam_schedules_exam_round_id` FOREIGN KEY (`exam_round_id`) REFERENCES `exam_rounds` (`id`),
  CONSTRAINT `fk_exam_schedules_section_id` FOREIGN KEY (`section_id`) REFERENCES `sections` (`id`),
  CONSTRAINT `fk_exam_schedules_locked_by_person_id` FOREIGN KEY (`locked_by_person_id`) REFERENCES `persons` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `exam_seat_assignments` (
  `id` CHAR(26) NOT NULL,
  `exam_round_id` CHAR(26) NOT NULL,
  `section_id` CHAR(26) NOT NULL,
  `student_id` CHAR(26) NOT NULL,
  `room_id` CHAR(26) NOT NULL,
  `exam_date` DATE NOT NULL,
  `start_time` TIME NOT NULL,
  `end_time` TIME NOT NULL,
  `exam_schedule_id` CHAR(26) NULL,
  `seat_no` VARCHAR(8) NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_exam_seat_assignments_natural` (`exam_round_id`,`section_id`,`student_id`),
  CONSTRAINT `fk_exam_seat_assignments_exam_round_id` FOREIGN KEY (`exam_round_id`) REFERENCES `exam_rounds` (`id`),
  CONSTRAINT `fk_exam_seat_assignments_section_id` FOREIGN KEY (`section_id`) REFERENCES `sections` (`id`),
  CONSTRAINT `fk_exam_seat_assignments_student_id` FOREIGN KEY (`student_id`) REFERENCES `students` (`id`),
  CONSTRAINT `fk_exam_seat_assignments_room_id` FOREIGN KEY (`room_id`) REFERENCES `rooms` (`id`),
  CONSTRAINT `fk_exam_seat_assignments_exam_schedule_id` FOREIGN KEY (`exam_schedule_id`) REFERENCES `exam_schedules` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `app_roles` (
  `id` CHAR(26) NOT NULL,
  `person_id` CHAR(26) NOT NULL,
  `app` VARCHAR(16) NOT NULL,
  `role` VARCHAR(16) NOT NULL,
  `is_active` TINYINT(1) NOT NULL,
  `valid_from` DATE NULL,
  `valid_to` DATE NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_app_roles_natural` (`person_id`,`app`,`role`),
  CONSTRAINT `fk_app_roles_person_id` FOREIGN KEY (`person_id`) REFERENCES `persons` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `audit_logs` (
  `id` CHAR(26) NOT NULL,
  `actor_person_id` CHAR(26) NULL,
  `action` VARCHAR(40) NOT NULL,
  `entity_table` VARCHAR(40) NOT NULL,
  `entity_id` CHAR(26) NULL,
  `old_value` JSON NULL,
  `new_value` JSON NULL,
  `reason` VARCHAR(500) NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  CONSTRAINT `fk_audit_logs_actor_person_id` FOREIGN KEY (`actor_person_id`) REFERENCES `persons` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `instructor_aliases` (
  `id` CHAR(26) NOT NULL,
  `alias_name` VARCHAR(190) NOT NULL,
  `person_id` CHAR(26) NOT NULL,
  `note` VARCHAR(255) NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_instructor_aliases_alias_name` (`alias_name`),
  CONSTRAINT `fk_instructor_aliases_person_id` FOREIGN KEY (`person_id`) REFERENCES `persons` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `config` (
  `key` VARCHAR(64) NOT NULL,
  `value` TEXT NULL,
  `description` VARCHAR(255) NULL,
  `updated_by` CHAR(26) NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`key`),
  CONSTRAINT `fk_config_updated_by` FOREIGN KEY (`updated_by`) REFERENCES `persons` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
