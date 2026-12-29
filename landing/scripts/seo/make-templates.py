"""Makes the free files behind /templates (content/templates.js).

    python3 scripts/seo/make-templates.py        needs: openpyxl, python-docx, formulas

Formulas in tour-package-cost-calculator.xlsx mirror src/lib/tripCost.js.
"""
import re
import zipfile
from datetime import date
from pathlib import Path
from xml.sax.saxutils import escape

import formulas

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor
from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.worksheet.datavalidation import DataValidation

OUT = Path(__file__).resolve().parents[2] / "public" / "downloads"
INR = '"₹"#,##0'
INR2 = '"₹"#,##0.00'
PCT = "0.0%"
DATE = "dd mmm yyyy"
INK = "1A1A1A"
INPUT = PatternFill("solid", fgColor="FFF8D6")
HEAD = PatternFill("solid", fgColor=INK)
SOFT = PatternFill("solid", fgColor="F2F0EA")
LINE = Side(style="thin", color="D5D2C8")
BOX = Border(left=LINE, right=LINE, top=LINE, bottom=LINE)
FOOT = "Free template from ezzysync.com/templates"


def font(**kw):
    return Font(name="Arial", size=kw.pop("size", 10), **kw)


def put(ws, ref, value, *, fmt=None, bold=False, fill=None, color=INK, size=10, wrap=False, align=None, box=False):
    c = ws[ref]
    c.value = value
    c.font = font(bold=bold, color=color, size=size)
    if fmt:
        c.number_format = fmt
    if fill:
        c.fill = fill
    if wrap or align:
        c.alignment = Alignment(wrap_text=wrap, horizontal=align, vertical="top" if wrap else "center")
    if box:
        c.border = BOX
    return c


def user_input(ws, ref, value, fmt=None, **kw):
    return put(ws, ref, value, fmt=fmt, fill=INPUT, color="0000FF", box=True, **kw)


def head_row(ws, row, labels, first="A"):
    for i, label in enumerate(labels):
        c = ws.cell(row=row, column=ord(first) - 64 + i, value=label)
        c.font = font(bold=True, color="FFFFFF")
        c.fill = HEAD
        c.alignment = Alignment(wrap_text=True, vertical="center")


def one_page(ws, area=None, landscape=False):
    ws.page_setup.paperSize = ws.PAPERSIZE_A4
    ws.page_setup.orientation = "landscape" if landscape else "portrait"
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0 if landscape else 1
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.sheet_view.showGridLines = False
    if area:
        ws.print_area = area


def cost_calculator():
    wb = Workbook()
    ws = wb.active
    ws.title = "Calculator"
    for col, w in zip("ABCDE", (40, 16, 4, 36, 18)):
        ws.column_dimensions[col].width = w
    put(ws, "A1", "Tour package cost calculator", bold=True, size=16)
    put(ws, "A2", "Change the yellow cells. Everything else is worked out. The figures below are an example.", color="666666")
    head_row(ws, 4, ["Your costs", "Enter"])
    fields = [
        ("Travellers", 12, "0"),
        ("Nights", 3, "0"),
        ("Room cost per night", 2400, INR),
        ("People per room", 3, "0"),
        ("Meals per person per day", 500, INR),
        ("Activities and entry per person", 800, INR),
        ("Vehicle, whole trip", 26000, INR),
        ("Guide and other shared costs", 6000, INR),
        ("Your margin on cost", 0.20, PCT),
        ("GST (confirm the rate with your accountant)", 0.05, PCT),
    ]
    for i, (label, value, fmt) in enumerate(fields):
        put(ws, f"A{5 + i}", label, box=True)
        user_input(ws, f"B{5 + i}", value, fmt)
    head_row(ws, 4, ["Result", "Amount"], first="D")
    results = [
        ("Rooms needed", "=ROUNDUP(B5/B8,0)", "0"),
        ("Hotel", "=E5*B6*B7", INR),
        ("Meals (nights + 1 days)", "=B5*(B6+1)*B9", INR),
        ("Activities and entry", "=B5*B10", INR),
        ("Vehicle, guide and shared", "=B11+B12", INR),
        ("Total cost", "=SUM(E6:E9)", INR),
        ("Your margin", "=E10*B13", INR),
        ("GST", "=(E10+E11)*B14", INR),
        ("Group total to charge", "=E10+E11+E12", INR),
        ("Cost per person", "=E10/B5", INR),
        ("PRICE PER PERSON", "=E13/B5", INR),
    ]
    for i, (label, f, fmt) in enumerate(results):
        last = i == len(results) - 1
        put(ws, f"D{5 + i}", label, box=True, bold=last or label == "Total cost", fill=SOFT if last else None)
        put(ws, f"E{5 + i}", f, fmt=fmt, box=True, bold=last or label == "Total cost", fill=SOFT if last else None)
    put(ws, "A18", "If the group size changes", bold=True, size=12)
    put(ws, "A19", "Rooms, meals and tickets change with people. The vehicle and guide don't.", color="666666")
    head_row(ws, 20, ["Travellers", "Price per person"])
    for i, n in enumerate((4, 6, 8, 10, 12, 15, 20)):
        r = 21 + i
        user_input(ws, f"A{r}", n, "0", align="left")
        put(ws, f"B{r}", f"=(ROUNDUP(A{r}/$B$8,0)*$B$6*$B$7+A{r}*(($B$6+1)*$B$9+$B$10)+$B$11+$B$12)*(1+$B$13)*(1+$B$14)/A{r}", fmt=INR, box=True)
    put(ws, "A29", "A bigger group may need a second vehicle. Raise the vehicle cost before you use those rows.", color="666666")
    put(ws, "A31", FOOT, color="888888", size=8)
    whole = DataValidation(type="whole", operator="greaterThanOrEqual", formula1="1", showErrorMessage=True, error="Enter a whole number, 1 or more.")
    ws.add_data_validation(whole)
    for ref in ("B5", "B8", "A21:A27"):
        whole.add(ref)
    one_page(ws, "A1:E31")
    wb.save(OUT / "tour-package-cost-calculator.xlsx")


def invoice():
    wb = Workbook()
    ws = wb.active
    ws.title = "Invoice"
    for col, w in zip("ABCDEF", (6, 44, 12, 12, 16, 18)):
        ws.column_dimensions[col].width = w
    user_input(ws, "A1", "Your Agency Name", bold=True, size=16)
    ws.merge_cells("A1:D1")
    user_input(ws, "E1", "Tax invoice", bold=True)
    ws.merge_cells("E1:F1")
    kind = DataValidation(type="list", formula1='"Tax invoice,Proforma invoice"', allow_blank=False)
    ws.add_data_validation(kind)
    kind.add("E1")
    for r, text in ((2, "Address line, City, State, PIN"), (3, "Phone, email"), (4, "GSTIN: 00AAAAA0000A0Z0")):
        user_input(ws, f"A{r}", text)
        ws.merge_cells(f"A{r}:D{r}")
    for r, label, value, fmt in ((2, "Invoice no.", "2026-27/001", None), (3, "Date", date(2026, 12, 29), DATE), (4, "Balance due by", date(2027, 1, 20), DATE)):
        put(ws, f"E{r}", label, color="666666")
        user_input(ws, f"F{r}", value, fmt, align="right")
    put(ws, "A6", "Bill to", bold=True)
    for r, text in ((7, "Customer name (example)"), (8, "Address, City, State"), (9, "Customer GSTIN, if any")):
        user_input(ws, f"A{r}", text)
        ws.merge_cells(f"A{r}:D{r}")
    put(ws, "E7", "Tax type", color="666666")
    user_input(ws, "F7", "CGST + SGST", align="right")
    put(ws, "E8", "GST rate", color="666666")
    user_input(ws, "F8", 0.05, PCT)
    put(ws, "E9", "Place of supply", color="666666")
    user_input(ws, "F9", "Your state", align="right")
    tax = DataValidation(type="list", formula1='"CGST + SGST,IGST"', allow_blank=False)
    ws.add_data_validation(tax)
    tax.add("F7")
    head_row(ws, 11, ["No.", "Description", "SAC", "Travellers", "Rate", "Amount"])
    lines = [("Kerala package, 5 nights / 6 days, 10 to 15 Jan 2027 (example)", "998555", 4, 18000), ("Extra night in Kochi (example)", "998555", 4, 2000), (None, None, None, None), (None, None, None, None)]
    for i, (d, sac, q, rate) in enumerate(lines):
        r = 12 + i
        put(ws, f"A{r}", i + 1, box=True, align="center")
        user_input(ws, f"B{r}", d, wrap=True)
        user_input(ws, f"C{r}", sac)
        user_input(ws, f"D{r}", q, "0")
        user_input(ws, f"E{r}", rate, INR2)
        put(ws, f"F{r}", f'=IF(OR(D{r}="",E{r}=""),0,D{r}*E{r})', fmt=INR2, box=True)
        ws.row_dimensions[r].height = 30
    totals = [
        ("Taxable value", "=SUM(F12:F15)"),
        ("CGST", '=IF(F7="IGST",0,ROUND(F16*F8/2,2))'),
        ("SGST", '=IF(F7="IGST",0,ROUND(F16*F8/2,2))'),
        ("IGST", '=IF(F7="IGST",ROUND(F16*F8,2),0)'),
        ("Total", "=SUM(F16:F19)"),
        ("Advance received", 25000),
        ("Balance due", "=F20-F21"),
    ]
    for i, (label, v) in enumerate(totals):
        r = 16 + i
        strong = label in ("Total", "Balance due")
        put(ws, f"E{r}", label, bold=strong, box=True, fill=SOFT if strong else None)
        if label == "Advance received":
            user_input(ws, f"F{r}", v, INR2)
        else:
            put(ws, f"F{r}", v, fmt=INR2, bold=strong, box=True, fill=SOFT if strong else None)
    put(ws, "A16", "Pay to", bold=True)
    for r, text in ((17, "UPI: youragency@bank"), (18, "Account name, bank, account number"), (19, "IFSC code")):
        user_input(ws, f"A{r}", text)
        ws.merge_cells(f"A{r}:D{r}")
    put(ws, "A24", "Terms", bold=True)
    user_input(ws, "A25", "Balance to be paid before the due date. Cancellation as per the terms shared with your itinerary.", wrap=True)
    ws.merge_cells("A25:F25")
    ws.row_dimensions[25].height = 32
    put(ws, "E28", "For Your Agency Name", color="666666")
    put(ws, "E31", "Authorised signatory", color="666666")
    put(ws, "A33", FOOT, color="888888", size=8)
    one_page(ws, "A1:F33")

    how = wb.create_sheet("How to use")
    how.column_dimensions["A"].width = 100
    how.sheet_view.showGridLines = False
    for i, t in enumerate([
        "How to use this invoice",
        "1. Change the yellow cells only. White cells are worked out.",
        "2. Tax type: choose CGST + SGST or IGST. It depends on the place of supply, so ask your accountant if you are not sure.",
        "3. GST rate: 5% is only the example. Use the rate your accountant has confirmed.",
        "4. Choose Proforma invoice while the price can change, and Tax invoice when you bill.",
        "5. Keep one running number series for tax invoices, without gaps.",
        "6. Clear the example customer, lines and advance before your first real invoice.",
        "This is a format, not tax advice.",
    ]):
        put(how, f"A{1 + i}", t, bold=i == 0, size=14 if i == 0 else 10, wrap=True)
    wb.save(OUT / "travel-invoice-format.xlsx")


def rate_sheet():
    wb = Workbook()
    ws = wb.active
    ws.title = "Rates"
    put(ws, "A1", "Hotel rate sheet", bold=True, size=16)
    put(ws, "A2", "One row for each season, room and meal plan. Yellow cells are yours to fill; grey columns are worked out. The first three rows are examples.", color="666666")
    cols = [("Hotel", 22), ("City", 13), ("Star", 7), ("Season", 14), ("From", 13), ("To", 13), ("Room category", 18), ("Meal plan", 8), ("Net rate per night (2 people)", 13), ("Tax on net rate", 9),
            ("Extra adult", 11), ("Child with bed", 11), ("Markup", 9), ("Your cost incl. tax", 13), ("Selling rate per night", 13), ("Profit per night", 12), ("Rates valid until", 13), ("Contact", 22), ("Notes", 30)]
    head_row(ws, 4, [c for c, _ in cols])
    for i, (_, w) in enumerate(cols):
        ws.column_dimensions[chr(65 + i)].width = w
    ws.row_dimensions[4].height = 44
    ex = [
        ("Example Valley Resort", "Manali", 3, "Regular", date(2027, 1, 5), date(2027, 3, 31), "Deluxe Valley View", "CP", 2800, 0.05, 900, 600, 0.15, date(2027, 3, 31), "Sales desk, phone", "Child below 5 free without bed"),
        ("Example Valley Resort", "Manali", 3, "Summer peak", date(2027, 4, 15), date(2027, 6, 30), "Deluxe Valley View", "MAP", 4200, 0.05, 1300, 900, 0.15, date(2027, 6, 30), "Sales desk, phone", "Minimum 2 nights"),
        ("Example Lake House", "Udaipur", 4, "Christmas", date(2027, 12, 22), date(2028, 1, 2), "Premium Lake View", "AP", 8200, 0.18, 2200, 1500, 0.12, date(2027, 11, 30), "Reservations, email", "Gala dinner extra on 24 and 31 Dec"),
    ]
    for r in range(5, 45):
        row = ex[r - 5] if r - 5 < len(ex) else (None,) * 16
        for col, v in zip("ABCDEFGHIJKLM", row[:13]):
            user_input(ws, f"{col}{r}", v, DATE if col in "EF" else INR if col in "IKL" else PCT if col in "JM" else None)
        put(ws, f"N{r}", f'=IF(I{r}="","",I{r}*(1+J{r}))', fmt=INR, fill=SOFT, box=True)
        put(ws, f"O{r}", f'=IF(I{r}="","",N{r}*(1+M{r}))', fmt=INR, fill=SOFT, box=True, bold=True)
        put(ws, f"P{r}", f'=IF(I{r}="","",O{r}-N{r})', fmt=INR, fill=SOFT, box=True)
        for col, v in zip("QRS", row[13:]):
            user_input(ws, f"{col}{r}", v, DATE if col == "Q" else None)
    plan = DataValidation(type="list", formula1='"EP,CP,MAP,AP"', allow_blank=True)
    ws.add_data_validation(plan)
    plan.add("H5:H44")
    ws.freeze_panes = "B5"
    ws.auto_filter.ref = "A4:S44"
    put(ws, "A46", "EP room only. CP with breakfast. MAP with breakfast and dinner. AP with all meals. The tax on a hotel rate depends on the room price: ask the hotel.", color="666666")
    put(ws, "A47", FOOT, color="888888", size=8)
    one_page(ws, "A1:S47", landscape=True)
    ws.print_title_rows = "4:4"
    wb.save(OUT / "hotel-rate-sheet.xlsx")


def voucher():
    doc = Document()
    sec = doc.sections[0]
    sec.page_width, sec.page_height = Cm(21), Cm(29.7)
    sec.left_margin = sec.right_margin = Cm(2)
    sec.top_margin = sec.bottom_margin = Cm(1.6)
    base = doc.styles["Normal"]
    base.font.name = "Arial"
    base.element.rPr.rFonts.set(qn("w:eastAsia"), "Arial")
    base.font.size = Pt(10)
    base.paragraph_format.space_after = Pt(3)
    blue = RGBColor(0x1D, 0x4E, 0xD8)

    def para(text, *, size=10, bold=False, color=None, align=None, after=3, style=None):
        p = doc.add_paragraph(style=style)
        run = p.add_run(text)
        run.font.size, run.bold = Pt(size), bold
        if color is not None:
            run.font.color.rgb = color
        if align:
            p.alignment = align
        p.paragraph_format.space_after = Pt(after)
        return p

    def heading(text):
        p = doc.add_heading(level=2)
        run = p.add_run(text)
        run.font.name, run.font.size, run.font.color.rgb = "Arial", Pt(11), RGBColor(0x1A, 0x1A, 0x1A)
        p.paragraph_format.space_before, p.paragraph_format.space_after = Pt(9), Pt(3)

    def table(rows):
        t = doc.add_table(rows=0, cols=2)
        t.style = "Table Grid"
        t.autofit = False
        t.columns[0].width, t.columns[1].width = Cm(5.5), Cm(11.5)
        for label, value in rows:
            cells = t.add_row().cells
            cells[0].width, cells[1].width = Cm(5.5), Cm(11.5)
            shade = OxmlElement("w:shd")
            for k, v in (("w:val", "clear"), ("w:color", "auto"), ("w:fill", "F2F0EA")):
                shade.set(qn(k), v)
            cells[0]._tc.get_or_add_tcPr().append(shade)
            a = cells[0].paragraphs[0].add_run(label)
            a.bold = True
            b = cells[1].paragraphs[0].add_run(value)
            b.font.color.rgb = blue
            for c in cells:
                c.paragraphs[0].paragraph_format.space_before = c.paragraphs[0].paragraph_format.space_after = Pt(2)

    para("YOUR AGENCY NAME", size=16, bold=True, color=blue, after=0)
    para("Address, City, State. Phone. Email. GSTIN (optional)", color=blue, after=8)
    title = doc.add_heading(level=1)
    r = title.add_run("HOTEL VOUCHER")
    r.font.name, r.font.size, r.font.color.rgb = "Arial", Pt(18), RGBColor(0x1A, 0x1A, 0x1A)
    title.paragraph_format.space_before, title.paragraph_format.space_after = Pt(0), Pt(4)
    para("Replace the blue sample text, then change it to black. Show this voucher and a photo ID at check-in.", size=9, color=RGBColor(0x66, 0x66, 0x66), after=6)
    table([("Voucher number", "HV-0001"), ("Issued on", "5 January 2027"), ("Booking status", "Confirmed"), ("Hotel confirmation number", "Copy this from the hotel's reply")])
    heading("Hotel")
    table([("Name", "Example Valley Resort"), ("Address", "Full address with a landmark"), ("Reception phone", "+91 00000 00000")])
    heading("Guests")
    table([("Lead guest (as on ID)", "Guest name"), ("Adults and children", "2 adults, 1 child (7 years)"), ("Guest phone", "+91 00000 00000")])
    heading("Stay")
    table([("Check-in", "10 January 2027, from 2:00 pm"), ("Check-out", "13 January 2027, by 11:00 am"), ("Nights", "3"), ("Rooms and category", "1 x Deluxe Valley View"), ("Extra bed", "1, for the child"), ("Meal plan", "MAP: breakfast and dinner"), ("Special requests", "Early check-in requested, subject to availability")])
    heading("Payment")
    table([("Paid by the agency", "Room, breakfast, dinner and extra bed"), ("Paid by the guest at the hotel", "Lunch, laundry, minibar and other extras")])
    heading("Please note")
    for t in ("All adults must carry a valid photo ID. Foreign nationals need a passport and visa.", "Early check-in and late check-out depend on availability and may be charged by the hotel.", "Changes or cancellation go through the agency, as per the terms shared with your booking.", "If there is a problem at check-in, call us first: +91 00000 00000 (24 hours)."):
        p = para(t, style="List Bullet", after=1)
    para("For YOUR AGENCY NAME", bold=True, color=blue, align=WD_ALIGN_PARAGRAPH.RIGHT, after=0).paragraph_format.space_before = Pt(10)
    para("Authorised signatory", align=WD_ALIGN_PARAGRAPH.RIGHT, after=0)
    foot = sec.footer.paragraphs[0]
    fr = foot.add_run(FOOT)
    fr.font.size, fr.font.color.rgb = Pt(8), RGBColor(0x88, 0x88, 0x88)
    doc.core_properties.title = "Hotel voucher format"
    doc.core_properties.author = "EzzySync"
    doc.save(OUT / "hotel-voucher-format.docx")


def store_results(path):
    """openpyxl writes formulas without results, so phone and mail previews show
    empty cells. Work the formulas out once and store the results next to them."""
    solved = formulas.ExcelModel().loads(str(path)).finish().calculate()
    values = {}
    for key, ranges in solved.items():
        m = re.match(r"'\[[^\]]+\](.+)'!([A-Z]+\d+)$", str(key))
        if m:
            values[(m[1].upper(), m[2])] = ranges.value[0, 0]
    with zipfile.ZipFile(path) as z:
        parts = {i: z.read(i.filename) for i in z.infolist()}
    names = re.findall(r'<sheet [^>]*name="([^"]+)"', next(d for i, d in parts.items() if i.filename == "xl/workbook.xml").decode())
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        for info, data in parts.items():
            m = re.match(r"xl/worksheets/sheet(\d+)\.xml", info.filename)
            if m:
                sheet = names[int(m[1]) - 1].upper()

                def fill(c):
                    value = values[(sheet, c[1])]
                    if isinstance(value, str) or str(value) == "":
                        return f'<c r="{c[1]}"{c[2]} t="str">{c[3]}<v>{escape(str(value))}</v></c>'
                    return f'<c r="{c[1]}"{c[2]}>{c[3]}<v>{float(value):.10g}</v></c>'

                data = re.sub(r'<c r="([A-Z]+\d+)"((?: s="\d+")?)>(<f>.*?</f>)<v ?/?>(?:</v>)?</c>', fill, data.decode()).encode()
            z.writestr(info.filename, data)


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    for make in (cost_calculator, invoice, rate_sheet, voucher):
        make()
    for name in ("tour-package-cost-calculator", "travel-invoice-format", "hotel-rate-sheet"):
        store_results(OUT / f"{name}.xlsx")
    print("\n".join(sorted(p.name for p in OUT.iterdir())))
