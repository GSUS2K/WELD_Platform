from collections import Counter

from auth import check
from db import Event, Record
from fastapi import HTTPException
from rules import external, identity, process, statuses


def log(s, u, action, p=None, r=None, **changes):
    s.add(
        Event(
            actor=u.id,
            action=action,
            package=p.id if p else None,
            record=r.id if r else None,
            changes=dict(version=p.version if p else None, **changes),
        )
    )


def image(r):
    return dict(
        id=r.id,
        package=r.package,
        kind=r.kind,
        revision=r.revision,
        status=r.status,
        submitted=r.submitted,
        source=r.data,
        choice=r.choice,
    )


def evaluate(p, r, materials):
    result = process(p.config, r.kind, r.data, materials)
    ids = result["candidates"]
    if ids is not None:
        if r.choice and r.choice not in ids:
            result["issues"].append(["Error", "Previous selection invalid"])
        elif r.choice and len(ids) > 1:
            result["issues"].remove(["Error", "Multiple matching materials"])
        result["selected"] = r.choice or (ids[0] if len(ids) == 1 else None)
    return {**image(r), **result}


def blocked(item):
    return any(x[0] == "Error" for x in item["issues"])


def compare(s, p, kind, rows, mapping, statusField, transforms, mode):
    cfg = p.config
    cols = cfg[kind]
    check(any(c["key"] for c in cols), "Configure identity fields first")
    check(
        all(mapping.get(c["name"]) for c in cols if c["key"]),
        "Map every identity field",
    )
    records = {
        x.identity: x for x in s.query(Record).filter_by(package=p.id, kind=kind)
    }
    materials = s.query(Record).filter_by(package=p.id, kind="material").all()
    output = []
    for line, raw in rows:
        values = {}
        for c in cols:
            f = c["name"]
            if mapping.get(f):
                v = raw[mapping[f]]
                values[f] = {"trim": v.strip(), "upper": v.upper()}.get(
                    transforms.get(f), v
                )
        status = raw.get(statusField, "") if statusField else ""
        error = ""
        try:
            key = identity(cols, values)
        except HTTPException:
            key = ""
            error = "Missing identity"
        old = records.get(key)
        before = old.data if old else {}
        after = {
            **(before if old else {c["name"]: c["default"] for c in cols}),
            **values,
        }
        if status and status not in statuses:
            error = "Unknown historical status"
        if old and mode == "add":
            error = "Already exists"
        if not old and mode == "update":
            error = "No existing record"
        changed = before != after
        protected = old and (old.submitted or old.status == "Exported")
        if old and changed and protected:
            status = "Requires revision"
        elif not status:
            status = old.status if old and not changed else "Draft"
        if old and not changed and old.status == status:
            error = "Unchanged"
        result = process(cfg, kind, after, materials)
        output.append(
            dict(
                line=line,
                key=key,
                before=before,
                after=after,
                base=old.revision if old else None,
                previous=old.status if old else None,
                status=status,
                error=error,
                issues=result["issues"],
                newlyComplete=bool(
                    result["complete"]
                    and old
                    and not process(cfg, kind, before, materials)["complete"]
                ),
                action="New"
                if not old
                else "Review resubmission"
                if protected and changed
                else "Changed",
            )
        )
    counts = Counter(x["key"] for x in output)
    for x in output:
        if x["key"] and counts[x["key"]] > 1:
            x["error"] = "Duplicate in workbook"
    return output


def apply_row(s, u, p, b, x, materials, r):
    kind = b.settings["kind"]

    check(
        (r.revision if r else None) == x["base"], "Record changed. Preview again.", 409
    )
    before = image(r) if r else None
    if not r:
        r = Record(package=p.id, kind=kind, identity=x["key"])
        s.add(r)
    r.data = x["after"]
    r.status = x["status"]
    r.submitted = bool(r.submitted or r.status in external)
    s.flush()
    log(
        s,
        u,
        "Import approved",
        p,
        r,
        before=before,
        after=evaluate(p, r, materials),
        batch=b.id,
        line=x["line"],
    )
