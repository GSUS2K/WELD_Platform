import re
from io import BytesIO
from zipfile import ZipFile

import pandas as pd
from openpyxl import Workbook, load_workbook

from auth import check


def read(raw, sheet="", header=1, preview=False):
    check(
        len(raw) <= 20000000 and 1 <= header <= 500,
        "Check file size (20 MB) and header",
    )
    try:
        with ZipFile(BytesIO(raw)) as z:
            check(
                sum(i.file_size for i in z.infolist()) < 100000000, "Workbook too large"
            )
        book = load_workbook(
            BytesIO(raw), read_only=True, data_only=False, keep_links=False
        )
        ws = book[sheet] if sheet else book.worksheets[0]
        check(
            (ws.max_column or 0) <= 500 and (ws.max_row or 0) <= 100000,
            "Split large sheets before import",
        )

        def value(c):
            check(
                c.data_type not in ["f", "e"],
                "Supply values only. Formulas or Excel errors found.",
            )
            v = c.value
            if v is None:
                return ""
            if isinstance(v, int) and re.fullmatch("0+", c.number_format):
                return str(v).zfill(len(c.number_format))
            if getattr(v, "hour", None) == 0 and not (
                v.minute or v.second or v.microsecond
            ):
                return v.date().isoformat() if hasattr(v, "date") else v.isoformat()
            return v.isoformat() if hasattr(v, "isoformat") else str(v)

        rows = ws.iter_rows(min_row=header, max_row=header + 5 if preview else None)
        names = [value(c) for c in next(rows)]
        while names and not names[-1]:
            names.pop()
        check(
            names and all(names) and len(names) == len(set(names)),
            "Choose a row with unique nonempty headings",
        )
        data = []
        for i, row in enumerate(rows, header + 1):
            vals = list(map(value, row))
            if not any(vals):
                continue
            check(not any(vals[len(names) :]), "Values without column headers")
            data.append((i, dict(zip(names, vals))))
        return dict(sheets=book.sheetnames, sheet=ws.title, names=names, rows=data)
    except (KeyError, ValueError, StopIteration):
        check(False, "Check worksheet and header row")
    except Exception as e:
        if hasattr(e, "status_code"):
            raise
        check(False, "Cannot read this XLSX file")


def write(headings, rows, types=()):
    frame = pd.DataFrame(rows, columns=headings, dtype=object)
    book = Workbook()
    ws = book.active
    ws.freeze_panes = "A2"
    for i, row in enumerate([headings, *frame.itertuples(index=False, name=None)], 1):
        for j, v in enumerate(row, 1):
            check(len(str(v)) <= 32767, "Excel cell too long")
            cell = ws.cell(i, j, str(v))
            cell.data_type = "s"
            if i > 1 and v and j <= len(types):
                if types[j - 1] == "Number":
                    cell.value = float(v)
                if types[j - 1] == "Date":
                    from datetime import date

                    cell.value = date.fromisoformat(v)
                    cell.number_format = "yyyy-mm-dd"
    out = BytesIO()
    book.save(out)
    return out.getvalue()
