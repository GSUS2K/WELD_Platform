from typing import Literal

from pydantic import BaseModel, Field

from auth import check, roles
from db import Export, Record
from register import blocked, evaluate, image, log
from rules import external, statuses
from workbooks import write


class Operation(BaseModel):
    action: Literal[
        "reprocess", "status", "edit", "comment", "master", "eida", "material", "select"
    ]
    revisions: dict[int, int] = Field(min_length=1)
    version: int
    value: str = Field(default="", max_length=2000)
    field: str = ""
    reason: str = Field(default="", max_length=500)
    changes: dict[int, dict[str, str]] = {}
    filename: str = Field(default="Overall Master", pattern=r"^[\w .-]{1,100}$")


def operate(s, u, p, o):
    check(o.version == p.version, "Configuration changed", 409)
    a = o.action
    exporting = a in ("master", "material", "eida")
    perm = "export" if exporting else "approve" if a == "status" else "edit"
    check(perm in roles[u.role], "Permission required", 403)
    records = (
        s.query(Record)
        .filter(Record.package == p.id, Record.id.in_(o.revisions.keys()))
        .order_by(Record.id)
        .with_for_update()
        .all()
    )
    check(
        len(records) == len(o.revisions)
        and all(r.revision == o.revisions[r.id] for r in records),
        "Refresh stale selection",
        409,
    )
    kind = records[0].kind
    check(all(r.kind == kind for r in records), "Select one register")
    mats = s.query(Record).filter_by(package=p.id, kind="material").all()
    cols = p.config[kind]
    snapshots = []
    for r in records:
        before = image(r)
        result = evaluate(p, r, mats)
        if a == "reprocess":
            check(kind == "weld" and o.reason.strip(), "Select welds and give a reason")
            archived = bool(result["context"].get("archived"))
            if archived or r.submitted or r.status in ("Exported", "Accepted"):
                check("review" in roles[u.role], "Reviewer access required", 403)
                if archived:
                    r.context.details = {**r.context.details, "archived": False}
                r.status = "Requires revision"
            elif r.status in ("Approved", "Validated"):
                r.status = "Under review"
            r.revision += 1
            s.flush()
            log(
                s,
                u,
                "Weld reprocessed",
                p,
                r,
                before=result,
                after=evaluate(p, r, mats),
                reason=o.reason,
            )
            continue
        check(
            not result["context"].get("archived") or a in ("master", "comment"),
            "Start a revision with Reprocess before changing historical records",
        )
        if exporting:
            check((a == "material") == (kind == "material"), "Wrong export type")
            check(not blocked(result), f"Blocking errors in record {r.id}")
            if a == "eida":
                check(
                    not result.get("context", {}).get("sample"),
                    "Samples cannot be submitted. Import reviewed operational data first.",
                )
                check(r.status == "Approved", "Approve records before EIDA export")
            result["normalizeSheet"] = (p.config.get("policy") or {}).get(
                "normalizeSheet", False
            )
            result["applicable"] = (p.config.get("policy") or {}).get(
                "applicable", list(result.get("upload", {}))
            )
            snapshots.append(result)
            continue
        if a == "comment":
            check(o.value.strip(), "Enter a comment")
            log(s, u, "Comment", p, r, field=o.field, text=o.value, revision=r.revision)
            continue
        if a == "status":
            if p.config.get("processing"):
                check(
                    o.value not in ["Exported", "Uploaded to EIDA"],
                    "Use Export Manager to generate files and confirm uploads with supporting references",
                )
                check(
                    not (
                        r.status in ["Uploaded to EIDA", "Accepted"]
                        and o.value == "Approved"
                    ),
                    "Use explicit re-export for unchanged submitted records",
                )
            check(o.value in statuses and kind == "weld", "Unknown status")
            if o.value in ["Approved", "Validated"]:
                check(not blocked(result), "Resolve blocking errors first")
            r.status = o.value
            r.submitted = r.submitted or o.value in external
        else:
            if a == "edit":
                if p.config.get("policy") and kind == "weld":
                    check(o.reason.strip(), "Provide a reason for the correction")
                allowed = {
                    c["name"] for c in cols if c["editable"] and not c["key"]
                } - {
                    x["target"]
                    for x in p.config["rules"]
                    if kind == "weld" and x["active"]
                }
                if p.config.get("processing") and kind == "weld":
                    allowed -= {"Material Desc (From)", "Material Desc (To)"}
                changes = o.changes.get(r.id, {})
                check(
                    changes
                    and changes.keys() <= allowed
                    and all(len(v) <= 32767 for v in changes.values()),
                    "Protected or invalid field",
                )
                r.data = {**r.data, **changes}
            else:
                check(
                    o.value.isdigit() and int(o.value) in (result["candidates"] or []),
                    "Invalid material selection",
                )
                r.choice = int(o.value)
            if r.context and "waiver" in r.context.details:
                r.context.details = {
                    k: v for k, v in r.context.details.items() if k != "waiver"
                }
            if r.submitted or r.status == "Exported":
                check(
                    "review" in roles[u.role],
                    "Submitted records require reviewer access",
                    403,
                )
                r.status = "Requires revision"
            else:
                r.status = "Draft"
        s.flush()
        log(
            s,
            u,
            {
                "status": "Status confirmed",
                "edit": "Manual edit",
                "select": "Material selected",
            }[a],
            p,
            r,
            before=before,
            after=evaluate(p, r, mats),
            reason=o.reason or "Manual " + a + " confirmed",
        )
    if exporting:
        mapping = (
            p.config["eida"]
            if a == "eida"
            else [[c["name"], c["name"]] for c in cols if c["export"]]
        )
        check(mapping, "Configure export columns first")
        heads = [h for h, _ in mapping]
        rows = [
            [
                x["upload"].get(h, "") if a == "eida" else x["data"].get(f, "")
                for h, f in mapping
            ]
            for x in snapshots
        ]
        if a == "master":
            heads += ["Workflow status", "Revision"]
            for row, x in zip(rows, snapshots):
                row.extend([x["status"], x["revision"]])
        e = Export(
            name=o.filename + ".xlsx",
            content=write(
                heads,
                rows,
                [
                    "Text"
                    if a == "eida" and p.config.get("processing")
                    else next(c.get("type", "Text") for c in cols if c["name"] == f)
                    for _, f in mapping
                ],
                eida=a == "eida",
            ),
            snapshot=dict(
                package=p.id, version=p.version, fields=mapping, records=snapshots
            ),
        )
        s.add(e)
        s.flush()
        log(
            s,
            u,
            "Workbook exported",
            p,
            export=e.id,
            name=e.name,
            count=len(records),
            kind=a,
            ids=[r.id for r in records],
        )
        if a == "eida":
            for r in records:
                before = image(r)
                r.status = "Exported"
                s.flush()
                log(s, u, "Exported", p, r, before=before, after=image(r), export=e.id)
        return e.id
