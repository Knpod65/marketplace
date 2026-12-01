/**
 * Transform.gs — ฟังก์ชันล้วน (ไม่แตะ Sheets) ของ ETL Phase 1
 * ใช้ได้ทั้งใน Apps Script และ Node (ทดสอบด้วย node test.js)
 * ห้ามมีข้อมูลบุคคลจริงในไฟล์นี้หรือในเทสต์
 */

var ULID_ALPHABET_ = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** ULID 26 ตัว: เวลา 10 ตัว + สุ่ม 16 ตัว  rand() ต้องคืนค่า [0,1) */
function newUlid(nowMs, rand) {
  var r = rand || Math.random;
  var t = Math.floor(nowMs === undefined ? Date.now() : nowMs), time = '';
  for (var i = 0; i < 10; i++) { time = ULID_ALPHABET_.charAt(t % 32) + time; t = Math.floor(t / 32); }
  var tail = '';
  for (var j = 0; j < 16; j++) tail += ULID_ALPHABET_.charAt(Math.floor(r() * 32));
  return time + tail;
}

function normalizeSectionPart(value) {
  var text = String(value === null || value === undefined ? '' : value).trim();
  if (!text || /^0+$/.test(text)) return '000';
  if (/^\d+$/.test(text)) {
    var n = String(parseInt(text, 10));
    return n.length >= 3 ? n : ('000' + n).slice(-3);
  }
  var safe = text.replace(/[^A-Za-z0-9._-]+/g, '').slice(0, 16);
  return safe || '000';
}

function normalizeEmail(value) { return String(value === null || value === undefined ? '' : value).trim().toLowerCase(); }
function normalizeText(value) { return String(value === null || value === undefined ? '' : value).trim(); }

/** "2/2569" -> {semester:2, academicYear:2569}; รูปอื่น -> null */
function parseTermId(value) {
  var m = String(value || '').trim().match(/^([1-3])\/(\d{4})$/);
  return m ? { semester: Number(m[1]), academicYear: Number(m[2]) } : null;
}

/**
 * Google Sheets แปลงข้อความ '1/2569' เป็นวันที่ (ม.ค. 2569) เมื่อมีคนพิมพ์เอง — e-EXAM มี normalizeTermId_ แก้ไว้
 * ตอนอ่านเรามักได้ 'yyyy-MM-dd' ที่เลื่อนเป็นวันสุดท้ายของเดือนก่อน (เช่น 2568-12-31) จึงปัดวันที่ >= 16 ไปเดือนถัดไป
 * คืน 'M/yyyy' ถ้าเป็นภาคที่ถูกต้อง ไม่เช่นนั้นคืนข้อความเดิม
 */
function coerceTermText(value) {
  var text = String(value === null || value === undefined ? '' : value).trim();
  if (parseTermId(text)) return text;
  var m = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return text;
  var y = Number(m[1]), mo = Number(m[2]);
  if (Number(m[3]) >= 16) { mo += 1; if (mo > 12) { mo = 1; y += 1; } }
  var t = mo + '/' + y;
  return parseTermId(t) ? t : text;
}

/** "2/2569-MID" -> {termId:'2/2569', roundType:'MID', code:'2569-2-MID'} */
function parseRoundId(value) {
  var m = String(value || '').trim().match(/^([1-3]\/\d{4})-(MID|FINAL)$/i);
  if (!m) return null;
  var term = parseTermId(m[1]);
  var type = m[2].toUpperCase();
  return { termId: m[1], roundType: type, code: term.academicYear + '-' + term.semester + '-' + type };
}

/** คีย์ตอนมาตรฐานของ Core */
function coreSectionKey(term, courseCode, sec, lab) {
  return term.academicYear + '-' + term.semester + ':' + normalizeText(courseCode) + ':' +
    normalizeSectionPart(sec) + ':' + normalizeSectionPart(lab);
}

/** คีย์เดิมของ e-EXAM: termId|course|sec|lab */
function legacySectionKey(termId, courseCode, sec, lab) {
  return [normalizeText(termId), normalizeText(courseCode), normalizeSectionPart(sec), normalizeSectionPart(lab)].join('|');
}

/** คีย์เดิมของ e-EXAM ขึ้นต้นด้วยภาค ('2/2569|...') หรือรหัสรอบ ('2/2569-MID|...') -> ได้ termId เสมอ */
function parseLegacySectionKey(key) {
  var p = String(key || '').split('|');
  if (p.length !== 4) return null;
  var round = parseRoundId(p[0]), termId = round ? round.termId : (parseTermId(p[0]) ? p[0].trim() : '');
  if (!termId) return null;
  return { termId: termId, roundId: round ? p[0].trim() : '', courseCode: p[1], sec: p[2], lab: p[3] };
}

/** ทำคีย์เดิมให้เป็นรูปมาตรฐานเดียว (ภาค|วิชา|sec|lab) เพื่อเทียบกันได้ไม่ว่าต้นทางใช้รูปไหน */
function canonicalLegacyKey(key) {
  var k = parseLegacySectionKey(key);
  return k ? legacySectionKey(k.termId, k.courseCode, k.sec, k.lab) : '';
}

/** กันสูตรแฝงก่อนเขียนชีต (= + - @ tab CR) เลขลบ/เบอร์ +66 ไม่ถูกแตะ */
function neutralizeFormula(value) {
  if (typeof value !== 'string' || !value) return value;
  if (!/^[=+\-@\t\r]/.test(value)) return value;
  if (/^[+-]?\d+(\.\d+)?$/.test(value)) return value;
  return "'" + value;
}

// ไม่สนตัวพิมพ์: ต้นทางใช้ Start_Time / Open_At / Exam_Date  ส่วน Core ใช้ snake_case ตัวเล็ก
function isTimestampColumn(h) { return /_at$/i.test(h); }
function isDateColumn(h) { return /_(date|on)$/i.test(h) || h === 'valid_from' || h === 'valid_to'; }
function isTimeColumn(h) { return /_time$/i.test(h); }
var BOOLEAN_COLUMNS_ = { is_manual: 1, is_excluded: 1, is_central: 1, is_borrowed: 1, is_active: 1 };

/** 'dd/MM/yyyy HH:mm' (เวลาไทย) -> ISO UTC; 'dd/MM/yyyy' -> 'yyyy-MM-dd'; อื่นๆ -> null */
function parseDisplayDate(text, withTime) {
  var m = String(text).trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ T](\d{1,2}):(\d{2})(?::\d{2})?)?$/);
  if (!m) return null;
  var z = function (n) { return ('0' + n).slice(-2); };
  var ymd = m[3] + '-' + z(m[2]) + '-' + z(m[1]);
  if (!withTime) return ymd;
  var d = new Date(ymd + 'T' + z(m[4] || 0) + ':' + z(m[5] || 0) + ':00+07:00');
  return isNaN(d.getTime()) ? null : d.toISOString();
}

/** ค่าจากเซลล์ -> ข้อความมาตรฐาน (fmt(date, pattern) ฉีดมาจาก Utilities.formatDate) */
function cellToText(header, value, fmt) {
  if (value === null || value === undefined) return '';
  var isDate = Object.prototype.toString.call(value) === '[object Date]';
  if (isDate) {
    if (isNaN(value.getTime())) return '';
    if (isTimestampColumn(header)) return value.toISOString();
    if (isTimeColumn(header)) return fmt(value, 'HH:mm');
    return fmt(value, 'yyyy-MM-dd');
  }
  if (typeof value === 'boolean') return value ? '1' : '0';
  if (BOOLEAN_COLUMNS_[header]) {
    var b = String(value).trim().toLowerCase();
    return (b === 'true' || b === '1') ? '1' : (b === 'false' || b === '0' || b === '' ? '0' : String(value));
  }
  var text = String(value).trim();
  if (isTimestampColumn(header)) {
    var iso = parseDisplayDate(text, true);
    if (iso) return iso;
  } else if (isDateColumn(header)) {
    var day = parseDisplayDate(text, false);
    if (day) return day;
  }
  if (isTimeColumn(header)) {
    var t = text.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
    if (t) return ('0' + t[1]).slice(-2) + ':' + t[2];
  }
  return text;
}

/** ข้อความมาตรฐาน -> ค่าที่จะเขียนลงเซลล์ */
function textToCell(header, text) {
  if (text === '' || text === null || text === undefined) return '';
  if (isTimestampColumn(header)) {
    var d = new Date(text);
    return isNaN(d.getTime()) ? neutralizeFormula(text) : d;
  }
  if (isDateColumn(header)) {
    var m = String(text).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    // new Date(y,m,d) ใช้เขตเวลาของโปรเจกต์ (Asia/Bangkok) = เที่ยงคืนไทย
    return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : neutralizeFormula(text);
  }
  return neutralizeFormula(text);
}

/** ตรวจหัวคอลัมน์ตามชื่อ (ไม่ใช้ตำแหน่ง) คืนรายการคอลัมน์ที่ขาด */
function missingHeaders(actualHeaders, requiredHeaders) {
  var have = {};
  actualHeaders.forEach(function (h) { have[String(h).trim()] = true; });
  return requiredHeaders.filter(function (h) { return !have[h]; });
}

function rowKey(row, keyColumns) {
  return keyColumns.map(function (c) { return String(row[c] === undefined || row[c] === null ? '' : row[c]); }).join('␟');
}

/**
 * วางแผน upsert (idempotent)
 *  existing: แถวเดิมใน Core (object, ข้อความมาตรฐาน)  incoming: แถวใหม่จากต้นทาง (ยังไม่มี id)
 *  opts: { keyColumns, compareColumns, now (ISO), newId(), softDelete (bool),
 *          onMissing(row) -> row|null  (null = คงไว้เฉยๆ), guard {minRatio, minRows} }
 * คืน { rows, stats:{inserted,updated,unchanged,removed,restored} }
 */
function planUpsert(existing, incoming, opts) {
  var keyCols = opts.keyColumns, cmp = opts.compareColumns, now = opts.now;
  var guard = opts.guard || { minRatio: 0.5, minRows: 20 };
  var activeExisting = existing.filter(function (r) { return !r.deleted_at; }).length;
  if (activeExisting >= guard.minRows && incoming.length < activeExisting * guard.minRatio) {
    throw new Error('ยกเลิก: ข้อมูลต้นทางเหลือ ' + incoming.length + ' แถว จากเดิม ' + activeExisting +
      ' (น้อยกว่า ' + Math.round(guard.minRatio * 100) + '%) กันไม่ให้ล้างข้อมูลดี');
  }
  var byKey = {};
  existing.forEach(function (r) { byKey[rowKey(r, keyCols)] = r; });
  var seen = {}, out = [], st = { inserted: 0, updated: 0, unchanged: 0, removed: 0, restored: 0 };

  incoming.forEach(function (row) {
    var k = rowKey(row, keyCols);
    if (seen[k]) return; // ซ้ำในต้นทาง: ใช้แถวแรก
    seen[k] = true;
    var old = byKey[k];
    if (!old) {
      var fresh = {};
      Object.keys(row).forEach(function (c) { fresh[c] = row[c]; });
      fresh.id = opts.newId();
      fresh.created_at = now; fresh.updated_at = now;
      if (opts.softDelete) fresh.deleted_at = '';
      out.push(fresh); st.inserted++;
      return;
    }
    var diffs = cmp.filter(function (c) { return String(old[c] === undefined ? '' : old[c]) !== String(row[c] === undefined ? '' : row[c]); });
    var changed = diffs.length > 0;
    if (changed) {
      // วินิจฉัย: คอลัมน์ไหนต่างบ่อย + ตัวอย่างค่า (เฉพาะคอลัมน์ที่ opts.sample อนุญาต เช่น วัน/เวลา ห้ามเอาชื่อคน)
      st.changed = st.changed || {}; st.samples = st.samples || {};
      diffs.forEach(function (c) {
        st.changed[c] = (st.changed[c] || 0) + 1;
        if (opts.sample && opts.sample(c) && !st.samples[c]) st.samples[c] = [String(old[c]).slice(0, 40), String(row[c]).slice(0, 40)];
      });
    }
    var revived = opts.softDelete && old.deleted_at;
    var next = {};
    Object.keys(old).forEach(function (c) { next[c] = old[c]; });
    if (changed || revived) {
      cmp.forEach(function (c) { next[c] = row[c] === undefined ? '' : row[c]; });
      next.updated_at = now;
      if (revived) { next.deleted_at = ''; st.restored++; } else st.updated++;
    } else st.unchanged++;
    out.push(next);
  });

  existing.forEach(function (r) {
    if (seen[rowKey(r, keyCols)]) return;
    if (opts.dropMissing) return; // ตารางที่ต้องเป็นภาพล่าสุดของต้นทางเท่านั้น (เช่น ผู้สอนต่อตอน)
    if (opts.onMissing) {
      var m = opts.onMissing(r, now);
      if (m && m !== r) { if (!r.deleted_at && m.deleted_at) st.removed++; out.push(m); return; }
    }
    out.push(r);
  });
  return { rows: out, stats: st };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    newUlid: newUlid, normalizeSectionPart: normalizeSectionPart, normalizeEmail: normalizeEmail,
    normalizeText: normalizeText, parseTermId: parseTermId, coerceTermText: coerceTermText, parseRoundId: parseRoundId,
    coreSectionKey: coreSectionKey, legacySectionKey: legacySectionKey, parseLegacySectionKey: parseLegacySectionKey, canonicalLegacyKey: canonicalLegacyKey, parseDisplayDate: parseDisplayDate,
    neutralizeFormula: neutralizeFormula, cellToText: cellToText, textToCell: textToCell,
    missingHeaders: missingHeaders, rowKey: rowKey, planUpsert: planUpsert
  };
}
