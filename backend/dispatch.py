"""Reviewed EIDA workbooks and subsequent explicit confirmation."""

from collections import Counter
from datetime import date
from typing import Literal

from fastapi import Request
from pydantic import BaseModel, Field

from auth import access, check, current
from catalog import DB, require, router
from db import Entry, Event, Export, Package, Record
from policy import HEADINGS, sheet_number
from register import evaluate, image, log
from workbooks import write


class Selection(BaseModel):
    revisions: dict[int, int] = Field(min_length=1)
    versions: dict[int, int]
    repeat: bool = False
    filename: str = Field(default="EIDA", pattern=r"^[\w .-]{1,100}$")
    include: list[int] = []


def permitted(u, item):
    return all(
        access(u, int(k))
        for k in item.snapshot.get("versions", {item.snapshot.get("package"): 0})
    )


@router.post("/dispatch")
def generate(s: DB, request: Request, c: Selection):
    u = current(s, request, "export")
    packs = {
        p.id: p
        for p in s.query(Package)
        .filter(Package.id.in_(c.versions))
        .order_by(Package.id)
        .with_for_update()
        if access(u, p.id)
    }
    rows = (
        s.query(Record)
        .filter(Record.id.in_(c.revisions), Record.kind == "weld")
        .order_by(Record.id)
        .with_for_update()
        .all()
    )
    check(
        len(rows) == len(c.revisions) and all(r.package in packs for r in rows),
        "Unavailable selection",
        403,
    )
    check(
        len({packs[r.package].project for r in rows}) == 1,
        "Choose packages within one project",
    )
    preview = []
    eligible = []
    for r in rows:
        p = packs[r.package]
        check(
            c.revisions[r.id] == r.revision and c.versions[p.id] == p.version,
            "Refresh stale selection",
            409,
        )
        data = evaluate(p, r, [])
        data["normalizeSheet"] = (p.config.get("policy") or {}).get(
            "normalizeSheet", False
        )
        data["applicable"] = packs_applicable(s, r.package)
        errors = [m for level, m in data["issues"] if level == "Error"]
        if [h for h, _ in p.config["eida"]] != HEADINGS:
            errors.append("Standard EIDA mapping required")
        if p.config["match"]:
            errors.append("Use the legacy package exporter")
        if data["context"].get("archived"):
            errors.append("Start a historical revision first")
        if data["context"].get("sample"):
            errors.append("Sample only")
        if r.status != "Approved" and not (
            c.repeat and r.status in ["Exported", "Uploaded to EIDA", "Accepted"]
        ):
            errors.append("Approval or explicit re-export required")
        preview.append(
            dict(
                id=r.id,
                package=p.name,
                version=p.version,
                errors=errors,
                warnings=[m for level, m in data["issues"] if level != "Error"],
                values=data["upload"],
            )
        )
        if not errors:
            eligible.append((r, data))
    if not c.include:
        return preview
    check(
        [r.id for r, x in eligible] == c.include,
        "Eligibility changed. Preview again.",
        409,
    )
    versions = {r.package: packs[r.package].version for r, x in eligible}
    book = Export(
        name=c.filename + ".xlsx",
        content=write(
            HEADINGS,
            [[data["upload"][h] for h in HEADINGS] for r, data in eligible],
            eida=True,
        ),
        snapshot=dict(
            versions=versions, records=[data for r, data in eligible], fields=HEADINGS
        ),
    )
    s.add(book)
    s.flush()
    for pid in versions:
        ids = [r.id for r, x in eligible if r.package == pid]
        log(
            s,
            u,
            "Workbook exported",
            packs[pid],
            export=book.id,
            name=book.name,
            count=len(ids),
            kind="eida",
            ids=ids,
        )
    for r, data in eligible:
        if r.status == "Approved":
            r.status = "Exported"
        s.flush()
        log(
            s,
            u,
            "Re-exported" if data["status"] != "Approved" else "Exported",
            packs[r.package],
            r,
            before=data,
            after=image(r),
            export=book.id,
        )
    return book.id


def packs_applicable(s, id):
    return (s.get(Package, id).config.get("policy") or {}).get("applicable", HEADINGS)


class Confirmation(BaseModel):
    ids: list[int] = Field(min_length=1)
    submitted: date
    method: Literal["Manual", "Report"]
    reference: str = Field(min_length=1, max_length=500)
    dataset: int = 0
    keys: dict[str, str] = {}


@router.post("/submission/{id}")
def submission(s: DB, request: Request, id: int, c: Confirmation):
    u = current(s, request, "approve")
    book = s.get(Export, id)
    check(book and permitted(u, book), "Workbook unavailable", 403)
    check(
        c.reference.strip() and c.submitted <= date.today(),
        "Provide upload evidence and date",
    )
    check(
        book.snapshot.get("versions")
        or s.query(Event)
        .filter_by(action="Workbook exported")
        .filter(
            Event.changes["export"].as_integer() == id,
            Event.changes["kind"].as_string() == "eida",
        )
        .first(),
        "Choose an EIDA export",
    )
    saved = {x["id"]: x for x in book.snapshot["records"]}
    check(
        set(c.ids) <= saved.keys() and len(set(c.ids)) == len(c.ids),
        "Choose records in this export",
    )
    records = (
        s.query(Record)
        .filter(Record.id.in_(c.ids))
        .order_by(Record.id)
        .with_for_update()
        .all()
    )
    check(len(records) == len(c.ids), "Unavailable records")
    if c.method == "Report":
        check(
            len(set(c.keys.values())) == len(c.keys), "Choose distinct report columns"
        )
        d = require(s, u, c.dataset)
        check(
            d.kind == "history"
            and {"Isometric No.", "Sheet No.", "Weld No."}
            <= c.keys.keys()
            <= set(HEADINGS)
            and set(c.keys.values()) <= {f["id"] for f in d.fields},
            "Map the history identifiers",
        )
        index = {}
        modes = {bool(r.get("normalizeSheet")) for r in saved.values()}
        for x in s.query(Entry).filter_by(dataset=d.id):
            for normalize in modes:
                identity = tuple(
                    sheet_number(x.data.get(k, ""))
                    if normalize and h == "Sheet No."
                    else x.data.get(k, "")
                    for h, k in c.keys.items()
                )
                index.setdefault((normalize, identity), []).append(x.id)
    counts = (
        Counter(tuple(a["upload"].get(h, "") for h in c.keys) for a in saved.values())
        if c.method == "Report"
        else {}
    )
    used = set()
    for r in records:
        x = saved[r.id]
        check(
            r.status == "Exported"
            and r.revision == x["revision"] + (1 if x["status"] == "Approved" else 0),
            "Confirm only unchanged exported revisions",
            409,
        )
        evidence = None
        if c.method == "Report":
            check(not d.scope or d.scope == r.package, "Report package mismatch")
            key = tuple(x["upload"].get(h, "") for h in c.keys)
            hits = index.get((bool(x.get("normalizeSheet")), key), [])
            check(
                all(key) and len(hits) == 1,
                "Missing or ambiguous history match for Weld #" + str(r.id),
            )
            evidence = hits[0]
            check(
                evidence not in used and counts[key] == 1,
                "Multiple exported welds share a report identity",
            )
            actual = s.get(Entry, evidence).data
            differences = []
            for field in d.fields:
                heading = field["label"].strip()
                if heading not in HEADINGS or heading in c.keys:
                    continue
                v = actual.get(field["id"], "")
                expected = x["upload"].get(heading, "")
                if heading not in x.get("applicable", HEADINGS) and not expected:
                    continue
                if v != expected:
                    differences.append(heading)
            check(
                not differences,
                "Weld #"
                + str(r.id)
                + " differs from the report in "
                + ", ".join(differences)
                + ". Resolve before confirmation.",
            )
            used.add(evidence)
        before = image(r)
        r.status = "Uploaded to EIDA"
        r.submitted = True
        s.flush()
        log(
            s,
            u,
            "Upload confirmed",
            s.get(Package, r.package),
            r,
            before=before,
            after=image(r),
            export=id,
            method=c.method,
            submitted=c.submitted.isoformat(),
            reference=c.reference,
            dataset=c.dataset,
            entry=evidence,
            keys=c.keys,
            submittedSnapshot=x["upload"],
        )
