"""Cumulative duty stacks (weekday x period) per person and per round, read from the DRAFT schedule PDFs.

Usage:
  python3 build_round_stacks_xlsx.py <ปลาย2-68.pdf> <กลาง1-69.pdf> <ปลาย1-69.pdf> <อังกฤษ.pdf> out.xlsx [data.json]

Sheets: one per round (draft = before any swap), then a combined sheet (formulas) and a notes sheet.
data.json (optional, the dashboard data) is only used to get cleanly spelled first names.

Counting rules (as given by the schedule owner):
  * proctors column  "<teachers> - <staff>": every name counts 1 per row, in the weekday x period of the row.
    No "-": a name with a title (อ./ผศ./รศ./ศ./ดร.) is a teacher, otherwise staff.
  * distributor (left of '-'): 1 job per person per time slot; room opener (right of '-'): 1 job per person per day, at the FIRST slot of that day
    (in either case not counted again if the person proctors in that same slot)
    where the person appears (a gap in the middle does not add a second job); not counted again when the
    person is already proctoring in that very slot.
"""
import sys, re, json, subprocess, datetime as dt, collections
import pdfplumber, openpyxl
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter

# ------------------------------------------------------------------ text helpers
MON = {'มกราคม': 1, 'กุมภาพันธ์': 2, 'มีนาคม': 3, 'เมษายน': 4, 'พฤษภาคม': 5, 'มิถุนายน': 6, 'กรกฎาคม': 7,
       'สิงหาคม': 8, 'กันยายน': 9, 'ตุลาคม': 10, 'พฤศจิกายน': 11, 'ธันวาคม': 12, 'ส.ค.': 8, 'ต.ค.': 10}
WD = {'จันทร์': 0, 'อังคาร': 1, 'พุธ': 2, 'พฤหัสบดี': 3, 'ศุกร์': 4, 'เสาร์': 5, 'อาทิตย์': 6}
DAYS = ['จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.', 'อา.']
MARKS = 'ัิีึืุู็่้๊๋์ํ'
TITLE = re.compile(r'^(?:(?:ศ|รศ|ผศ|อ|ดร)\.)+')


def clean(s):
    return re.sub(r'\s+', ' ', (s or '').replace('\n', ' ')).strip()


def fixmarks(s):
    # PDF text sometimes puts a tone/vowel mark after the separator: "กชกานต,์" -> "กชกานต์,"
    return re.sub(r'([,\s\-]+)([%s]+)' % MARKS, r'\2\1', s.replace('*', ''))


def key(n):  # order-insensitive key, robust to the PDF's mark/space glitches
    return ''.join(sorted(re.sub(r'\s+', '', n).lower()))


ALIAS = {key('พีชชา'): key('พิชชา')}  # same person, spelled differently


def k2(n):
    k = key(n)
    return ALIAS.get(k, k)


def parse_date(s):
    m = re.search(r'วัน\s*(จันทร์|อังคาร|พุธ|พฤหัสบดี|ศุกร์|เสาร์|อาทิตย์)\s*ท\S*\s*(\d{1,2})\s*(\S+?)\s*(?:25)?(\d{2})\b', clean(s))
    if not m or m[3] not in MON:
        return None
    d = dt.date(2500 + int(m[4]) - 543, MON[m[3]], int(m[2]))
    assert d.weekday() == WD[m[1]], s
    return d


def parse_time(s):
    m = re.search(r'(\d{1,2})[.:](\d{2})\s*-\s*(\d{1,2})[.:](\d{2})', clean(s))
    return f'{int(m[1]):02d}:{m[2]}-{int(m[3]):02d}:{m[4]}' if m else None


def period(t):
    h = int(t[:2])
    return 1 if h < 12 else (2 if h < 15 else 3)


# ------------------------------------------------------------------ reading the PDFs
def tables(path, dist=None):
    """dist = index of the distributor column: pdfplumber loses the cell of 2nd, 3rd... merged groups
    of that column (text exists but the cell is missing), so recover it from the words by position."""
    with pdfplumber.open(path) as pdf:
        res = []
        for pg in pdf.pages:
            words = pg.extract_words() if dist is not None else []
            tbs = []
            for t in sorted(pg.find_tables(), key=lambda t: t.bbox[1]):
                ex = t.extract()
                if dist is not None:
                    xs = [r.cells[dist][0] for r in t.rows if len(r.cells) > dist and r.cells[dist]]
                    x0 = min(xs) if xs else None
                    for r, row in zip(t.rows, ex):
                        if x0 is None or len(row) <= dist or (row[dist] or '').strip():
                            continue
                        ws = sorted((w for w in words if r.bbox[1] - 1 <= w['top'] < r.bbox[3] - 1 and w['x0'] >= x0 - 3),
                                    key=lambda w: w['x0'])
                        if ws:
                            row[dist] = ' '.join(w['text'] for w in ws)
                tbs.append(ex)
            res.append(tbs)
        return res


def rec(rnd, date, time, course, pro, dist):
    return dict(rnd=rnd, date=date.isoformat(), time=time, p=period(time), wd=date.weekday(),
                course=course, pro=clean(pro), dist=clean(dist))


def read_simple(rnd, pages, cols):
    """Time is on every row; proctors / distributors are the two last cells (cols)."""
    out, date = [], None
    for page in pages:
        for tb in page:
            for r in tb:
                txt = [clean(c) for c in r]
                d = next((parse_date(c) for c in txt if c.startswith('วัน')), None)
                if d:
                    date = d
                    continue
                t = next((parse_time(c) for c in txt if parse_time(c)), None)
                if not t:
                    continue
                nz = [c for c in txt if c]
                out.append(rec(rnd, date, t, nz[1] if len(nz) > 1 else '',
                               r[cols[0]] if len(r) > cols[0] else '', r[cols[1]] if len(r) > cols[1] else ''))
    return out


def read_r268(rnd, pages):
    """Time / distributor cells are merged over the rows of a slot: carry the time down."""
    out, date, time = [], None, None
    for page in pages:
        for tb in page:
            ip = idd = None
            for r in tb:
                txt = [clean(c) for c in r]
                if 'กระบวนวิชา' in txt:
                    ip, idd = txt.index('กรรมการคุมสอบ'), txt.index('กรรมการจ่ายข้อสอบ')
                    continue
                d = next((parse_date(c) for c in txt if c.startswith('วัน')), None)
                if d:
                    date, time = d, None
                    continue
                course = next((c for c in txt if re.match(r'\d{6}', c)), '')
                if not course:
                    continue  # empty / overflow fragment rows
                time = next((parse_time(c) for c in txt if parse_time(c)), time)
                out.append(rec(rnd, date, time, course, ' '.join(c for c in txt[ip:idd] if c),
                               ' '.join(c for c in txt[idd:] if c)))
    return out


def read_english(pages):
    out, table = [], {}
    for page in pages:
        for tb in page:
            rnd = date = None
            for r in tb:
                txt = [clean(c) for c in r]
                m = re.search(r'สอบ(กลางภาค|ปลายภาค).*?(\d{1,2})\s*(ส\.ค\.|ต\.ค\.)\s*(\d{2})', ' '.join(txt))
                if m:
                    rnd = 'engmid' if m[1] == 'กลางภาค' else 'engfin'
                    date = dt.date(2500 + int(m[4]) - 543, MON[m[3]], int(m[2]))
                    continue
                t = next((parse_time(c) for c in txt if parse_time(c)), None)
                if t and rnd:
                    names = [c for c in txt if c and not parse_time(c) and not re.fullmatch(r'\d+', c) and not re.match(r'\d{6}', c)]
                    out.append(rec(rnd, date, t, txt[0], ' '.join(names), ''))
                    continue
                c = [x for x in txt if x]  # cumulative table: name, Sun..Sat, total
                if len(c) >= 9 and re.fullmatch(r'\d+', c[-1]) and c[0] not in ('ชื่อ', 'รวม'):
                    table[fixmarks(c[0]).strip()] = [int(x) for x in c[1:8]]
    return out, table


# ------------------------------------------------------------------ names
def split_names(s):
    return [x.strip() for x in fixmarks(clean(s)).split(',') if x.strip()]


def parse_pro(s):
    """-> (teachers (with titles), staff). Left of '-' = teachers, right = staff."""
    s = fixmarks(clean(s))
    if not s or s == '-':
        return [], []
    if '-' in s:
        l, r = s.split('-', 1)
        return split_names(l), split_names(r)
    T, S = [], []
    for x in split_names(s):
        (T if TITLE.match(x) else S).append(x)
    return T, S


def parse_dist(s):
    s = fixmarks(clean(s))
    if not s or s == '-':
        return [], []
    if '-' not in s:   # single name without a dash (English-course block of the final draft): the room opener
        return [], split_names(s)
    parts = s.split('-')
    return split_names(parts[0]), [x for p in parts[1:] for x in split_names(p)]  # (distributor, room opener)


class People:
    def __init__(self):
        self.staff, self.teach, self.unknown = {}, {}, collections.Counter()

    def s(self, n):
        n = n.strip(); k = k2(n)
        self.staff.setdefault(k, n)
        return self.staff[k]

    def t(self, tok):
        n = TITLE.sub('', tok).strip()
        self.teach.setdefault(key(n), n)
        return self.teach[key(n)]


def count_round(rid, rows, P):
    """-> {(kind, name): [21]} ; slot column = weekday*3 + period-1"""
    C = collections.defaultdict(lambda: [0] * 21)
    first, onduty, seen140, distslot = {}, set(), set(), set()
    for r in rows:
        col = r['wd'] * 3 + r['p'] - 1
        if not (rid == 'fin169' and r['course'].startswith('001')):  # English group: proctors live in the English sheet
            T, S = parse_pro(r['pro'])
            for t in T:
                n = P.t(t)
                if r['course'].startswith('140104'):  # many online sections in one slot: 1 per person per slot
                    if (n, r['date'], r['p']) in seen140:
                        continue
                    seen140.add((n, r['date'], r['p']))
                C[('teacher', n)][col] += 1
            for s in S:
                n = P.s(s)
                if r['course'].startswith('140104'):
                    if (n, r['date'], r['p']) in seen140:
                        continue
                    seen140.add((n, r['date'], r['p']))
                C[('staff', n)][col] += 1
                onduty.add((n, r['date'], r['p']))
        D, O = parse_dist(r['dist'])
        for d in D:   # distributor: counted per time slot
            distslot.add((P.s(d), r['date'], r['p'], r['wd']))
        for d in O:   # room opener: whole day = 1 job, at the first slot
            n = P.s(d); k = (n, r['date'])
            if k not in first or r['time'] < first[k][0]:
                first[k] = (r['time'], r['wd'], r['p'])
    for n, date, p, wd in distslot:
        if (n, date, p) not in onduty:
            C[('staff', n)][wd * 3 + p - 1] += 1
    for (n, date), (t, wd, p) in first.items():
        if (n, date, p) not in onduty and (n, date, p, wd) not in distslot:
            C[('staff', n)][wd * 3 + p - 1] += 1
    return C


def labels(table, data_json, pdfs):
    """clean spelling for each name: cumulative table / dashboard first, else the most frequent spelling in the PDFs' text"""
    good = {k2(n): n.strip() for n in table}
    if data_json:
        for p in json.load(open(data_json, encoding='utf-8'))['people']:
            n = re.sub(r'^(นางสาว|นาง|นาย)', '', TITLE.sub('', p['name'])).strip().split()[0]
            good.setdefault(k2(n), n)
    votes = collections.defaultdict(collections.Counter)
    for f in pdfs:
        t = subprocess.run(['pdftotext', '-layout', f, '-'], capture_output=True, text=True).stdout
        for tok in re.findall(r'[^\s,\-\*\(\)]+', t):
            tok = TITLE.sub('', tok)
            if tok and re.search(r'[ก-๙A-Za-z]', tok):
                votes[k2(tok)][tok] += 1
    return collections.defaultdict(lambda: None, good), votes


# ------------------------------------------------------------------ workbook
thin = Side(style='thin', color='BBBBBB')
BOX = Border(left=thin, right=thin, top=thin, bottom=thin)
HEAD = PatternFill('solid', fgColor='1F4E78')
DAYFILL = [PatternFill('solid', fgColor=c) for c in ('D9E2F3', 'FFFFFF')]
KIND = {'teacher': 'อาจารย์', 'staff': 'พนักงาน'}
RESIGNED = {'ชนิกานต์': 'ลาออกแล้ว', 'เกตุดาว': 'ลาออกแล้ว', 'โศศิษฐา': 'กำลังลาออก'}  # shown as a red bar
RED = PatternFill('solid', fgColor='FFC7CE')
GREEN = PatternFill('solid', fgColor='C6EFCE')
HEADS = {n: 'หัวหน้า (ไม่จัดเวร)' for n in ('กนกวรรณ', 'ไกรพล', 'รภัทรา', 'นภาภรณ์')}  # supervisors: green bar, not assigned
EXTRA_STAFF = ['ไกรพล', 'รภัทรา', 'นภาภรณ์']            # supervisors with no duty in any draft yet (zero rows, history kept for กนกวรรณ)


def write_sheet(wb, title, note, rows, value, first=False):
    """rows: [(kind, name)], value(kind, name, i) -> int or formula string"""
    ws = wb.active if first else wb.create_sheet()
    ws.title = title
    ws['A1'] = note
    ws['A1'].font = Font(bold=True, size=12)
    ws['A2'] = 'แถบสีแดง = ลาออกแล้ว/กำลังลาออก | แถบสีเขียว = หัวหน้า (ไม่จัดเวร)'
    ws['A2'].font = Font(color='C00000')
    for i, h in enumerate(['ประเภท', 'ชื่อ'] + [''] * 21 + ['รวม']):
        ws.cell(row=3, column=i + 1, value=h)
    for d in range(7):
        ws.merge_cells(start_row=3, start_column=3 + d * 3, end_row=3, end_column=5 + d * 3)
        ws.cell(row=3, column=3 + d * 3, value=DAYS[d])
        for k in range(3):
            ws.cell(row=4, column=3 + d * 3 + k, value=f'P{k + 1}')
    for c in range(1, 25):
        for r in (3, 4):
            x = ws.cell(row=r, column=c)
            x.fill, x.font, x.border = HEAD, Font(bold=True, color='FFFFFF'), BOX
            x.alignment = Alignment(horizontal='center', vertical='center')
    ws.merge_cells('A3:A4'); ws.merge_cells('B3:B4'); ws.merge_cells('X3:X4')
    r = 5
    for kind in ('teacher', 'staff'):
        r0 = r
        for k, name in (x for x in rows if x[0] == kind):
            ws.cell(row=r, column=1, value=KIND[kind]); ws.cell(row=r, column=2, value=name)
            for i in range(21):
                ws.cell(row=r, column=3 + i, value=value(k, name, i, r))
            ws.cell(row=r, column=24, value=f'=SUM(C{r}:W{r})')
            for c in range(1, 25):
                x = ws.cell(row=r, column=c); x.border = BOX
                if c >= 3:
                    x.alignment = Alignment(horizontal='center')
                    if c < 24:
                        x.fill = DAYFILL[((c - 3) // 3) % 2]
            ws.cell(row=r, column=24).font = Font(bold=True)
            if kind == 'staff' and name in HEADS:
                for c in range(1, 25):
                    ws.cell(row=r, column=c).fill = GREEN
                ws.cell(row=r, column=25, value=HEADS[name]).font = Font(color='375623', bold=True)
            if kind == 'staff' and name in RESIGNED:
                for c in range(1, 25):
                    ws.cell(row=r, column=c).fill = RED
                ws.cell(row=r, column=25, value=RESIGNED[name]).font = Font(color='C00000', bold=True)
            r += 1
        ws.cell(row=r, column=2, value=f'รวม{KIND[kind]}')
        for c in range(3, 25):
            L = get_column_letter(c)
            ws.cell(row=r, column=c, value=f'=SUM({L}{r0}:{L}{r - 1})')
        for c in range(1, 25):
            x = ws.cell(row=r, column=c); x.font = Font(bold=True); x.border = BOX
            x.fill = PatternFill('solid', fgColor='FFF2CC')
            if c >= 3:
                x.alignment = Alignment(horizontal='center')
        r += 2
    ws.column_dimensions['A'].width = 10; ws.column_dimensions['B'].width = 30
    for c in range(3, 25):
        ws.column_dimensions[get_column_letter(c)].width = 5
    ws.column_dimensions['X'].width = 7
    ws.column_dimensions['Y'].width = 20
    ws.freeze_panes = 'C5'
    return ws


def main():
    p268, pmid, pfin, peng, out = sys.argv[1:6]
    data_json = sys.argv[6] if len(sys.argv) > 6 else None
    eng, table = read_english(tables(peng))
    R = {'r268': read_r268('r268', tables(p268)), 'mid169': read_simple('mid169', tables(pmid, 12), (11, 12)),
         'fin169': read_simple('fin169', tables(pfin, 6), (5, 6)),
         'engmid': [e for e in eng if e['rnd'] == 'engmid'], 'engfin': [e for e in eng if e['rnd'] == 'engfin']}
    P = People()
    for k in table:
        P.staff[k2(k)] = k.strip()
    known = set(P.staff)
    RES = {k: count_round(k, v, P) for k, v in R.items()}
    good, votes = labels(table, data_json, [p268, pmid, pfin, peng])
    def spell(n):
        k = k2(n)
        return good[k] or (votes[k].most_common(1)[0][0] if votes.get(k) else n)

    # cross-check with the cumulative table printed in the English-course PDF
    chk = collections.defaultdict(lambda: [0] * 21)
    for rid in ('r268', 'engmid', 'engfin'):
        for (kind, n), v in RES[rid].items():
            if kind == 'staff':
                chk[k2(n)] = [a + b for a, b in zip(chk[k2(n)], v)]
    wdrow = lambda v: [sum(v[18:21])] + [sum(v[i * 3:i * 3 + 3]) for i in range(6)]
    same = sum(wdrow(chk[k2(n)]) == v for n, v in table.items())
    print(f'cross-check vs cumulative table in the English PDF: {same}/{len(table)} people identical')

    # everyone who appears in any round (names resolved through the same maps)
    def disp(kind, n):
        return n if '(' in n else spell(n)
    people = sorted({(kind, disp(kind, n)) for res in RES.values() for (kind, n) in res},
                    key=lambda x: (x[0] != 'teacher', x[1]))
    people = sorted(set(people) | {('staff', n) for n in EXTRA_STAFF}, key=lambda x: (x[0] != 'teacher', x[1]))
    vals = {}
    for rid, res in RES.items():
        vals[rid] = {}
        for (kind, n), v in res.items():
            vals[rid][(kind, disp(kind, n))] = v

    SHEETS = [('r268', 'ปลาย 2-68', 'ปลายภาค 2/68 (ร่างตารางสอบ 18-29 มี.ค. 69)'),
              ('mid169', 'กลาง 1-69', 'กลางภาค 1/69 (ร่างตารางคุมสอบ 24-30 ส.ค. 69)'),
              ('fin169', 'ปลาย 1-69', 'ปลายภาค 1/69 (ร่างตารางสอบ 19 ต.ค.-2 พ.ย. 69)'),
              ('engmid', 'อังกฤษ กลาง 1-69', 'ภาษาอังกฤษพื้นฐาน กลางภาค 1/69 (24 ส.ค. 69)'),
              ('engfin', 'อังกฤษ ปลาย 1-69', 'ภาษาอังกฤษพื้นฐาน ปลายภาค 1/69 (19 ต.ค. 69)')]
    wb = openpyxl.Workbook()
    for i, (rid, title, desc) in enumerate(SHEETS):
        write_sheet(wb, title, f'สแตคเวร {desc} ตามร่าง (ก่อนแลก) แยกวัน x ช่วง', people,
                    lambda k, n, c, r, rid=rid: vals[rid].get((k, n), [0] * 21)[c], first=(i == 0))
    refs = lambda c, r: '=' + '+'.join(f"'{t}'!{get_column_letter(3 + c)}{r}" for _, t, _ in SHEETS)
    write_sheet(wb, 'รวมทุกรอบ', 'รวมสแตคเวรทุกรอบ (ร่างก่อนแลก) = ผลบวกของ 5 ชีตก่อนหน้า', people,
                lambda k, n, c, r: refs(c, r))

    ws = wb.create_sheet('หมายเหตุ')
    notes = [
        'เกณฑ์การนับ',
        '1. ช่อง "กรรมการคุมสอบ": ก่อนขีด "-" คืออาจารย์ หลังขีดคือพนักงาน แต่ละชื่อนับ 1 ครั้งต่อแถว ในวัน x ช่วงของแถวนั้น (ไม่มีขีด: ชื่อที่มีคำนำหน้า อ./ผศ./รศ./ศ./ดร. คืออาจารย์ นอกนั้นคือพนักงาน)',
        '2. ช่อง "กรรมการจ่ายข้อสอบ" (จ่าย - เปิด/ปิดห้อง): ชื่อหน้า "-" = คนจ่ายข้อสอบ นับ 1 งานต่อคนต่อ "ช่วงเวลา"; ชื่อหลัง "-" = คนเปิด/ปิดห้อง นับ 1 งานต่อคนต่อ "วัน" ที่ช่วงเวลาแรกของวันนั้น (ถ้าขาดช่วงตรงกลางก็นับแค่ช่วงแรก); ทั้งสองกรณีไม่นับซ้ำถ้าคนนั้นคุมสอบอยู่ในช่วงเดียวกันอยู่แล้ว',
        '3. ช่วงเวลา: P1 = เริ่มก่อน 12:00 (08:00-11:00, 08:30-11:30), P2 = 12:00-15:00 (รวม 13:00-16:00), P3 = 15:30-18:30',
        '4. ไฟล์ปลายภาค 1/69 มีส่วนกลุ่มวิชาภาษาอังกฤษด้วย ชีต "ปลาย 1-69" นับเฉพาะช่องจ่าย/เปิดห้องของส่วนนั้น ส่วนรายชื่อกรรมการคุมสอบนับในชีต "อังกฤษ ปลาย 1-69" (จากไฟล์ภาษาอังกฤษ) เพื่อไม่ให้นับซ้ำ',
        '5. ชื่อในร่างเป็นชื่อต้น: พีชชา = พิชชา, พิชชารีย์ เป็นอีกคน, พรชนก อาจารย์กับพรชนก พนักงาน เป็นคนละคน, กมลพร ทุกคำนำหน้านับเป็นคนเดียวกัน',
        '5.1 วิชา 140104 (ออนไลน์) หลายตอนในช่วงเดียวกัน นับ 1 ต่อคนต่อช่วง',
        '5.3 กนกวรรณ ไกรพล รภัทรา นภาภรณ์ เป็นหัวหน้า (แถบสีเขียว ไม่จัดเวรให้ เผื่อไว้เท่านั้น) สแตคเดิมของกนกวรรณเก็บไว้เป็นประวัติ ส่วนอีก 3 คนไม่มีเวรในร่าง จึงเป็น 0 ทุกช่อง',
        '5.2 แถบสีแดง: ชนิกานต์ และเกตุดาว ลาออกแล้ว, โศศิษฐา กำลังลาออก (ยังนับเวรตามร่าง) ภัทรลภา ใส่รอไว้ตามร่าง',
        '6. ชีต "ปลาย 2-68" ใช้ไฟล์ที่ได้รับ ซึ่งหัวเอกสารเขียนว่า ร่างตารางสอบกลางภาค 2/2568',
        '',
        'การตรวจสอบ',
        f'ผลรวมพนักงานของ ปลาย 2-68 + อังกฤษ กลาง 1-69 + อังกฤษ ปลาย 1-69 เทียบกับตารางสะสมรายวันในไฟล์ภาษาอังกฤษ: ตรงกัน {same} จาก {len(table)} คน (ทุกวัน อาทิตย์-เสาร์)',
        '',
        'ข้อสังเกต',
    ]
    newcomers = sorted({n for rid in R for (k, n) in RES[rid] if k == 'staff' and k2(n) not in known})
    if newcomers:
        notes.append('พนักงานที่อยู่ในร่างแต่ไม่อยู่ในตารางสะสมของไฟล์ภาษาอังกฤษ: ' + ', '.join(disp('staff', n) for n in newcomers))
    for i, t in enumerate(notes, 1):
        ws.cell(row=i, column=1, value=t)
        if t in ('เกณฑ์การนับ', 'การตรวจสอบ', 'ข้อสังเกต'):
            ws.cell(row=i, column=1).font = Font(bold=True)
    ws.column_dimensions['A'].width = 160
    wb.save(out)
    print('saved', out, len(people), 'people')
    for rid, title, _ in SHEETS:
        print(f'  {title}: total {sum(sum(v) for v in vals[rid].values())}')


if __name__ == '__main__':
    main()
