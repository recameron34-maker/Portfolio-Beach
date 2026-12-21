"""Build the offline field mapping checklist from the blank Lab workbook.

Run from the main checkout with openpyxl and XlsxWriter installed. No business records are read.
"""
from pathlib import Path
from collections import Counter
import json

import openpyxl
import xlsxwriter

root = Path(__file__).resolve().parents[2]
folder = root / 'ChatGPT' / 'previews'
book = openpyxl.load_workbook(folder / 'Portfolio-Beach-PE-template.xlsx', read_only=True)
rows = list(book['Field guide'].values)[1:]
book.close()
assert len(rows) == len({(r[1], r[2]) for r in rows}) == 1015
areas = Counter(r[0] for r in rows)
colors = json.loads((Path.cwd() / 'config' / 'brand.json').read_text())['colors']
ink, sand, blue = (colors['brand'][k] for k in ('primary', 'sand', 'accent'))
brass = colors['brand'].get('brass', '#B39159')
good, bad = colors['status']['good'], colors['status']['bad']
target = folder / 'Portfolio-Beach-source-review.xlsx'
wb = xlsxwriter.Workbook(target, {'strings_to_urls': False})
summary, fields, gaps = [wb.add_worksheet(k) for k in ('Review', 'Fields', 'Additional needs')]


def style(**opts):
    return wb.add_format({'font_name': 'Aptos', 'font_size': 11, 'font_color': ink,
                          'valign': 'vcenter', **opts})


title = style(font_name='Georgia', font_size=19, font_color='#FFFFFF', bg_color=ink, indent=1)
sub = style(bg_color=sand, text_wrap=True, indent=1)
head = style(font_color='#FFFFFF', bg_color=ink, bold=True, text_wrap=True, indent=1)
regular = [style(bg_color=c, text_wrap=True, indent=1) for c in ['#FBF9F5', '#F3EFE7']]
enter = style(font_color='#28587A', bg_color='#F2F7FB', bottom=1, bottom_color='#E1EAF2',
              text_wrap=True, indent=1)
score = style(font_size=14, bold=True, align='center', bg_color=sand)
status = {'Confirmed': good, 'Gap': bad, 'Missing details': bad, 'External': ink}
options = ['Unreviewed', 'Confirmed', 'Gap', 'External', 'Out of scope']
for sheet, widths, heading, note in [
    (summary, [24, 14, 16, 14, 14, 18, 19, 19], 'Portfolio Beach   /   PE source review',
     'Offline checklist only. Keep the completed copy inside the approved environment. '
     'Use roles and field names. Never paste client names, values, credentials or bank details.'),
    (fields, [19, 28, 30, 13, 15, 20, 23, 25, 28, 34, 22, 45, 35], 'Field inventory   /   1,015 inputs',
     'Filter by area, sheet or required status. Complete the blue columns. A confirmed mapping needs '
     'a source system, field and responsible role. Required means required on a supplied row.'),
    (gaps, [24, 34, 25, 30, 21, 24, 50], 'Additional needs   /   Missing from the template',
     'List firm-specific requirements without entering any actual data. Keep an owner role and a '
     'decision for each item. These entries are separate from the field inventory.'),
]:
    sheet.hide_gridlines(2)
    sheet.set_tab_color(ink if sheet is summary else blue if sheet is fields else brass)
    for col, width in enumerate(widths):
        sheet.set_column(col, col, width)
    end = min(7, len(widths) - 1)
    sheet.merge_range(0, 0, 0, end, heading, title)
    sheet.merge_range(1, 0, 1, end, note, sub)
    sheet.set_row(0, 41)
    sheet.set_row(1, 40)
    sheet.set_row(3, 34)
    sheet.set_zoom(90)
    sheet.set_landscape()
    sheet.fit_to_pages(1, 0)
    sheet.repeat_rows(0, 3)

fields.write_row(3, 0, ['Area', 'Worksheet', 'Column', 'Type', 'Required', 'Review status',
                        'Source system', 'Source field', 'Owner role', 'Conversion or notes',
                        'Review result', 'Link or allowed values', 'Portal reference'], head)
fields.freeze_panes(4, 3)
last = 4 + len(rows)
fields.autofilter(3, 0, last - 1, 12)
fields.data_validation('F5:F'+str(last), {'validate': 'list', 'source': options})
for i, record in enumerate(rows, 4):
    n = i + 1
    fmt = regular[i % 2]
    fields.set_row(i, 42 if len(str(record[5])) < 75 else 95)
    fields.write_row(i, 0, record[:5], fmt)
    fields.write(i, 5, options[0], enter)
    for c in range(6, 10):
        fields.write_blank(i, c, None, enter)
    formula = f'=IF(F{n}="","Unreviewed",IF(AND(F{n}="Confirmed",COUNTBLANK(G{n}:I{n})>0),"Missing details",F{n}))'
    fields.write_formula(i, 10, formula, fmt, 'Unreviewed')
    fields.write_row(i, 11, record[5:], fmt)
for tag, color in status.items():
    fields.conditional_format('K5:K'+str(last), {
        'type': 'cell', 'criteria': 'equal to', 'value': '"'+tag+'"',
        'format': style(font_color=color, bold=True),
    })

summary.write_row(3, 0, ['Area', 'Fields', 'Confirmed', 'Gap', 'External', 'Out of scope',
                          'Missing details', 'Unreviewed'], head)
summary.freeze_panes(4, 1)
for i, (area, count) in enumerate(areas.items(), 4):
    n = i + 1
    fmt = regular[i % 2]
    summary.set_row(i, 28)
    summary.write(i, 0, area, fmt)
    summary.write(i, 1, count, fmt)
    for j, letter in enumerate('CDEFGH', 2):
        formula = f'=COUNTIFS(Fields!$A$5:$A${last},$A{n},Fields!$K$5:$K${last},{letter}$4)'
        summary.write_formula(i, j, formula, fmt, count if letter == 'H' else 0)
total = 4 + len(areas)
summary.set_row(total, 32)
summary.write(total, 0, 'All inputs', score)
for j, letter in enumerate('BCDEFGH', 1):
    summary.write_formula(total, j, f'=SUM({letter}5:{letter}{total})', score,
                          len(rows) if letter in 'BH' else 0)
for offset, note in enumerate([
    'Begin with Holdings and Control totals. Use the template’s Input map to select the modules needed for the pilot.',
    'Confirmed means a source field and owner are known. It does not certify the values or authorize the use of real data.',
    'Gap means an input is needed but unavailable. External means it belongs in an approved system outside the workbook.',
    'Record any requirement missing from the list on Additional needs. Review gaps and exceptions before any transfer.',
    'Import only the separate synthetic PE template into the trial. This checklist contains no portfolio records.'
], 2):
    summary.merge_range(total + offset, 0, total + offset, 7, note, sub)
    summary.set_row(total + offset, 33)

gaps.write_row(3, 0, ['Area', 'Missing requirement', 'Source system', 'Proposed source field',
                     'Owner role', 'Status', 'Decision or next check'], head)
gaps.freeze_panes(4, 2)
gaps.data_validation('F5:F104', {'validate': 'list', 'source': ['Open', 'In review', 'Resolved', 'External']})
gaps.autofilter('A4:G104')
for i in range(4, 104):
    gaps.set_row(i, 34)
    for j in range(7):
        gaps.write_blank(i, j, None, enter)
wb.close()
check = openpyxl.load_workbook(target, data_only=True)
assert check['Review'].cell(total+1, 2).value == check['Review'].cell(total+1, 8).value == len(rows)
assert check['Fields'].max_row == last and check['Review'].cell(total+1, 3).value == 0
check.close()
print(target.name, len(rows), 'unreviewed')
