// สร้าง DDL ของ MySQL จาก docs/central-data-dictionary.md:  node central-core/gen-mysql.js  ->  docs/central-data-mysql.sql
// ไม่ต้องติดตั้งอะไร · ไม่มีข้อมูลจริง · ใช้ได้ทั้งตรวจ schema และเป็นต้นแบบ Laravel migration
const fs = require('fs'), path = require('path');
const md = fs.readFileSync(path.join(__dirname, '../docs/central-data-dictionary.md'), 'utf8');

const TYPE = (t) => {
  t = t.replace(/\*\*/g, '').trim();
  if (t === 'ulid') return 'CHAR(26)';
  if (t === 'VARCHAR') return 'VARCHAR(190)';
  const m = t.match(/^(DATE|TIME|TIMESTAMP|DECIMAL\(\d+,\d+\)|[A-Z]+(?:\(\d+\))?)/);
  if (!m) throw new Error('ชนิดอ่านไม่ได้: ' + t);
  return m[1];
};
const parseTable = (lines) => lines.filter(l => l.startsWith('|') && !/^\|\s*-/.test(l) && !l.includes('| คอลัมน์ |')).map(l => {
  const c = l.replace(/^\||\|$/g, '').split('|').map(x => x.trim());
  return { names: c[0].split(' / ').map(x => x.trim()), type: TYPE(c[1]), notNull: c[2].replace(/\*/g, '') === 'N', key: c[3] };
});

const tables = {}; // name -> {cols, soft}
const lines = md.split('\n');
for (let i = 0; i < lines.length; i++) {
  const h = lines[i].match(/^## \d+(?:\.\d+)?\. ([a-z_]+) — (.*)$/);
  const b = lines[i].match(/^\*\*([a-z_]+)\*\*/);
  if (!h && !b) continue;
  const name = (h || b)[1], soft = !!h && /soft delete/.test(h[2]) && !/ไม่ใช้/.test(h[2]);
  const block = []; let j = i + 1;
  while (j < lines.length && !/^## /.test(lines[j]) && !(lines[j].startsWith('**') && j > i + 1 && block.length)) { if (lines[j].startsWith('|')) block.push(lines[j]); else if (block.length) break; j++; }
  if (!block.length) continue;
  if (name.startsWith('v_')) continue; // มุมมอง ไม่สร้างเป็นตาราง
  tables[name] = { cols: parseTable(block), soft };
}
// ตารางที่เขียนเป็นบรรทัดเดียวในเอกสาร
const mk = (names, type, notNull, key) => ({ names, type, notNull, key });
tables.import_batches = { soft: false, cols: [mk(['id'], 'CHAR(26)', true, 'PK'), mk(['source_system'], 'VARCHAR(16)', true, ''), mk(['target_table'], 'VARCHAR(40)', true, ''),
  mk(['started_at', 'finished_at'], 'TIMESTAMP', false, ''), mk(['rows_read', 'rows_written', 'rows_rejected'], 'INT', true, ''), mk(['status'], 'VARCHAR(16)', true, ''), mk(['note'], 'VARCHAR(500)', false, '')] };
tables.audit_logs = { soft: false, cols: [mk(['id'], 'CHAR(26)', true, 'PK'), mk(['actor_person_id'], 'CHAR(26)', false, 'FK'), mk(['action'], 'VARCHAR(40)', true, ''), mk(['entity_table'], 'VARCHAR(40)', true, ''),
  mk(['entity_id'], 'CHAR(26)', false, ''), mk(['old_value', 'new_value'], 'JSON', false, ''), mk(['reason'], 'VARCHAR(500)', false, '')], noUpdatedAt: true };
tables.instructor_aliases = { soft: false, cols: [mk(['id'], 'CHAR(26)', true, 'PK'), mk(['alias_name'], 'VARCHAR(190)', true, 'UQ'), mk(['person_id'], 'CHAR(26)', true, 'FK'), mk(['note'], 'VARCHAR(255)', false, '')] };
tables.config = { soft: false, cols: [mk(['key'], 'VARCHAR(64)', true, 'PK'), mk(['value'], 'TEXT', false, ''), mk(['description'], 'VARCHAR(255)', false, ''), mk(['updated_by'], 'CHAR(26)', false, 'FK')], noId: true };

const enums = {}; // table.col -> values
(md.split('## 14.')[1] || '').split('## 15.')[0].split('\n').forEach(l => {
  const m = l.match(/^\| ([a-z_]+)\.([a-z_]+) \| (.+) \|$/); if (m) enums[m[1] + '.' + m[2]] = m[3].split(',').map(s => s.trim());
});

const tnames = Object.keys(tables);
const refTable = (col, key) => {
  const m = key.match(/FK→([a-z_]+)/); if (m) return m[1];
  if (/(^|_)person_id$/.test(col) || col === 'updated_by') return 'persons';
  const base = col.replace(/_id$/, ''); const cand = [base, base + 's', base + 'es', base.replace(/y$/, 'ies')];
  const hit = cand.find(x => tnames.includes(x)); if (!hit) throw new Error('หาตารางอ้างอิงของ ' + col + ' ไม่ได้');
  return hit;
};

const out = []; const deps = {};
tnames.forEach(tn => {
  const t = tables[tn], defs = [], comp = [], single = [], fks = [], pks = [];
  t.cols.forEach(c => c.names.forEach(n => {
    let type = c.type; if (n === 'key' && tn === 'config') type = 'VARCHAR(64)';
    defs.push('  `' + n + '` ' + type + (c.notNull ? ' NOT NULL' : ' NULL'));
    const k = c.key;
    if (/\bPK\b/.test(k)) pks.push(n);
    const u = k.match(/UQ(?:\((\d+)\))?/); if (u) { if (u[1]) comp.push([+u[1], n]); else single.push(n); }
    if (/FK/.test(k)) { const r = refTable(n, k); fks.push([n, r]); (deps[tn] = deps[tn] || new Set()).add(r); }
    const ev = enums[tn + '.' + n]; if (ev) defs.push('  CONSTRAINT `ck_' + tn + '_' + n + '` CHECK (`' + n + "` IN ('" + ev.join("','") + "'))");
  }));
  const common = [];
  if (!t.noId || true) { if (!t.noUpdatedAt) {} }
  if (!(t.cols.some(c => c.names.includes('created_at')))) common.push('  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP');
  if (!t.noUpdatedAt && !(t.cols.some(c => c.names.includes('updated_at')))) common.push('  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP');
  if (t.soft) common.push('  `deleted_at` TIMESTAMP NULL');
  const cons = ['  PRIMARY KEY (`' + pks.join('`,`') + '`)'];
  single.forEach(n => cons.push('  UNIQUE KEY `uq_' + tn + '_' + n + '` (`' + n + '`)'));
  if (comp.length) { comp.sort((a, b) => a[0] - b[0]); cons.push('  UNIQUE KEY `uq_' + tn + '_natural` (`' + comp.map(x => x[1]).join('`,`') + '`)'); }
  fks.forEach(([c, r]) => cons.push('  CONSTRAINT `fk_' + tn + '_' + c + '` FOREIGN KEY (`' + c + '`) REFERENCES `' + r + '` (`id`)' + (r === 'persons' && tn === 'config' ? '' : '')));
  out.push({ tn, sql: 'CREATE TABLE `' + tn + '` (\n' + defs.concat(common, cons).join(',\n') + '\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;' });
});
// เรียงตามการพึ่งพา (FK)
const done = new Set(), order = [];
const visit = (tn, stack = []) => { if (done.has(tn)) return; if (stack.includes(tn)) return; (deps[tn] || []).forEach(d => d !== tn && visit(d, stack.concat(tn))); done.add(tn); order.push(tn); };
tnames.forEach(tn => visit(tn));
const head = '-- สร้างอัตโนมัติจาก docs/central-data-dictionary.md ด้วย: node central-core/gen-mysql.js  (ห้ามแก้มือ)\n-- ใช้ตรวจ schema/เป็นต้นแบบ Laravel migration · ไม่มีข้อมูลจริง · มุมมอง v_exam_seat_public ยังไม่สร้างที่นี่ (วันที่ไทยทำที่ชั้นแอป)\n\nSET NAMES utf8mb4;\n\n';
fs.writeFileSync(path.join(__dirname, '../docs/central-data-mysql.sql'), head + order.map(tn => out.find(o => o.tn === tn).sql).join('\n\n') + '\n');
console.log('tables:', order.join(', '));
