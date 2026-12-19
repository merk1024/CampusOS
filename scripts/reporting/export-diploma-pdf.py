"""Render the editable pre-defense draft, without treating it as a final thesis."""
from pathlib import Path
import argparse
import re
from html import escape

from pypdf import PdfReader
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (
    SimpleDocTemplate, Paragraph, Spacer, PageBreak, LongTable, TableStyle,
    Preformatted,
)

ROOT = Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--source', default='docs/DIPLOMA_PREDEFENSE_DRAFT.md')
parser.add_argument('--output', default='output/pdf/CampusOS_Predefense_Abdusaitov_Erbol.pdf')
parser.add_argument('--date', default='7 November 2026')
parser.add_argument('--edition', default='Pre-defense draft: Sections 1-3')
args = parser.parse_args()
SOURCE = ROOT / args.source
OUTPUT = ROOT / args.output
TITLE = 'Campus OS: Design and Development of an Integrated Web and Mobile Platform for University Management'
for name, file in [('Body', 'arial.ttf'), ('Bold', 'arialbd.ttf'),
                   ('Italic', 'ariali.ttf'), ('Code', 'consola.ttf')]:
    pdfmetrics.registerFont(TTFont(name, f'C:/Windows/Fonts/{file}'))
pdfmetrics.registerFontFamily('Body', normal='Body', bold='Bold', italic='Italic', boldItalic='Bold')
INK = colors.HexColor('#14243A')
ACCENT = colors.HexColor('#175479')
LIGHT = colors.HexColor('#F2F6F9')
RULE = colors.HexColor('#D7E1E9')
body = ParagraphStyle('body', fontName='Body', fontSize=10.2, leading=15,
                      textColor=INK, spaceAfter=8)
if SOURCE.name != 'DIPLOMA_PREDEFENSE_DRAFT.md':
    body.fontSize = 10
    body.leading = 14
    body.spaceAfter = 5
h1 = ParagraphStyle('h1', parent=body, fontName='Bold', fontSize=18, leading=24,
                    spaceAfter=16, keepWithNext=True)
h2 = ParagraphStyle('h2', parent=h1, fontSize=14, leading=20, spaceBefore=14)
h3 = ParagraphStyle('h3', parent=h2, fontSize=11.5, leading=16, spaceBefore=10, spaceAfter=8)
cell = ParagraphStyle('cell', parent=body, fontSize=8.5, leading=12, spaceAfter=0)
code = ParagraphStyle('code', parent=body, fontName='Code', fontSize=8.5, leading=12,
                      backColor=LIGHT, borderPadding=8)
center = ParagraphStyle('center', parent=body, alignment=TA_CENTER, fontSize=12, leading=19)
cover_title = ParagraphStyle('cover', parent=center, fontName='Bold', fontSize=21, leading=29)
small = ParagraphStyle('small', parent=center, fontSize=10, leading=15)


def inline(value):
    value = escape(value.replace('\u2014', '-').replace('\u2013', '-'))
    def link(match):
        label, url = match.groups()
        return f'<link href="{url}" color="#175479">{label}</link>' if url.startswith('https://') else label
    value = re.sub(r'\[([^\]]+)\]\(([^)]+)\)', link, value)
    value = re.sub(r'`([^`]+)`', r'<font name="Code">\1</font>', value)
    value = re.sub(r'\*\*([^*]+)\*\*', r'<b>\1</b>', value)
    return re.sub(r'(?<!\*)\*([^*]+)\*(?!\*)', r'<i>\1</i>', value)


def table(rows):
    count = len(rows[0])
    widths = [55, 217, 231] if rows[0][0] == 'ID' else [503 / count] * count
    content = [[Paragraph(inline(item), cell) for item in row] for row in rows]
    result = LongTable(content, colWidths=widths, repeatRows=1, hAlign='LEFT')
    result.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, 0), LIGHT),
        ('VALIGN', (0, 0), (-1, -1), 'TOP'),
        ('LINEBELOW', (0, 0), (-1, 0), 0.7, ACCENT),
        ('LINEBELOW', (0, 1), (-1, -1), 0.35, RULE),
        ('LEFTPADDING', (0, 0), (-1, -1), 7),
        ('RIGHTPADDING', (0, 0), (-1, -1), 7),
        ('TOPPADDING', (0, 0), (-1, -1), 7),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 7),
    ]))
    return result


story = [Paragraph('CAMPUS OS', cover_title), Spacer(1, 22),
         Paragraph('DIPLOMA PROJECT', center),
         Paragraph(escape(args.edition), small), Spacer(1, 60),
         Paragraph(TITLE, cover_title), Spacer(1, 50),
         Paragraph('Автор: Абдусаитов Эрбол (Abdusaitov Erbol)', center),
         Paragraph('Студенческий номер: 240141052', center),
         Paragraph('Руководитель: Эрмек Досжанов', center), Spacer(1, 45),
         Paragraph('Материалы для предзащиты. Подтверждённые результаты отделены от запланированных проверок. Не является завершённым дипломом или утверждённым титульным листом университета.', small),
         Spacer(1, 18), Paragraph('Текущая реализация: веб-прототип с мобильным доступом через браузер. Отдельное мобильное приложение не заявляется.', small),
         Spacer(1, 26), Paragraph(escape(args.date), small), PageBreak()]
lines = SOURCE.read_text(encoding='utf-8').splitlines()
i = 0
while i < len(lines):
    line = lines[i].strip()
    if not line:
        i += 1
        continue
    if line.startswith('```'):
        language = line[3:]
        block = []
        i += 1
        while i < len(lines) and not lines[i].startswith('```'):
            block.append(lines[i])
            i += 1
        if language == 'mermaid':
            story.append(table([
                ['Слой', 'Ответственность'],
                ['React: компьютер / телефон', 'Общий интерфейс и контекст курса'],
                ['Express API', 'Сессия, роль, проверка доступа к ресурсу'],
                ['Сервисы и БД', 'Учебные записи и согласованный аудит; PostgreSQL / тестовая SQLite'],
                ['Оператор и контрольная точка', 'Экспорт отдельно от БД; доверенный эталон для проверки истории'],
            ]))
        else:
            story.append(Preformatted('\n'.join(block), code))
        i += 1
        continue
    if line.startswith('|'):
        rows = []
        while i < len(lines) and lines[i].strip().startswith('|'):
            values = [v.strip() for v in lines[i].strip().strip('|').split('|')]
            if not all(re.fullmatch(r'[:\- ]+', v) for v in values):
                rows.append(values)
            i += 1
        story.extend([table(rows), Spacer(1, 10)])
        continue
    if line.startswith('#'):
        level = len(line) - len(line.lstrip('#'))
        text = line[level:].strip()
        if SOURCE.name == 'DIPLOMA_PREDEFENSE_DRAFT.md' and level == 2 and text.startswith(('1.', '2.', '3.', 'Приложение A')):
            story.append(PageBreak())
        story.append(Paragraph(inline(text), {1: h1, 2: h2}.get(level, h3)))
        i += 1
        continue
    if line.startswith('- ') or re.match(r'^\d+\. ', line):
        story.append(Paragraph(inline(line), body))
        i += 1
        continue
    paragraph = [line]
    i += 1
    while i < len(lines) and lines[i].strip() and not lines[i].lstrip().startswith(('#', '|', '```', '- ')):
        paragraph.append(lines[i].strip())
        i += 1
    story.append(Paragraph(inline(' '.join(paragraph)), body))


def decorate(canvas, doc):
    if doc.page == 1:
        return
    canvas.saveState()
    canvas.setFont('Body', 8)
    canvas.setFillColor(ACCENT)
    canvas.drawString(46, 816, 'CAMPUS OS / PRE-DEFENSE')
    canvas.setStrokeColor(RULE)
    canvas.line(46, 807, 549, 807)
    canvas.drawString(46, 27, 'Рабочий черновик / Abdusaitov Erbol')
    canvas.drawRightString(549, 27, str(doc.page - 1))
    canvas.restoreState()


OUTPUT.parent.mkdir(parents=True, exist_ok=True)
SimpleDocTemplate(str(OUTPUT), pagesize=A4, leftMargin=46, rightMargin=46,
                  topMargin=50, bottomMargin=47, title=TITLE,
                  author='Abdusaitov Erbol').build(story, onFirstPage=decorate, onLaterPages=decorate)
reader = PdfReader(OUTPUT)
text = '\n'.join(page.extract_text() for page in reader.pages)
required_text = ['Abdusaitov Erbol', 'Эрмек Досжанов', '240141052',
                 'Университетти башкаруу', 'Проектирование и разработка']
if SOURCE.name == 'DIPLOMA_PREDEFENSE_DRAFT.md':
    required_text += ['FR-04', 'UX-02', 'MOB-01', '2,82', '4,09',
                     'Протокол оценки удобства', 'Приложение A']
for required in required_text:
    assert required in text, required
assert all(page.extract_text().strip() for page in reader.pages)
assert 'Cholponbek' not in text and 'Esenbekov' not in text
print(f'PDF verified: {len(reader.pages)} pages; {OUTPUT.name}')
