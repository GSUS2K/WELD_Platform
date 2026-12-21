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

        from openpyxl.utils import get_column_letter
        from collections import Counter

        cached = load_workbook(
            BytesIO(raw), read_only=True, data_only=True, keep_links=False
        )
        values_ws = cached[ws.title]

        def value(c):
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

        options = dict(min_row=header, max_row=header + 5 if preview else None)
        pairs = zip(ws.iter_rows(**options), values_ws.iter_rows(**options))
        original, head = next(pairs)
        labels = [value(c) if c.data_type != "e" else "" for c in head]
        counts = Counter(labels)
        names = []
        for i, label in enumerate(labels, 1):
            column = get_column_letter(i)
            name = (
                label
                if label.strip() and counts[label] == 1
                else f"[{column}] {label.strip() or 'Untitled'}"
            )
            while name in names or name != label and name in labels:
                name = "[" + column + "] " + name
            names.append(name)
        check(names, "No columns found")
        data = []
        unavailable = {}
        formula_count = 0
        for i, (src, row) in enumerate(pairs, header + 1):
            missing = []
            vals = {}
            for j, (cell, c) in enumerate(zip(src, row)):
                if cell.data_type == "f":
                    formula_count += 1
                if c.data_type == "e" or cell.data_type == "f" and c.value is None:
                    missing.append(names[j])
                    vals[names[j]] = ""
                elif c.value is not None:
                    vals[names[j]] = value(c)
            if missing:
                unavailable[i] = missing
            if missing or any(vals.values()):
                data.append((i, {k: vals.get(k, "") for k in names}))
        cached.close()
        book.close()
        return dict(
            sheets=book.sheetnames,
            sheet=ws.title,
            names=names,
            rows=data,
            unavailable=unavailable,
            formulas=formula_count,
        )
    except (KeyError, ValueError, StopIteration):
        check(False, "Check worksheet and header row")
    except Exception as e:
        if hasattr(e, "status_code"):
            raise
        check(False, "Cannot read this XLSX or XLSM file")


def write(headings, rows, types=(), eida=False):
    frame = pd.DataFrame(rows, columns=headings, dtype=object)
    book = Workbook()
    ws = book.active
    ws.freeze_panes = "A2"
    for i, row in enumerate([headings, *frame.itertuples(index=False, name=None)], 1):
        for j, v in enumerate(row, 1):
            check(len(str(v)) <= 32767, "Excel cell too long")
            cell = ws.cell(i, j, str(v))
            cell.data_type = "s"
            if eida and i > 1:
                from datetime import date

                heading = headings[j - 1]
                if heading in ("Date", "QCR Date", "QAR Date"):
                    cell.number_format = "mm-dd-yy"
                    if v and re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", str(v)):
                        try:
                            cell.value = date.fromisoformat(str(v))
                        except ValueError:
                            check(False, "Invalid EIDA date in " + heading)
                continue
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
