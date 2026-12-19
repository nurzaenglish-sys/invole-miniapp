# Уроки из книг (закрытые материалы)

`lessons.json` собирается из книг Н. А. Турганалиевой (Grammar Steps A1–C2, Sounds & Speaking A1,
Grammar Steps 4 · ORT Tests B2, Verb Power 500, Verb Power Workbook). Книги защищены авторским правом, поэтому файл **не хранится
в репозитории** (`lessons/*.json` в `.gitignore`) и не попадает на GitHub Pages.

Как загрузить уроки в бота (Cloudflare-версия):
1. Напишите боту в личку `/teacher` — первый, кто это сделает, становится учителем
   (или укажите свои Telegram ID в переменной `ADMIN_IDS` в настройках Worker).
2. Отправьте боту файл `lessons.json` документом. Бот ответит, сколько уроков, вопросов ОРТ и глаголов загружено.

Как пересобрать файл из PDF:
```bash
pdftotext -layout Grammar_Steps_A1.pdf A1.txt   # и так для каждой книги
python3 tools/parse_books.py units.json A1.txt:A1 Sounds.txt:A1S A2.txt:A2 B1.txt:B1 B2.txt:B2 C1.txt:C1 C2.txt:C2
python3 tools/pdf_columns.py ORT_Tests_B2.pdf ort_x.txt 300 && pdftotext -layout ORT_Tests_B2.pdf ort_layout.txt
python3 tools/parse_ort.py ort_x.txt ort.json ort_layout.txt
python3 tools/parse_verbs.py Verb_Power_500.pdf verbs.json
pdftotext -layout Verb_Power_Workbook.pdf wb.txt && python3 tools/pdf_columns.py Verb_Power_Workbook.pdf wb_cols.txt 300
python3 tools/parse_workbook.py wb.txt wb_cols.txt workbook.json
python3 tools/build_lessons.py units.json ort.json verbs.json lessons/lessons.json workbook.json
```
