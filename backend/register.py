from collections import Counter

from fastapi import HTTPException

from auth import check
from db import Event, Record
from processing import enrich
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
        context=dict(category=r.context.category, **r.context.details)
        if r.context
        else {},
    )


def preserved(data, cfg):
    from policy import HEADINGS

    return dict(
        data=dict(data),
        upload={h: data.get(h, "") for h in HEADINGS},
        issues=[],
        trace=[
            ["Historical values preserved", "Start a revision to apply current rules"]
        ],
        complete=bool(data.get((cfg.get("policy") or {}).get("date", "Date"))) or None,
        candidates=None,
    )


def evaluate(p, r, materials):
    if r.context and r.context.details.get("archived"):
        return {**image(r), **preserved(r.data, p.config)}
    result = process(p.config, r.kind, r.data, materials)
    if r.kind == "weld":
        enrich(p, result, image(r)["context"])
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


from uuid import uuid4

from auth import access
from db import Entry, Package
from policy import business_key, transform


def match_index(s, p, u):
    from collections import defaultdict

    index = defaultdict(list)
    ids = [
        a.id for a in s.query(Package).filter_by(project=p.project) if access(u, a.id)
    ]
    for r in s.query(Record).filter(Record.package.in_(ids), Record.kind == "weld"):
        data = r.data
        policy = p.config["policy"]
        if (
            r.package == p.id
            and p.config.get("processing")
            and not data.get(policy["corrected"])
        ):
            from processing import sources
            from verification import resolve

            corrected, _ = resolve(
                sources(s, p)["checks"], data.get(policy["original"], "")
            )
            data = {**data, policy["corrected"]: corrected}
        key = business_key(policy, data)
        if key:
            index[key].append(r)
    return index


def compare(
    s,
    p,
    kind,
    rows,
    mapping,
    statusField,
    transforms,
    mode,
    args=None,
    u=None,
    choices=None,
    archive=False,
    initial="Draft",
):
    cfg = p.config
    cols = cfg[kind]
    policy = kind == "weld" and cfg.get("policy")
    if not policy:
        check(any(c["key"] for c in cols), "Configure identity fields first")
        check(
            all(mapping.get(c["name"]) for c in cols if c["key"]),
            "Map every identity field",
        )
    check(
        any(mapping.values())
        or any(v in ("fixed", "manual", "expression") for v in transforms.values()),
        "Map at least one destination",
    )
    check(
        set(mapping) | set(transforms) <= {c["name"] for c in cols},
        "Unknown destination",
    )
    check(
        set(transforms.values())
        <= {
            "",
            "trim",
            "upper",
            "date",
            "number",
            "fixed",
            "manual",
            "expression",
            "size",
            "lookup",
            "blank",
        },
        "Unknown transformation",
    )
    records = {
        x.identity: x for x in s.query(Record).filter_by(package=p.id, kind=kind)
    }
    index = match_index(s, p, u) if policy else {}
    materials = s.query(Record).filter_by(package=p.id, kind="material").all()
    cache = {}

    def lookup(arg, v):
        from catalog import require

        if arg not in cache:
            dataset, k, f = arg.split("|")
            d = require(s, u, int(dataset))
            check(
                d.scope in (None, p.id) and {k, f} <= {c["id"] for c in d.fields},
                "Check lookup register and fields",
            )
            cache[arg] = {}
            for r in s.query(Entry).filter_by(dataset=d.id):
                cache[arg].setdefault(r.data.get(k), []).append(r.data.get(f, ""))
        hits = cache[arg].get(v, [])
        if not v or len(hits) != 1:
            raise ValueError()
        return hits[0]

    output = []
    for line, raw in rows:
        error = ""
        try:
            values = transform(raw, mapping, transforms, args or {}, cols, lookup)
        except (
            ArithmeticError,
            ValueError,
            KeyError,
            TypeError,
            IndexError,
            SyntaxError,
            AttributeError,
            RecursionError,
        ):
            values = {}
            error = "Check transformation or missing / ambiguous lookup"
        status = raw.get(statusField, "") if statusField else initial if archive else ""
        matches = []
        if policy:
            if (
                not archive
                and cfg.get("processing")
                and values.get(policy["original"])
                and not values.get(policy["corrected"])
            ):
                from processing import sources
                from verification import resolve

                identifier, _ = resolve(
                    sources(s, p)["checks"], values[policy["original"]]
                )
                if identifier:
                    values[policy["corrected"]] = identifier
            group = business_key(policy, values)
            matches = index.get(group, [])
            target = (choices or {}).get(line)
            old = next(
                (
                    r
                    for r in matches
                    if r.id == target
                    and r.package == p.id
                    and not r.identity.startswith("sample:")
                ),
                None,
            )
            check(not target or old, "Target no longer available", 409)
            key = old.identity if old else uuid4().hex
            if (matches or not group) and target is None:
                error = error or (
                    "Compare possible matches"
                    if matches
                    else "Incomplete provisional key"
                )
            if old:
                status = ""

        else:
            try:
                key = identity(cols, values)
            except HTTPException:
                key = ""
                error = error or "Missing identity"
            old = records.get(key)
            group = key
        before = old.data if old else {}
        after = {
            **(
                before
                if old
                else {}
                if archive
                else {c["name"]: c["default"] for c in cols}
            ),
            **values,
        }
        if status and status not in statuses:
            error = "Unknown historical status"
        if old and mode == "add":
            error = "Already exists"
        if not old and mode == "update" and not error:
            error = "No existing record"
        changed = before != after
        protected = old and (old.submitted or old.status == "Exported")
        if old and changed and protected:
            status = "Requires revision"
        elif not status:
            status = old.status if old and not changed else "Draft"
        if old and not changed and old.status == status:
            error = "Unchanged"
        if archive and not status:
            status = "Draft"
        result = (
            preserved(after, cfg) if archive else process(cfg, kind, after, materials)
        )
        if kind == "weld" and not archive:
            enrich(
                p,
                result,
                {k: v for k, v in image(old)["context"].items() if k != "waiver"}
                if old
                else None,
            )
        output.append(
            dict(
                line=line,
                raw=raw,
                group=group,
                drawing=result.get("drawing"),
                materialStatus=result.get("materialStatus"),
                revisionConflict=bool(
                    old and before.get("Rev. No.") != after.get("Rev. No.")
                ),
                processed=result["data"],
                upload=result["upload"],
                candidates=sorted(r.id for r in matches if r.package == p.id),
                outside=any(r.package != p.id for r in matches),
                checkVersions={
                    str(r.id): r.revision for r in matches if r.package == p.id
                },
                matches=[
                    dict(
                        id=r.id,
                        status=r.status,
                        revision=r.revision,
                        data=r.data,
                        locked=archive or r.identity.startswith("sample:"),
                    )
                    for r in matches
                    if r.package == p.id
                ],
                choice=(choices or {}).get(line),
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
    counts = Counter(x["group"] for x in output)
    for x in output:
        if x["group"] and counts[x["group"]] > 1:
            if not policy:
                x["error"] = "Duplicate in workbook"
            elif x["error"] in ("", "Compare possible matches"):
                x["error"] = "Duplicate provisional key"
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
    if kind == "weld":
        from db import WeldContext

        ctx = r.context or WeldContext(details={})
        ctx.details = {
            **{k: v for k, v in ctx.details.items() if k != "waiver"},
            "file": b.name,
            "sheet": b.settings["sheet"],
            "line": x["line"],
            "batch": b.id,
            "archived": b.settings.get("archive", False),
        }
        r.context = ctx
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
        reason=b.settings.get("reason", "") or "Reviewed workbook import",
        original=x["raw"] if b.settings.get("archive") else None,
        submittedSnapshot=dict(r.data)
        if b.settings.get("archive") and r.submitted
        else None,
    )
