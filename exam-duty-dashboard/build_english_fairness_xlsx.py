"""Fairness review + suggested English proctors for 2/69 (staff only, people not rooms).

Usage: python3 build_english_fairness_xlsx.py <สแตคเวรคุมสอบ_ร่างทุกรอบ.xlsx> out.xlsx
Ruler = pickScore_ in OPTIMIZE-LOGIC.md: ref = team median total (rate x rounds); each axis deviation =
actual - ref x axis share; score = 40*slot + 12*weekday + 8*period + 10*overall (lower = pick first).
New people (< 2 rounds) have 0 deviation. Hard rule: 1 duty per day. Resigned people are excluded.
Variant B adds an English axis: 40 x (English duties done - team mean).
"""
import sys, statistics, collections
import openpyxl
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side

src, out = sys.argv[1:3]
R = ['ปลาย 2-68', 'กลาง 1-69', 'ปลาย 1-69', 'อังกฤษ กลาง 1-69', 'อังกฤษ ปลาย 1-69']
DAYS = ['จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.', 'อา.']
NEED = {1: 7, 2: 6}            # PDF "สัดส่วนขอกรรมการ": คณะรัฐศาสตร์ฯ P1=0, P2(12-15)=7, P3(15:30-18:30)=6 ; both 18 ม.ค. 70 and 15 มี.ค. 70 are Mondays
EXAMS = ['กลางภาค 18 ม.ค. 70 (จ.)', 'ปลายภาค 15 มี.ค. 70 (จ.)']
NEW = {'ภัทรลภา', 'วชิรวิทย์', 'สิรินภัทร', 'ไกรพล', 'รภัทรา', 'นภาภรณ์'}   # no history yet (first 3 appear in ปลาย 1/69, last 3 not in any draft)
OPENER = {'ชนะชล'}                           # opens rooms / distributes all day in the English slots (1 duty per day)
W_ENG = 40

wb0 = openpyxl.load_workbook(src)
S, flag = {}, {}
for r in R:
    for row in wb0[r].iter_rows(min_row=5, values_only=True):
        if row[0] == 'พนักงาน':
            S.setdefault(row[1], {})[r] = [int(x or 0) for x in row[2:23]]
            flag[row[1]] = row[24]
tot = {n: [sum(v[r][i] for r in R) for i in range(21)] for n, v in S.items()}
eng = {n: sum(sum(v[r]) > 0 for r in R[3:]) for n, v in S.items()}
RES = {n for n, f in flag.items() if f and ('ลาออก' in f or 'หัวหน้า' in f)}          # resigned + หัวหน้า: not assigned
HEAD = {n for n, f in flag.items() if f and 'หัวหน้า' in f}
old = [n for n in S if n not in RES and n not in NEW]
team = [sum(tot[n][i] for n in old) for i in range(21)]
T = sum(team)
ref = statistics.median(sum(tot[n]) for n in old)
sh_slot = [x / T for x in team]
sh_wd = [sum(team[d * 3:d * 3 + 3]) / T for d in range(7)]
sh_p = [sum(team[p::3]) / T for p in range(3)]
eng_mean = statistics.mean(eng[n] for n in S if n not in RES)


def parts(n, slot, st):
    if n in NEW:
        return 0.0, 0.0, 0.0, 0.0
    v = st[n]; d, p = divmod(slot, 3)
    return (v[slot] - ref * sh_slot[slot], sum(v[d * 3:d * 3 + 3]) - ref * sh_wd[d],
            sum(v[p::3]) - ref * sh_p[p], sum(v) - ref)


def score(n, slot, st, eng_axis=False, e=None):
    a, b, c, d = parts(n, slot, st)
    s = 40 * a + 12 * b + 8 * c + 10 * d
    if eng_axis:
        s += W_ENG * ((e or eng)[n] - eng_mean)
    return s


ELIG = [n for n in S if n not in RES and n not in OPENER]
CAP = -(-2 * sum(NEED.values()) // len(ELIG))   # base cap = ceil(jobs / people) over both exams (md C1) -> nobody carries the load twice


def pick(eng_axis):
    st = {n: list(v) for n, v in tot.items()}
    e = dict(eng)
    got = collections.Counter()
    res = []
    for ex in EXAMS:
        busy = set()
        for slot in (1, 2):           # bigger need first
            cand = [n for n in ELIG if n not in busy and got[n] < CAP]
            order = sorted(cand, key=lambda n: (score(n, slot, st, eng_axis, e), n))
            for n in order[:NEED[slot]]:
                res.append((ex, slot, n, score(n, slot, st, eng_axis, e), e[n]))
                busy.add(n); st[n][slot] += 1; e[n] += 1; got[n] += 1
    return res, st


(A, stA), (B, stB) = pick(False), pick(True)

thin = Side(style='thin', color='BBBBBB'); BOX = Border(left=thin, right=thin, top=thin, bottom=thin)
HEAD = PatternFill('solid', fgColor='1F4E78'); RED = PatternFill('solid', fgColor='FFC7CE')
GRN = PatternFill('solid', fgColor='E2EFDA'); YEL = PatternFill('solid', fgColor='FFF2CC')
wb = openpyxl.Workbook()


def header(ws, row, cols):
    for i, h in enumerate(cols, 1):
        c = ws.cell(row=row, column=i, value=h)
        c.fill, c.font, c.border = HEAD, Font(bold=True, color='FFFFFF'), BOX
        c.alignment = Alignment(horizontal='center', vertical='center', wrap_text=True)


# ---- sheet 1: summary
ws = wb.active; ws.title = 'สรุป'
lines = [
    ('ความต้องการกรรมการภาษาอังกฤษ ภาค 2/2569 (คณะรัฐศาสตร์ฯ ตามไฟล์สัดส่วนขอกรรมการ)', True),
    (f'กลางภาค 18 ม.ค. 70 (วันจันทร์) และปลายภาค 15 มี.ค. 70 (วันจันทร์): 08.00-11.00 = 0 คน, 12.00-15.00 = {NEED[1]} คน, 15.30-18.30 = {NEED[2]} คน รวม {sum(NEED.values())} คนต่อครั้ง', False),
    ('', False),
    ('กฎที่ใช้ (จาก OPTIMIZE-LOGIC.md; ดูเฉพาะการจัดคน ไม่ดูห้อง)', True),
    (f'ไม้บรรทัด = ref (ค่ากลางทีม {ref:g} ใบจาก 5 รอบ) แล้วหาส่วนต่างรายแกน: ช่อง(วัน x ช่วง) x40 + วันในสัปดาห์ x12 + ช่วงเวลา x8 + ภาพรวม x10 คะแนนน้อย = ได้ก่อน', False),
    ('กฎแข็ง: ไม่เอาคนลาออก, 1 งานต่อวัน (คนเดียวไม่คุมทั้ง 12-15 และ 15.30-18.30 ในวันเดียวกัน)', False),
    ('คนใหม่ (ไม่ถึง 2 รอบ) ส่วนต่างเป็น 0 ทุกแกน ไม่ถูกเทและไม่ถูกเว้น (เป็นไปตามกฎ)', False),
    ('ไม่ได้ใช้ในรอบนี้: เพดานต่อคน, วันไม่ว่าง (ยังไม่มีข้อมูล 2/69), โทษสองวันติด (ห่างกัน 2 เดือน), โทษวันหยุด (ทั้งสองวันเป็นวันจันทร์)', False),
    ('', False),
    ('ข้อมูลประวัติ: ร่าง 5 รอบ (ปลาย 2/68, กลาง/ปลาย 1/69, อังกฤษ กลาง/ปลาย 1/69) "ไม่เคยคุมอิ้ง" = ไม่อยู่ในรายชื่ออังกฤษ กลาง/ปลาย 1/69 (ยังไม่มีประวัติก่อนหน้านั้น)', False),
    ('', False),
    ('ชุดเสนอ', True),
    ('A = คะแนนตามกฎล้วน ๆ   B = คะแนนกฎ + แกนอิ้ง 40 x (จำนวนครั้งที่เคยคุมอิ้ง - ค่าเฉลี่ยทีม) เพื่อให้คนที่ยังไม่เคย/เคยน้อยได้ก่อน (น้ำหนัก 40 เป็นข้อเสนอ ปรับได้)', False),
    (f'เพดานกระจายงาน: คนละไม่เกิน {CAP} ใบ จากรวมทั้ง 2 ครั้ง (26 ใบ / {len(ELIG)} คน ตามสูตรเพดานฐาน ceil) ไม่มีใครรับงานอิ้งหนักกว่าคนอื่น ดูผลหลังจัดในชีต "ผลการกระจาย"', False),
    ('ลำดับการเลือก: ช่วงที่ต้องการคนมากกว่า (12-15) เลือกก่อน แล้วอัปเดตสแตคทันทีทุกใบ ปลายภาคต่อจากกลางภาคโดยนับเวรที่เสนอให้กลางภาคแล้ว', False),
    ('', False),
    ('ที่ต้องตัดสินใจ/ตรวจ', True),
    (f'ชนะชล: ไม่ได้อยู่ในชุดเสนอ เพราะเป็นคนจ่าย/เปิดห้องทั้งวันในวันสอบอิ้งรอบก่อน (กฎ 1 งานต่อวัน) และไม่เคยอยู่ในรายชื่อคุมอิ้ง',
     False),
    ('ภัทรลภา, วชิรวิทย์, สิรินภัทร: คนใหม่ ไม่เคยคุมอิ้ง (ภัทรลภา ใส่รอไว้ตามที่แจ้ง)', False),
    ('กนกวรรณ: เป็นหัวหน้าแล้ว ไม่จัดเวร (แถวสีเขียว) | ไกรพล, รภัทรา, นภาภรณ์: พนักงานใหม่ ยังไม่เคยคุมอิ้ง ส่วนต่างเป็น 0 (เหลือง)', False),
    ('ปลายภาค: วันจันทร์ 18 ม.ค. และ 15 มี.ค. ใช้ช่อง จ.-P2 / จ.-P3 ซึ่งทีมได้ภาระสูงอยู่แล้ว (จันทร์ = 21% ของเวรทั้งหมด)', False),
]
for i, (t, b) in enumerate(lines, 1):
    ws.cell(row=i, column=1, value=t).font = Font(bold=b)
ws.column_dimensions['A'].width = 170

# ---- sheet 2: per person
ws = wb.create_sheet('ความเป็นธรรมรายคน')
cols = ['ชื่อ', 'สถานะ', 'รวม 5 รอบ'] + DAYS + ['จ.-P2', 'จ.-P3', 'คุมอิ้ง กลาง 1/69', 'คุมอิ้ง ปลาย 1/69', 'ครั้งที่เคยคุมอิ้ง',
        'ส่วนต่างภาพรวม', 'ส่วนต่างวันจันทร์', 'ส่วนต่าง จ.-P2', 'ส่วนต่าง จ.-P3', 'คะแนน P2 (A)', 'คะแนน P3 (A)', 'คะแนน P2 (B)', 'คะแนน P3 (B)']
header(ws, 1, cols)
ws.row_dimensions[1].height = 45
st0 = {n: list(v) for n, v in tot.items()}
rows = sorted(S, key=lambda n: (n in RES, n in OPENER, sum(tot[n]) - ref if n not in NEW else 0, n))
r = 2
for n in rows:
    v = tot[n]
    status = flag[n] if n in RES else 'คนใหม่' if n in NEW else 'จ่าย/เปิดห้อง' if n in OPENER else 'ปกติ'
    a1 = parts(n, 1, st0); a2 = parts(n, 2, st0)
    vals = [n, status, sum(v)] + [sum(v[d * 3:d * 3 + 3]) for d in range(7)] + [v[1], v[2], int(sum(S[n][R[3]]) > 0), int(sum(S[n][R[4]]) > 0), eng[n],
            round(a1[3], 1), round(a1[1], 1), round(a1[0], 1), round(a2[0], 1)]
    if n in RES or n in OPENER:
        vals += [None] * 4
    else:
        vals += [round(score(n, 1, st0), 1), round(score(n, 2, st0), 1), round(score(n, 1, st0, True), 1), round(score(n, 2, st0, True), 1)]
    for c, x in enumerate(vals, 1):
        cell = ws.cell(row=r, column=c, value=x); cell.border = BOX
        if c > 2: cell.alignment = Alignment(horizontal='center')
        if n in HEAD: cell.fill = PatternFill('solid', fgColor='C6EFCE')
        elif n in RES: cell.fill = RED
        elif n in NEW: cell.fill = YEL
        elif n in OPENER: cell.fill = PatternFill('solid', fgColor='EDEDED')
    r += 1
ws.cell(row=r + 1, column=1, value=f'ref (ค่ากลางทีม) = {ref:g} | สัดส่วนจันทร์ {sh_wd[0]:.1%} | จ.-P2 {sh_slot[1]:.1%} | จ.-P3 {sh_slot[2]:.1%} | เขียว = หัวหน้า (ไม่จัด), แดง = ลาออก/กำลังลาออก, เหลือง = คนใหม่, เทา = จ่าย/เปิดห้อง')
ws.column_dimensions['A'].width = 14; ws.column_dimensions['B'].width = 14
for c in range(3, len(cols) + 1): ws.column_dimensions[openpyxl.utils.get_column_letter(c)].width = 9
ws.freeze_panes = 'C2'

# ---- sheet 3: suggestions
ws = wb.create_sheet('ลำดับเสนอ')
header(ws, 1, ['รอบสอบ', 'ช่วง', 'ลำดับ', 'ชุด A: ชื่อ', 'คะแนน', 'เคยคุมอิ้ง (ครั้ง)', 'ชุด B: ชื่อ', 'คะแนน', 'เคยคุมอิ้ง (ครั้ง)'])
ws.row_dimensions[1].height = 32
r = 2
for ex in EXAMS:
    for slot in (1, 2):
        la = [x for x in A if x[0] == ex and x[1] == slot]; lb = [x for x in B if x[0] == ex and x[1] == slot]
        for i, (xa, xb) in enumerate(zip(la, lb), 1):
            vals = [ex, '12.00-15.00' if slot == 1 else '15.30-18.30', i, xa[2], round(xa[3], 1), xa[4], xb[2], round(xb[3], 1), xb[4]]
            for c, x in enumerate(vals, 1):
                cell = ws.cell(row=r, column=c, value=x); cell.border = BOX
                if c in (4, 7) and (x in NEW or eng.get(x) == 0): cell.fill = GRN
            r += 1
ws.cell(row=r + 2, column=1, value='ภัทรลภา ใส่รอไว้ตามที่แจ้ง ถ้าชุด B มีชื่อเธอ ให้ยืนยันก่อนใช้ (ถ้าตัดออก คนถัดไปในลำดับจะขึ้นแทน)')
ws.cell(row=r + 1, column=1, value='เขียว = ยังไม่เคยคุมอิ้งในร่างที่มี (คนใหม่หรือไม่เคยอยู่ในรายชื่ออังกฤษ กลาง/ปลาย 1/69)')
for c, w in zip('ABCDEFGHI', (28, 14, 8, 16, 10, 16, 16, 10, 16)):
    ws.column_dimensions[c].width = w
ws = wb.create_sheet('ผลการกระจาย')
header(ws, 1, ['ชื่อ', 'สแตครวม ก่อน', 'อิ้งใหม่ ชุด A (ใบ)', 'รวมหลัง ชุด A', 'อิ้งใหม่ ชุด B (ใบ)', 'รวมหลัง ชุด B'])
ws.row_dimensions[1].height = 32
gA = collections.Counter(x[2] for x in A); gB = collections.Counter(x[2] for x in B)
r = 2
for n in sorted(ELIG, key=lambda n: (sum(tot[n]), n)):
    vals = [n, sum(tot[n]), gA[n], sum(stA[n]), gB[n], sum(stB[n])]
    for c, x in enumerate(vals, 1):
        cell = ws.cell(row=r, column=c, value=x); cell.border = BOX
        if c > 1: cell.alignment = Alignment(horizontal='center')
        if n in NEW: cell.fill = YEL
    r += 1
base = [sum(tot[n]) for n in ELIG if n not in NEW]
def stat(vs): return f'สูงสุด {max(vs)} | ต่ำสุด {min(vs)} | ห่าง {max(vs) - min(vs)} | SD {statistics.pstdev(vs):.2f}'
ws.cell(row=r + 1, column=1, value='ภาพรวมคนเก่า (ไม่นับคนใหม่)').font = Font(bold=True)
ws.cell(row=r + 2, column=1, value='ก่อนจัด: ' + stat(base))
ws.cell(row=r + 3, column=1, value='หลังชุด A: ' + stat([sum(stA[n]) for n in ELIG if n not in NEW]))
ws.cell(row=r + 4, column=1, value='หลังชุด B: ' + stat([sum(stB[n]) for n in ELIG if n not in NEW]))
ws.cell(row=r + 5, column=1, value=f'ใบอิ้งสูงสุดต่อคน: ชุด A = {max(gA.values())}, ชุด B = {max(gB.values())} (เพดาน {CAP}) | คนที่ไม่ได้รับเลย: ชุด A {len(ELIG) - len(gA)} คน, ชุด B {len(ELIG) - len(gB)} คน')
ws.column_dimensions['A'].width = 16
for c in 'BCDEF': ws.column_dimensions[c].width = 18
print('cap', CAP, 'elig', len(ELIG))
print('A max per person', max(gA.values()), 'B', max(gB.values()))
print('before', stat(base)); print('afterA', stat([sum(stA[n]) for n in ELIG if n not in NEW])); print('afterB', stat([sum(stB[n]) for n in ELIG if n not in NEW]))
wb.save(out)
print('saved', out)
for name, L in (('A', A), ('B', B)):
    print(name, [(x[0][:4], x[1] + 1, x[2]) for x in L])
print('never English among eligible:', [n for n in S if n not in RES and eng[n] == 0])
