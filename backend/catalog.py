"""Shared registers, versioned reference data and controlled weld relationships."""

import hashlib
import json
import uuid
from datetime import date
from decimal import Decimal
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Form, Request, UploadFile
from pydantic import BaseModel, Field

from auth import access, check, current, db
from db import Dataset, Design, Entry, Event, Package, Record, Session, WeldContext, now
from processing import after_change, before_change
from register import image, log
from storage import backup
from workbooks import read

router = APIRouter(prefix="/api")
DB = Annotated[Session, Depends(db, scope="function")]


def allowed(u, d):
    return d is not None and (
        access(u, d.scope) if d.scope else (not u.scope or d.kind == "material")
    )


def require(s, u, id):
    d = s.get(Dataset, id)
    check(allowed(u, d), "Register unavailable", 403)
    return d


def catalog(s, u):
    return dict(
        datasets=[d for d in s.query(Dataset).order_by(Dataset.name) if allowed(u, d)],
        designs=[
            d
            for d in s.query(Design).order_by(Design.id.desc())
            if d.owner == u.id or d.shared and (not u.scope or d.kind == "navigation")
        ],
        userId=u.id,
    )


def audit(s, u, d, action, **payload):
    log(
        s,
        u,
        action,
        s.get(Package, d.scope) if d.scope else None,
        dataset=d.id,
        **payload,
    )


class Column(BaseModel):
    id: str = Field(
        default_factory=lambda: "f" + uuid.uuid4().hex,
        pattern="^[fn][a-zA-Z0-9]{1,50}$",
    )
    label: str = Field(min_length=1, max_length=100)
    type: Literal["Text", "Number", "Date"] = "Text"
    required: bool = False
    key: bool = False
    options: list[str] = []
    default: str = ""
    readonly: bool = False
    aliases: list[str] = []
    reference: int | None = None


class Definition(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    kind: Literal["iso", "material", "reference", "drawing", "history", "weekly"] = (
        "reference"
    )
    scope: int | None = None
    fields: list[Column] = Field(min_length=1, max_length=500)
    details: dict[str, str] = {}


def validate_fields(c, s, u):
    names = [k.strip().casefold() for f in c.fields for k in [f.label, *f.aliases]]
    check(
        len(names) == len(set(names)) and all(names),
        "Check for duplicate or empty aliases",
    )
    for f in c.fields:
        if f.reference:
            target = require(s, u, f.reference)
            check(
                f.type == "Text" and target.scope in (None, c.scope),
                "References need a text field and compatible package scope",
            )
    check(
        len(set(x.id for x in c.fields)) == len(c.fields)
        and len(set(x.label.strip().casefold() for x in c.fields)) == len(c.fields)
        and all(x.label.strip() for x in c.fields),
        "Each field needs a unique label and ID",
    )


@router.post("/datasets")
def create(s: DB, request: Request, c: Definition):
    u = current(s, request, "admin")
    validate_fields(c, s, u)
    check("role" not in c.details, "Reserved register role")
    check(
        c.kind not in ["history", "drawing", "weekly"],
        "Create snapshots through import",
    )
    if c.scope:
        check(s.get(Package, c.scope), "Unknown package")
    d = Dataset(**c.model_dump())
    s.add(d)
    s.flush()
    audit(s, u, d, "Register created", after=c.model_dump())
    return d.id


@router.post("/datasets/{id}/fields")
def update(s: DB, request: Request, id: int, version: int, c: Definition):
    u = current(s, request, "admin")
    d = require(s, u, id)
    validate_fields(c, s, u)
    check(d.version == version, "Refresh stale configuration", 409)
    check(d.kind in ("reference", "iso", "material"), "Snapshots are fixed")
    check(c.scope == d.scope, "Register scope cannot change")
    after = c.model_dump()["fields"]
    old = {x["id"]: Column(**x).model_dump() for x in d.fields}
    check(set(old) <= {x["id"] for x in after}, "Cannot remove existing fields")
    if s.query(Entry).filter_by(dataset=id).first():
        for x in after:
            if x["id"] in old:
                check(
                    {**old[x["id"]], "label": x["label"], "aliases": x["aliases"]} == x,
                    "Only rename populated fields",
                )
            else:
                check(not x["key"] and not x["required"], "New fields must be optional")
    before = dict(name=d.name, fields=d.fields)
    if d.details.get("role") in ("overall", "package"):
        for peer in s.query(Dataset).filter_by(kind="material"):
            if peer.id != d.id and peer.details.get("role") in ("overall", "package"):
                check(
                    all(
                        not f["key"] and not f["required"]
                        for f in after
                        if f["id"] not in old
                    ),
                    "Additional shared fields must be optional",
                )
                check(
                    all(
                        {**old[f["id"]], "label": f["label"], "aliases": f["aliases"]}
                        == f
                        for f in after
                        if f["id"] in old
                    ),
                    "Keep shared material types stable",
                )
                audit(
                    s,
                    u,
                    peer,
                    "Material schema synchronized",
                    before=peer.fields,
                    after=after,
                )
                peer.fields = after
    d.details = {
        **d.details,
        "adminOnly": c.details.get("adminOnly", d.details.get("adminOnly", "no")),
    }
    d.fields = after
    d.name = c.name
    s.flush()
    audit(
        s,
        u,
        d,
        "Register configuration published",
        before=before,
        after=dict(name=d.name, fields=after),
    )
    return d.id


def prepare(fields, data, old=None, s=None):
    check(set(data) <= {c.id for c in fields}, "Unknown field")
    out = {}
    keys = []
    for f in fields:
        v = data.get(f.id, f.default)
        check(len(v) <= 32767, "Value too long")
        if f.required or f.key:
            check(v.strip(), f.label + " is required")
        if old is not None and (f.readonly or f.key):
            check(v == old.get(f.id, f.default), f.label + " is protected")
        if v and f.reference:
            check(
                v.isascii()
                and v.isdigit()
                and len(v) < 10
                and s.query(Entry.id).filter_by(id=int(v), dataset=f.reference).first(),
                f.label + " must reference a registered row ID",
            )
        if v and f.options:
            check(v in f.options, "Invalid selection for " + f.label)
        if v:
            try:
                if f.type == "Date":
                    date.fromisoformat(v)
                if f.type == "Number" and not Decimal(v).is_finite():
                    raise ValueError()
            except Exception:
                check(False, "Invalid " + f.label)
        out[f.id] = v
        if f.key:
            keys.append(v)
    return out, json.dumps(keys, ensure_ascii=False) if keys else None


class Change(BaseModel):
    id: int | None = None
    revision: int = 0
    version: int
    data: dict[str, str]


@router.post("/datasets/{id}/row")
def entry(s: DB, request: Request, id: int, c: Change):
    u = current(s, request, "edit")
    d = require(s, u, id)
    check(
        d.kind in ("reference", "iso", "material"),
        "Report snapshots cannot be modified",
    )
    check(
        d.details.get("role") not in ("ndt", "spec", "wps", "welder")
        and d.details.get("adminOnly") != "yes"
        or u.role == "Administrator",
        "NDT Master requires an administrator",
        403,
    )
    check(d.version == c.version, "Refresh changed fields", 409)
    r = s.get(Entry, c.id) if c.id else None
    check(
        not c.id or r and r.dataset == id and r.revision == c.revision,
        "Refresh stale record",
        409,
    )
    previous = before_change(s, d)
    before = r.data if r else None
    data, key = prepare([Column(**x) for x in d.fields], c.data, before, s)
    if not r and d.details.get("role") in ("overall", "package"):
        check(
            not any(
                all(e.data.get(k, "") == v for k, v in data.items())
                for e in s.query(Entry).filter_by(dataset=d.id)
            ),
            "Identical material already exists",
        )
    if not r:
        r = Entry(
            dataset=id,
            identity=key or uuid.uuid4().hex,
            origin={"manual": True, "created": now()},
        )
        s.add(r)
    r.data = data
    s.flush()
    audit(
        s,
        u,
        d,
        "Reference updated" if before else "Reference created",
        entry=r.id,
        before=before,
        after=data,
        revision=r.revision,
    )
    after_change(s, u, previous)
    return r.id


@router.get("/datasets/{id}/history/{entry_id}")
def history(s: DB, request: Request, id: int, entry_id: int):
    u = current(s, request)
    require(s, u, id)
    return [
        dict(time=e.time, actor=e.actor, action=e.action, changes=e.changes)
        for e in s.query(Event)
        .filter(
            Event.changes["dataset"].as_integer() == id,
            Event.changes["entry"].as_integer() == entry_id,
        )
        .order_by(Event.id.desc())
    ]


@router.post("/references/import")
def ingest(
    s: DB,
    request: Request,
    file: UploadFile,
    kind: Literal["reference", "material", "iso", "history", "drawing", "weekly"],
    header: int = 1,
    sheet: str = "",
    dataset: int = 0,
    scope: int = 0,
    report_date: str = "",
    description: str = "",
    name: str = "",
    confirm: bool = False,
    mapping: str = Form("{}"),
    mode: Literal["add", "update", "both"] = "add",
    keys: str = "",
    token: str = "",
):
    u = current(s, request, "admin")
    if scope:
        check(s.get(Package, scope), "Unknown package")
    if report_date:
        try:
            date.fromisoformat(report_date)
        except ValueError:
            check(False, "Use an ISO date")
    raw = file.file.read(20000001)
    digest = hashlib.sha256(raw).hexdigest()
    if file.filename.lower().endswith((".csv", ".tsv")):
        import csv
        import io

        check(
            0 < len(raw) <= 20000000 and 1 <= header <= 500,
            "Check file size and header",
        )
        try:
            rows = list(
                csv.reader(
                    io.StringIO(raw.decode("utf-8-sig")),
                    delimiter="\t" if file.filename.lower().endswith(".tsv") else ",",
                    strict=True,
                )
            )
        except (ValueError, csv.Error):
            check(False, "Supply a UTF-8 CSV or tab-separated file")
        check(header < len(rows) <= 100000, "Check header and row count")
        names = rows[header - 1]
        check(
            0 < len(names) <= 500 and all(names) and len(set(names)) == len(names),
            "Use unique nonempty headings",
        )
        check(
            all(len(row) == len(names) for row in rows[header:] if any(row)),
            "Check delimited row widths",
        )
        data = dict(
            names=names,
            sheet="Delimited",
            rows=[
                (i, dict(zip(names, row)))
                for i, row in enumerate(rows[header:], header + 1)
                if any(row)
            ],
        )
    else:
        data = read(raw, sheet, header)
    check(data["rows"], "No data rows")
    d = require(s, u, dataset) if dataset else None
    check(
        not d or d.kind == kind and kind in ["iso", "material", "reference"],
        "Import reports as new snapshots",
    )
    fields = (
        [Column(**c) for c in d.fields]
        if d
        else [Column(id=f"f{i}", label=h) for i, h in enumerate(data["names"], 1)]
    )
    try:
        mapper = json.loads(mapping)
    except ValueError:
        check(False, "Invalid mapping")
    check(
        isinstance(mapper, dict) and all(isinstance(x, str) for x in mapper.values()),
        "Invalid mapping",
    )

    def source(f):
        matches = [name for name in [f.label, *f.aliases] if name in data["names"]]
        check(
            len(matches) <= 1 or f.id in mapper,
            "Multiple aliases present for " + f.label,
        )
        return mapper.get(f.id, matches[0] if matches else "")

    check(
        all(source(f) in data["names"] or not source(f) for f in fields),
        "Check source headings",
    )
    mapped = [f for f in fields if source(f)]
    identifiers = keys.split(",") if keys else [f.id for f in fields if f.key]
    check(mode == "add" or d and identifiers, "Select an identifier for updates")
    check(set(identifiers) <= {f.id for f in fields}, "Unknown identifier")

    def signature(values):
        return (
            tuple(values.get(k, "") for k in identifiers)
            if identifiers
            else tuple(values.get(f.id, "") for f in fields)
        )

    existing = {}
    identities = set()
    if d:
        for old in s.query(Entry).filter_by(dataset=d.id).with_for_update():
            existing.setdefault(signature(old.data), []).append(old)
            identities.add(old.identity)
    accepted = []
    updates = []
    duplicates = []
    errors = []
    seen = set()
    from fastapi import HTTPException

    for line, row in data["rows"]:
        if set(data.get("unavailable", {}).get(line, [])) & {source(f) for f in mapped}:
            errors.append(line)
            continue
        values = {f.id: row[source(f)] for f in mapped}
        sig = signature(values)
        hits = existing.get(sig, [])
        if not any(values.values()) or identifiers and not all(sig):
            errors.append(line)
            continue
        if sig in seen or len(hits) > 1 or hits and mode == "add":
            duplicates.append(line)
            continue
        seen.add(sig)
        if not hits and mode == "update":
            errors.append(line)
            continue
        old = hits[0] if hits else None
        try:
            values, key = prepare(
                fields,
                {**(old.data if old else {}), **values},
                old.data if old else None,
                s,
            )
        except HTTPException:
            errors.append(line)
            continue
        if old:
            updates.append((line, old, values))
            continue
        key = key or json.dumps([digest, data["sheet"], line])
        if key in identities:
            duplicates.append(line)
            continue
        identities.add(key)
        accepted.append((line, values, key))
    fingerprint = hashlib.sha256(
        json.dumps(
            [
                digest,
                mapper,
                mode,
                keys,
                d.version if d else 0,
                accepted,
                [(i, x.id, x.revision, v) for i, x, v in updates],
            ],
            sort_keys=True,
        ).encode()
    ).hexdigest()
    if confirm and mode != "add":
        check(token == fingerprint, "Preview changed. Review again.", 409)
    result = dict(
        names=data["names"],
        preview=[{f.label: v[f.id] for f in fields} for _, v, _ in accepted[:5]],
        total=len(data["rows"]),
        unavailable=data.get("unavailable", {}),
        valid=len(accepted) + len(updates),
        token=fingerprint,
        updates=len(updates),
        changes=[
            dict(line=i, id=x.id, before=x.data, after=v) for i, x, v in updates[:50]
        ],
        duplicates=duplicates,
        errors=errors,
    )
    if not confirm:
        return result
    check(
        (accepted or updates) and not duplicates and not errors,
        "Resolve duplicates and unmapped or invalid rows first",
    )
    origin = dict(
        file=file.filename,
        sheet=data["sheet"],
        header=header,
        sha256=digest,
        imported=now(),
        reportDate=report_date,
        scope=description,
    )
    if not d:
        check(name.strip() and len(name) <= 100, "Enter a unique snapshot name")
        if kind in ["history", "drawing"]:
            check(
                report_date and description.strip(), "Record the report date and scope"
            )
        d = Dataset(
            name=name,
            kind=kind,
            scope=scope or None,
            details=origin,
            fields=[f.model_dump() for f in fields],
        )
        s.add(d)
        s.flush()
    previous = before_change(s, d)
    for line, x, v in updates:
        old = x.data
        x.data = v
        audit(
            s,
            u,
            d,
            "Bulk reference update",
            entry=x.id,
            before=old,
            after=v,
            line=line,
            source=origin,
        )
    s.flush()
    if accepted:
        s.bulk_insert_mappings(
            Entry,
            [
                dict(
                    dataset=d.id,
                    identity=key,
                    data=values,
                    origin={**origin, "line": line},
                    revision=1,
                )
                for line, values, key in accepted
            ],
        )
    after_change(s, u, previous)
    audit(
        s, u, d, "Reference import", source=origin, count=len(accepted), mapping=mapper
    )
    return d.id


class Links(BaseModel):
    versions: dict[str, int] = {}
    revision: int
    material_from: int | None = None
    material_to: int | None = None
    iso: int | None = None
    category: str = Field(default="", max_length=64)


@router.post("/links/{id}")
def link(s: DB, request: Request, id: int, c: Links):
    u = current(s, request, "edit")
    r = s.query(Record).filter_by(id=id, kind="weld").with_for_update().first()
    check(r and access(u, r.package), "Weld unavailable", 403)
    check(r.revision == c.revision, "Refresh stale weld", 409)
    check(
        not r.context or not r.context.details.get("archived"),
        "Start a revision before editing history",
    )
    if r.submitted or r.status == "Exported":
        check(
            u.role == "Administrator",
            "Submitted weld requires administrator review",
            403,
        )
    before = image(r)
    ctx = r.context or WeldContext(details={})
    saved = {}
    for field, kind in [
        ("material_from", "material"),
        ("material_to", "material"),
        ("iso", "iso"),
    ]:
        ref = getattr(c, field)
        if ref:
            item = s.get(Entry, ref)
            check(item, "Reference unavailable")
            d = require(s, u, item.dataset)
            check(
                d.kind == kind and d.scope in (r.package, None),
                "Wrong package or register",
            )
            check(
                c.versions.get(field) == item.revision,
                "Reference changed. Review and select the current revision.",
                409,
            )
            saved[field] = {
                "id": ref,
                "revision": item.revision,
                "dataset": d.id,
                "data": item.data,
            }
        setattr(ctx, field, ref)
    ctx.category = c.category
    ctx.details = {
        **{k: v for k, v in ctx.details.items() if k != "waiver"},
        "links": saved,
    }
    r.context = ctx
    p = s.get(Package, r.package)
    if p.config.get("processing"):
        from register import evaluate

        check(c.category in ["", "Branched", "Unbranched"], "Choose a valid category")
        info = evaluate(p, r, [])
        for side in ["from", "to"]:
            check(
                not saved.get("material_" + side) or info["sides"][side]["selected"],
                "Ineligible "
                + side
                + " selection. Clear it or select another material.",
            )
    r.revision += 1
    r.status = "Requires revision" if r.submitted or r.status == "Exported" else "Draft"
    s.flush()
    log(
        s,
        u,
        "Weld references confirmed",
        s.get(Package, r.package),
        r,
        before=before,
        after=image(r),
    )


@router.post("/backup")
def save_backup(s: DB, request: Request):
    current(s, request, "admin")
    try:
        return str(backup())
    except (OSError, ValueError) as e:
        check(False, str(e))


class Layout(BaseModel):
    kind: Literal["navigation", "report", "dashboard", "draft", "view"]
    name: str = Field(min_length=1, max_length=90)
    shared: bool = False
    body: dict
    id: int = 0
    version: int = 0


@router.post("/designs")
def design(s: DB, request: Request, c: Layout):
    u = current(
        s, request, "admin" if c.shared or c.kind in ["navigation", "draft"] else None
    )
    check(len(json.dumps(c.body)) <= 500000, "Definition too large")
    if c.kind == "navigation":
        check(
            c.shared and isinstance(c.body.get("items"), list),
            "Navigation must be shared",
        )
        seen = set()
        for x in c.body["items"]:
            check(
                isinstance(x, dict)
                and isinstance(x.get("id"), int)
                and 0 <= x["id"] < 20
                and x["id"] not in seen
                and isinstance(x.get("title"), str)
                and x["title"].strip()
                and isinstance(x.get("icon"), int)
                and 0 <= x["icon"] < 20,
                "Invalid module metadata",
            )
            seen.add(x["id"])
    d = s.get(Design, c.id) if c.id else None
    check(
        not c.id
        or d
        and d.kind == c.kind
        and (d.owner == u.id or d.shared and u.role == "Administrator")
        and d.version == c.version,
        "Cannot edit this revision",
        409,
    )
    before = d.body if d else None
    if not d:
        d = Design(kind=c.kind, owner=u.id)
        s.add(d)
    d.name = c.name
    d.shared = c.shared
    d.body = c.body
    s.flush()
    if c.shared:
        log(
            s,
            u,
            "Configuration published",
            design=d.id,
            kind=d.kind,
            before=before,
            after=d.body,
            revision=d.version,
        )
    return d.id


class ConfirmReport(BaseModel):
    revision: int
    method: Literal["RT", "MT", "PT", "PAUT"]
    number: str = Field(min_length=1, max_length=512)
    value: str = Field(min_length=1, max_length=512)
    reuse: bool = False


@router.post("/reports/confirm/{id}")
def confirm_report(s: DB, request: Request, id: int, c: ConfirmReport):
    from register import evaluate

    u = current(s, request, "review")
    r = s.query(Record).filter_by(id=id, kind="weld").with_for_update().first()
    check(r and access(u, r.package), "Unavailable", 403)
    check(r.revision == c.revision, "Refresh this revision", 409)
    p = s.get(Package, r.package)
    check(p.config.get("processing"), "Processing disabled")
    old = evaluate(p, r, [])
    check(
        not old["context"].get("archived"),
        "Start a revision before changing historical reports",
    )
    report = old["ndt"][c.method]
    check(
        c.number in report["numbers"] and c.value.strip(),
        "Choose the original report and enter the verified EIDA number",
    )
    from processing import sources

    hits = sources(s, p)["ndt"].get((c.method, c.number), [])
    check(
        not hits or len(hits) == 1 and hits[0]["value"] == c.value,
        "Resolve conflicting NDT Master values first",
    )
    if c.reuse and not hits:
        check(
            u.role == "Administrator",
            "Only administrators can add shared mappings",
            403,
        )
        d = next(x for x in s.query(Dataset) if x.details.get("role") == "ndt")
        entry(
            s,
            request,
            d.id,
            Change(
                version=d.version,
                data={"n1": c.method, "n2": c.number, "n3": c.value, "n4": p.name},
            ),
        )
    ctx = r.context or WeldContext(details={})
    ctx.details = {
        **ctx.details,
        "reports": {
            **ctx.details.get("reports", {}),
            c.method: dict(
                original=report["original"], number=c.number, confirmed=c.value
            ),
        },
    }
    r.context = ctx
    r.revision += 1
    r.status = (
        "Requires revision"
        if r.submitted or r.status in ["Exported", "Requires revision"]
        else "Draft"
    )
    s.flush()
    log(s, u, "NDT report confirmed", p, r, before=old, after=evaluate(p, r, []))


class Waiver(BaseModel):
    revision: int
    reason: str = Field(min_length=5, max_length=500)


@router.post("/waiver/{id}")
def waiver(s: DB, request: Request, id: int, c: Waiver):
    from register import evaluate

    u = current(s, request, "admin")
    r = s.query(Record).filter_by(id=id, kind="weld").with_for_update().first()
    check(r and access(u, r.package), "Unavailable", 403)
    check(
        r.revision == c.revision and len(c.reason.strip()) >= 5,
        "Refresh revision and provide a reason",
        409,
    )
    p = s.get(Package, r.package)
    old = evaluate(p, r, [])
    check(
        old.get("materialStatus") and old["materialStatus"] != "Match",
        "No material issue",
    )
    ctx = r.context or WeldContext(details={})
    ctx.details = {
        **ctx.details,
        "waiver": {
            "reason": c.reason,
            "version": p.version,
            "actor": u.id,
            "revision": r.revision + 1,
        },
    }
    r.context = ctx
    r.revision += 1
    r.status = "Requires revision" if r.submitted or r.status == "Exported" else "Draft"
    s.flush()
    log(
        s,
        u,
        "Material exception authorized",
        p,
        r,
        before=old,
        after=evaluate(p, r, []),
    )
