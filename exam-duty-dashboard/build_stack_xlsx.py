"""Cumulative duty stacks (weekday x period) per person, before the swaps/replacements in changes.json.

Usage: python3 build_stack_xlsx.py data.json out.xlsx
Sheets: history before this round / this round before swaps / combined (history + this round, before swaps).
"""
import sys, json, datetime as dt, collections
import openpyxl
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter

data = json.load(open(sys.argv[1], encoding='utf-8'))
out = sys.argv[2]
chg = json.load(open('changes.json', encoding='utf-8'))
DAYS = ['จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.', 'อา.']
PER = {'08': 1, '12': 2, '15': 3}
col = lambda d, t: dt.date.fromisoformat(d).weekday() * 3 + PER[t[:2]] - 1

# net effect of changes.json on each person's stack (swap + replace + add)
delta = collections.defaultdict(lambda: [0] * 21)
def mv(n, d, t, s): delta[n][col(d, t)] += s
for s in chg.get('swaps', []):
    a, b = s['a'], s['b']
    mv(a['name'], a['date'], a['time'], -1); mv(b['name'], a['date'], a['time'], 1)
    mv(b['name'], b['date'], b['time'], -1); mv(a['name'], b['date'], b['time'], 1)
for r in chg.get('replace', []):
    mv(r['from'], r['date'], r['time'], -1); mv(r['to'], r['date'], r['time'], 1)
for a in chg.get('add', []):
    for r in a['rooms']:
        for w in ([r['teacher']] if r.get('teacher') else []) + r['staff']:
            mv(w, a['date'], a['time'], 1)

people = sorted(data['people'], key=lambda p: (p['kind'] != 'teacher', p['name']))
hist = {p['name']: p['before'] for p in people}
this_pre = {}
for p in people:
    v = [a - b - c for a, b, c in zip(p['after'], p['before'], delta[p['name']])]
    assert min(v) >= 0, (p['name'], v)
    this_pre[p['name']] = v
comb = {n: [a + b for a, b in zip(hist[n], this_pre[n])] for n in hist}

thin = Side(style='thin', color='BBBBBB')
BOX = Border(left=thin, right=thin, top=thin, bottom=thin)
HEAD = PatternFill('solid', fgColor='1F4E78')
DAYFILL = [PatternFill('solid', fgColor=c) for c in ('D9E2F3', 'FFFFFF')]
KIND = {'teacher': 'อาจารย์', 'staff': 'พนักงาน'}

wb = openpyxl.Workbook()
def sheet(title, note, vals, first=False):
    ws = wb.active if first else wb.create_sheet()
    ws.title = title
    ws['A1'] = note; ws['A1'].font = Font(bold=True, size=12)
    for i, h in enumerate(['ประเภท', 'ชื่อ'] + [''] * 21 + ['รวม']):
        c = ws.cell(row=3, column=i + 1, value=h)
    for d in range(7):  # day group header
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
    tot = [0] * 21
    for kind in ('teacher', 'staff'):
        first_row = r
        for p in (q for q in people if q['kind'] == kind):
            v = vals[p['name']]
            ws.cell(row=r, column=1, value=KIND[kind]); ws.cell(row=r, column=2, value=p['name'])
            for i, x in enumerate(v):
                ws.cell(row=r, column=3 + i, value=x)
            ws.cell(row=r, column=24, value=f'=SUM(C{r}:W{r})')
            for c in range(1, 25):
                x = ws.cell(row=r, column=c); x.border = BOX
                if c >= 3:
                    x.alignment = Alignment(horizontal='center')
                    if c < 24:
                        x.fill = DAYFILL[((c - 3) // 3) % 2]
                        if not x.value: x.font = Font(color='BBBBBB')
            ws.cell(row=r, column=24).font = Font(bold=True)
            r += 1
        ws.cell(row=r, column=2, value=f'รวม{KIND[kind]}')
        for c in range(3, 25):
            L = get_column_letter(c)
            ws.cell(row=r, column=c, value=f'=SUM({L}{first_row}:{L}{r - 1})')
        for c in range(1, 25):
            x = ws.cell(row=r, column=c); x.font = Font(bold=True); x.border = BOX
            x.fill = PatternFill('solid', fgColor='FFF2CC')
            if c >= 3: x.alignment = Alignment(horizontal='center')
        r += 2
    ws.column_dimensions['A'].width = 10; ws.column_dimensions['B'].width = 34
    for c in range(3, 25): ws.column_dimensions[get_column_letter(c)].width = 5
    ws.column_dimensions['X'].width = 7
    ws.freeze_panes = 'C5'

sheet('1 สะสมก่อนรอบนี้', 'เวรสะสมก่อนรอบ ' + data['round'] + ' (จากไฟล์สรุปเวรสะสม) แยกวัน x ช่วง', hist, True)
sheet('2 รอบนี้ก่อนแลก', 'เวรรอบ ' + data['round'] + ' ตามผล optimizer ก่อนแลก/เปลี่ยนตัว', this_pre)
sheet('3 รวมก่อนแลก', 'รวมสะสม = ก่อนรอบนี้ + รอบนี้ (ก่อนแลก/เปลี่ยนตัว)', comb)
wb.save(out)
print('saved', out, len(people), 'people;', 'round-before-swap duties:', sum(map(sum, this_pre.values())))
