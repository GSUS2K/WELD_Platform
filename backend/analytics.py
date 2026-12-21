"""One row per current entity. No joins to history or material candidates."""

import csv
from io import StringIO
from typing import Literal

from fastapi import Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import Numeric, cast, func, or_

from auth import access, check, current
from catalog import DB, require, router
from db import Entry, Package, Record
from workbooks import write


class Spec(BaseModel):
    source: int = 0
    package: int = 0
    project: int = 0
    q: str = Field(default="", max_length=200)
    field: str = ""
    equals: str | None = None
    filters: dict[str, str] = {}
    group: str = ""
    pivot: str = ""
    measure: str = ""
    operation: Literal["Count", "Distinct", "Sum", "Average"] = "Count"
    sort: str = ""
    desc: bool = False
    page: int = Field(default=0, ge=0)
    size: int = Field(default=50, ge=1, le=200)
    columns: list[str] = []


def selection(s, u, c):
    packs = [
        p
        for p in s.query(Package)
        if access(u, p.id)
        and (not c.package or p.id == c.package)
        and (not c.project or p.project == c.project)
    ]
    ids = [p.id for p in packs]
    if c.source:
        d = require(s, u, c.source)
        check(d.scope is None or d.scope in ids, "Choose the register's package")
        fields = {x["id"]: x for x in d.fields}
        model = Entry
        query = s.query(model).filter_by(dataset=d.id)
    else:
        model = Record
        query = s.query(model).filter(Record.kind == "weld", Record.package.in_(ids))
        fields = {
            x["name"]: dict(
                id=x["name"], label=x.get("label") or x["name"], type=x.get("type")
            )
            for p in packs
            for x in p.config["weld"]
        }
        fields["@status"] = dict(id="@status", label="Workflow status", type="Text")

    def value(k):
        check(k in fields, "Choose a registered field")
        return (
            Record.status
            if k == "@status"
            else func.coalesce(model.data[k].as_string(), "")
        )

    if c.q:
        query = query.filter(
            or_(*(value(k).icontains(c.q, autoescape=True) for k in fields))
        )
    for k, v in c.filters.items():
        query = query.filter(value(k) == v)
    if c.equals is not None:
        query = query.filter(value(c.field) == c.equals)
    return model, query, fields, value


def build(s, u, c, limit=None):
    model, query, fields, value = selection(s, u, c)
    headers = list(dict.fromkeys(c.columns or fields))
    check(all(k in fields for k in headers), "Unknown column")
    if c.group:
        keys = [value(c.group)]
        if c.pivot:
            keys.append(value(c.pivot))
        expr = func.count(model.id)
        if c.operation != "Count":
            m = func.nullif(value(c.measure), "")
            if c.operation == "Distinct":
                expr = func.count(func.distinct(m))
            else:
                check(
                    fields[c.measure].get("type") == "Number", "Choose a numeric field"
                )
                expr = (func.sum if c.operation == "Sum" else func.avg)(
                    cast(m, Numeric(32, 10))
                )
        grouped = (
            query.with_entities(*keys, expr)
            .group_by(*keys)
            .order_by(*keys)
            .limit(5001)
            .all()
        )
        check(len(grouped) <= 5000, "Narrow the grouping to 5,000 cells")
        categories = (
            list(dict.fromkeys(x[1] for x in grouped)) if c.pivot else [c.operation]
        )
        check(len(categories) <= 200, "Too many pivot columns")
        table = {}
        for row in grouped:
            key = row[0]
            category = row[1] if c.pivot else c.operation
            table.setdefault(key, {})[category] = (
                float(row[-1]) if row[-1] is not None else None
            )
        return dict(
            total=query.count(),
            headers=[fields[c.group]["label"], *categories],
            rows=[
                [key, *[cells.get(x) for x in categories]]
                for key, cells in table.items()
            ],
        )
    if c.sort:
        query = query.order_by(value(c.sort).desc() if c.desc else value(c.sort))
    query = query.order_by(model.id)
    total = query.count()
    if limit:
        check(total <= limit, "Filter to 50,000 records before export")
    rows = query.limit(limit or c.size).offset(0 if limit else c.page * c.size).all()
    return dict(
        total=total,
        headers=[fields[k]["label"] for k in headers],
        rows=[
            [r.status if k == "@status" else r.data.get(k, "") for k in headers]
            for r in rows
        ],
        items=[
            dict(
                id=r.id,
                revision=r.revision,
                data=r.data,
                origin=r.origin if c.source else {"package": r.package},
            )
            for r in rows
        ],
    )


@router.post("/report")
def report(
    s: DB, request: Request, c: Spec, format: Literal["json", "csv", "xlsx"] = "json"
):
    u = current(s, request, "export" if format != "json" else None)
    result = build(s, u, c, None if format == "json" else 50000)
    if format == "json":
        return result
    rows = [["" if v is None else v for v in r] for r in result["rows"]]
    if format == "xlsx":
        return Response(
            write(result["headers"], rows),
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )
    buf = StringIO()
    for row in [result["headers"], *rows]:
        csv.writer(buf).writerow(
            [
                (
                    "'" + v
                    if isinstance(v, str)
                    and v.lstrip().startswith(("=", "+", "-", "@"))
                    else v
                )
                for v in row
            ]
        )
    return Response(buf.getvalue().encode("utf-8-sig"), media_type="text/csv")


class Compare(BaseModel):
    left: Spec
    right: Spec
    keys: list[tuple[str, str]] = Field(min_length=1, max_length=6)
    compare: list[tuple[str, str]] = Field(max_length=60)


@router.post("/compare")
def reconcile(s: DB, request: Request, c: Compare):
    u = current(s, request)
    lm, left, _, lv = selection(s, u, c.left)
    rm, right, _, rv = selection(s, u, c.right)
    for a, b in [*c.keys, *c.compare]:
        lv(a)
        rv(b)

    def item(r, src):
        return dict(
            id=r.id,
            data={**r.data, **({} if src else {"@status": r.status})},
            origin=r.origin if src else {"package": r.package},
        )

    output = []
    for row in (
        left.order_by(lm.id).limit(c.left.size).offset(c.left.page * c.left.size)
    ):
        first = item(row, c.left.source)
        key = [first["data"].get(a, "") for a, b in c.keys]
        matches = (
            right.filter(*(rv(b) == v for (_, b), v in zip(c.keys, key))).limit(6).all()
            if all(k.strip() for k in key)
            else []
        )
        found = [item(r, c.right.source) for r in matches]
        state = (
            "Missing key"
            if not all(k.strip() for k in key)
            else "Not found in selected source"
            if not found
            else "Conflicting matches"
            if len(found) > 1
            else "Changed"
            if any(
                first["data"].get(a, "") != found[0]["data"].get(b, "")
                for a, b in c.compare
            )
            else "Unchanged"
            if c.compare
            else "Found"
        )
        output.append(dict(left=first, right=found, state=state, key=key))
    return dict(items=output, total=left.count())
