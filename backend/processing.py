"""Package processing definitions and request-local reference indexes."""

import re
from collections import defaultdict
from typing import Literal

from pydantic import BaseModel, Field, model_validator
from sqlalchemy.orm import object_session

from db import Dataset, Entry
from verification import Checks, ensure_checks, format_output, index, verify

MATERIAL = [
    "Heat No",
    "Pipe Spec.",
    "Size",
    "Type",
    "Material Description",
    "Comments",
    "Cert No",
    "Cert.",
    "Inspection Certificate No.",
    "Packing Certificate No.",
    "Material Receipt Verification",
    "Material Type",
    "Shared",
    "Entity",
    "Representation",
    "Physical reference",
]
NDT = [
    "NDT type",
    "Original report",
    "EIDA report",
    "Package",
    "Report date",
    "Notes",
    "Aliases",
]
METHODS = {"RT": "X-Ray", "MT": "MPi", "PT": "DPi", "PAUT": "UT"}
MESSAGES = {
    "heat": "Heat No. Missing",
    "unknown": "Heat No. Not Found",
    "spec": "Spec Mismatch",
    "fitting": "Fitting Mismatch",
    "size": "Size Mismatch",
    "choose": "Choose Description",
    "invalid": "Invalid Description",
    "issuer": "Issuer Mismatch",
    "header": "Confirm header size",
    "location": "Confirm location",
    "joint": "Review joint type and directional fittings",
    "ok": "OK",
}
Level = Literal["Error", "Warning", "Info"]


class ReportRule(BaseModel):
    source: str = ""
    prefix: str = ""
    year: str = "26"
    field: str
    additional: list[str] = []


class Settings(BaseModel):
    checks: Checks = Checks()
    historicalBranchSize: str = ""
    source: Literal["Overall", "Package"] = "Overall"
    fallback: bool = False
    priorities: list[str] = Field(default_factory=list)
    restrictions: dict[str, list[str]] = {}
    requireLocation: bool = False
    aliases: dict[str, str] = {}
    olets: list[str] = ["OLET", "SOCKOLET", "WELDOLET"]
    unweldedSeverity: dict[str, Level] = {k: "Info" for k in MESSAGES if k != "ok"}
    types: dict[str, list[str]] = {
        "BRANCH": ["Branched", "FW"],
        "BUTT": ["Unbranched", "BW"],
        "SOCKET": ["Unbranched", "FW"],
        "SW": ["Unbranched", "FW"],
        "FILLET": ["Directional", "FW"],
    }
    combinations: dict[str, str] = {
        "PIPE|PIPE": "Branched",
        "PIPE|OLET": "Branched",
        "OLET|PIPE": "Unbranched",
    }
    fields: dict[str, str] = {
        "joint": "Incoming joint",
        "from": "From fitting",
        "to": "To fitting",
        "location": "Location",
        "size": "Pipe Size",
        "spec": "Spec.",
        "number": "Weld No.",
        "fromHeat": "Heat No (From)",
        "toHeat": "Heat No (To)",
    }
    material: dict[str, str] = {
        "heat": "f1",
        "spec": "f2",
        "size": "f3",
        "fitting": "f4",
        "description": "f5",
        "issuer": "f14",
    }
    messages: dict[str, str] = MESSAGES
    severity: dict[str, Level] = {k: "Error" for k in MESSAGES if k != "ok"}
    normal: list[str] = ["@#"]
    additional: list[str] = ["@#?"]
    reports: dict[str, ReportRule]
    inspection: dict[str, str] = {
        "QCR": "Y",
        "QCR A/R": "A",
        "QCR Date": "$date",
        "QAR N/A": "Y",
        "QAR A/R": "A",
        "QAR Date": "$date",
    }

    @model_validator(mode="after")
    def valid(self):
        for name in ["fields", "material", "messages", "severity", "inspection"]:
            if set(getattr(self, name)) != set(type(self).model_fields[name].default):
                raise ValueError("Missing or unknown " + name)
        if not set(self.unweldedSeverity) <= set(self.severity) or not set(
            self.checks.unweldedLevels
        ) <= set(self.checks.levels):
            raise ValueError("Unknown unwelded check")
        if set(self.checks.levels) != {
            "spec",
            "wps",
            "welder",
            "iso",
            "shop",
        } or not set(self.checks.formats) <= {
            "Sheet No.",
            "Weld No.",
            "Isometric No.",
            "Pipe Size",
            "Date",
            "QCR Date",
            "QAR Date",
            "Weld Unique Id",
        }:
            raise ValueError("Check master levels and output formats")
        if any(
            op == "Numeric" and k != "Pipe Size"
            for k, op in self.checks.formats.items()
        ):
            raise ValueError("Identifiers must remain text")
        if set(self.reports) != set(METHODS):
            raise ValueError("Check NDT methods")
        if not all(
            len(pair) == 2
            and pair[0] in ["Branched", "Unbranched", "Directional"]
            and pair[1]
            for pair in self.types.values()
        ):
            raise ValueError("Invalid classification")
        if not all(x in ["Branched", "Unbranched"] for x in self.combinations.values()):
            raise ValueError("Invalid combination")
        if not all(
            0 < len(x) <= 60 and x.count("#") == 1 and x.count("@") <= 1
            for x in self.normal + self.additional
        ):
            raise ValueError("Use one # for digits and at most one @ for letters")
        if any(not x.strip() for x in self.priorities) or len(
            set(self.priorities)
        ) != len(self.priorities):
            raise ValueError("Check issuer order")
        return self


def site_defaults(name):
    import json
    import sys
    from pathlib import Path
    from storage import data_root

    root = Path(sys._MEIPASS) if getattr(sys, "frozen", False) else data_root()
    path = root / "weld-package-defaults.json"
    if path.is_file():
        return json.loads(path.read_text(encoding="utf-8-sig")).get(name, {})
    return {}


def defaults(name):
    options = site_defaults(name)
    options.setdefault("reports", {k: ReportRule(field=v) for k, v in METHODS.items()})
    return Settings.model_validate(options).model_dump()


def configure(cfg, name):
    from copy import deepcopy

    from rules import ColumnSpec

    c = deepcopy(cfg)
    p = c["policy"]
    settings = defaults(name)
    known = {x["name"] for x in c["weld"]}
    for key, old in [
        ("from", "Fitting (From) [d]"),
        ("to", "Fitting (To) [d]"),
        ("location", "Loc [d]"),
    ]:
        if old in known:
            settings["fields"][key] = old
    for f in settings["fields"].values():
        if f not in known:
            c["weld"].append(ColumnSpec(name=f, export=False).model_dump())
            known.add(f)
    if name == "F02B03":
        if "RT repair report" not in known:
            c["weld"].append(
                ColumnSpec(
                    name="RT repair report", visible=False, export=False
                ).model_dump()
            )
        settings["reports"]["RT"]["additional"] = ["RT repair report"]
    for col in c["weld"]:
        if col["name"] in settings["fields"].values():
            col["visible"] = True
    settings["historicalBranchSize"] = next(
        (f for f in ["Initial Pipe Size [d]", "Branch Pipe Size [d]"] if f in known), ""
    )
    c["processing"] = settings
    p["constants"].update(
        {
            "Print": "Y",
            "Validated": "N",
            "Discipline": "Piping",
            "Weld Type": "Schedule",
            "Comments": name if name == "F02B03" else "",
        }
    )
    p["comments"] = "Mapped" if name == "F02B03" else "Blank"
    return c


def provision(s, p):
    from catalog import Column

    def ensure(role, scope, title, fields):
        d = next(
            (
                d
                for d in s.query(Dataset).filter_by(scope=scope)
                if d.details.get("role") == role
            ),
            None,
        )
        if not d:
            d = Dataset(
                name=title,
                kind="material"
                if role in ("overall", "package")
                else "iso"
                if role == "iso"
                else "reference",
                scope=scope,
                fields=fields,
                details={"role": role},
            )
            s.add(d)
            s.flush()
        return d

    fields = [
        Column(id="f" + str(i), label=label).model_dump()
        for i, label in enumerate(MATERIAL, 1)
    ]
    ensure_checks(s, p, ensure)
    overall = ensure("overall", None, "Overall Material Master", fields)
    ensure(
        "package", p.id, f"{p.name} · Package Material Master ({p.id})", overall.fields
    )
    ensure(
        "ndt",
        None,
        "NDT Master",
        [
            Column(
                id="n" + str(i),
                label=label,
                key=i in (1, 2, 4),
                required=i == 3,
                type="Date" if i == 5 else "Text",
                options=["RT", "MT", "PT", "UT", "PAUT"] if i == 1 else [],
            ).model_dump()
            for i, label in enumerate(NDT, 1)
        ],
    )


def norm(x):
    return str(x or "").strip().upper()


def numeric(x):
    from rules import size_number

    try:
        return size_number(x)
    except (ArithmeticError, ValueError):
        return None


def sources(s, p, cfg=None):
    cfg = cfg or p.config
    cache = s.info.setdefault("reference_cache", {})
    if p.id in cache:
        return cache[p.id]
    out = {
        "overall": defaultdict(list),
        "package": defaultdict(list),
        "ndt": defaultdict(list),
    }
    for d in s.query(Dataset).filter((Dataset.scope == None) | (Dataset.scope == p.id)):
        role = d.details.get("role")
        if role not in out:
            continue
        for e in s.query(Entry).filter_by(dataset=d.id):
            if role == "ndt":
                if e.data.get("n4") != p.name:
                    continue
                method = e.data.get("n1")
                if method == "UT":
                    method = "PAUT"
                for ref in {e.data.get("n2", ""), *e.data.get("n7", "").split("|")}:
                    if ref.strip():
                        out[role][method, ref.strip()].append(
                            dict(
                                id=e.id, revision=e.revision, value=e.data.get("n3", "")
                            )
                        )
            else:
                item = {
                    k: e.data.get(f, "")
                    for k, f in cfg["processing"]["material"].items()
                }
                item.update(
                    id=e.id,
                    revision=e.revision,
                    dataset=d.id,
                    master=d.name,
                    representation=e.data.get("f15", ""),
                )
                out[role][item["heat"].strip()].append(item)
    out["checks"] = index(
        s, p, cfg["processing"].get("checks") or Checks().model_dump()
    )
    cache[p.id] = out
    return out


def fitting(c, value):
    key = norm(value)
    return norm(c["aliases"].get(key, key))


def classify(c, d, override=""):
    rule = c["types"].get(norm(d["joint"]))
    category, code = rule or ("", "")
    if category == "Directional":
        a, b = [fitting(c, d[k]) for k in ("from", "to")]

        def family(x):
            return "OLET" if x in c["olets"] else x

        category = (
            c["combinations"].get(family(a) + "|" + family(b), "") if a and b else ""
        )
    return override or category, code


def candidates(c, refs, d, side, size, header):
    location = norm(d["location"])
    if not location and c["requireLocation"]:
        return [], "location"
    heat = d[side + "Heat"].strip()
    if not heat:
        return [], "heat"
    priorities = c["priorities"]
    allowed = c["restrictions"].get(location)
    problem = "unknown"
    for master in (
        ["package", "overall"]
        if c["source"] == "Package" and c["fallback"]
        else [c["source"].lower()]
    ):
        items = refs[master].get(heat, [])
        if not items:
            continue
        checks = [
            (
                "spec",
                lambda x: bool(norm(d["spec"])) and norm(x["spec"]) == norm(d["spec"]),
            ),
            (
                "fitting",
                lambda x: (
                    bool(fitting(c, d[side]))
                    and fitting(c, x["fitting"]) == fitting(c, d[side])
                ),
            ),
            (
                "size",
                lambda x: (
                    numeric(x["size"]) is not None
                    and numeric(x["size"]) > 0
                    and (header or numeric(x["size"]) == numeric(size))
                ),
            ),
            (
                "issuer",
                lambda x: (
                    bool(norm(x["issuer"]))
                    and (allowed is None or norm(x["issuer"]) in allowed)
                ),
            ),
            ("invalid", lambda x: bool(x["description"].strip())),
        ]
        for reason, test in checks:
            items = [x for x in items if test(x)]
            if not items:
                problem = reason
                break
        if items:

            def rank(x):
                return (
                    priorities.index(norm(x["issuer"]))
                    if norm(x["issuer"]) in priorities
                    else len(priorities)
                )

            return sorted(
                items,
                key=lambda x: (rank(x), -numeric(x["size"]), x["id"]),
            ), "ok"
    return [], problem


def choose(c, items, reason, manual, header):
    if not items:
        return None, reason
    if manual:
        selected = next(
            (
                x
                for x in items
                if x["id"] == manual["id"]
                and (
                    x["revision"] == manual["revision"]
                    or "data" in manual
                    and all(
                        manual["data"].get(field, "") == x[attribute]
                        for attribute, field in c["material"].items()
                    )
                )
            ),
            None,
        )
        return selected, "ok" if selected else "invalid"
    return (items[0], "ok") if len(items) == 1 else (None, "choose")


def report_results(c, refs, raw, decisions, issues):
    results = {}
    for method, rule in c["reports"].items():
        original = "\n".join(
            v
            for k in [rule["field"], *rule.get("additional", [])]
            if (v := raw.get(k, ""))
        )
        numbers = [x.strip() for x in re.split(r"[,;|\r\n]+", original) if x.strip()]
        decision = decisions.get(method, {})
        chosen = (
            decision.get("number") if decision.get("original") == original else None
        )
        number = (
            chosen if chosen in numbers else numbers[0] if len(numbers) == 1 else ""
        )
        options = {}
        for ref in numbers:
            found = refs["ndt"].get((method, ref), [])
            hint = ""
            if (
                not found
                and rule["source"]
                and ref.startswith(rule["source"])
                and len(ref) > len(rule["source"])
                and rule["prefix"]
            ):
                hint = (
                    rule["prefix"].replace("{year}", rule["year"])
                    + ref[len(rule["source"]) :]
                )
            options[ref] = dict(
                suggestion=hint, confirmed=found[0]["value"] if len(found) == 1 else ""
            )
        hits = refs["ndt"].get((method, number), [])
        value = hits[0]["value"] if len(hits) == 1 else ""
        suggested = options.get(number, {}).get("suggestion", "")
        if chosen and chosen == number and not hits and decision.get("confirmed"):
            value = decision["confirmed"]
        if original.strip() and not value:
            issues.append(
                [
                    "Error",
                    method
                    + " · "
                    + (
                        "Select one original report"
                        if not number
                        else "Conflicting NDT mappings"
                        if len(hits) > 1
                        else "Confirm EIDA report number"
                    ),
                ]
            )
        results[method] = dict(
            original=original,
            numbers=numbers,
            number=number,
            value=value,
            suggested=suggested,
            mappings=hits,
            options=options,
        )
    return results


def pattern(patterns, value):
    return any(
        re.fullmatch(
            re.escape(x)
            .replace(r"\#", "[0-9]+")
            .replace("@", "[A-Z]+")
            .replace(r"\?", "[A-Z]"),
            value,
        )
        for x in patterns
    )


def apply(cfg, result, refs, context=None):
    c = cfg["processing"]
    ctx = context or {}
    data = result["data"]
    if "checks" in refs and c.get("checks"):
        verify(cfg, refs["checks"], result)
    d = {k: data.get(f, "") for k, f in c["fields"].items()}
    out = result["upload"]
    issues = result["issues"]
    if not c["priorities"]:
        issues.append(
            ["Error", "Configure package issuer eligibility and priority before export"]
        )
    category, code = classify(c, d, ctx.get("category", ""))
    branch = category == "Branched"

    def level(reason):
        if result["complete"] is False:
            return c.get("unweldedSeverity", {}).get(reason, "Info")
        return c["severity"][reason]

    if not category or not code:
        issues.append(
            [
                level("joint"),
                c["messages"]["joint"]
                + " · "
                + " / ".join(d[k] or "?" for k in ("joint", "from", "to")),
            ]
        )
    if (result["complete"] or d["size"]) and (
        not d["size"] or numeric(d["size"]) is None or numeric(d["size"]) <= 0
    ):
        issues.append([level("size"), "Missing or invalid nominal size"])
    if branch and ctx.get("sample") and c.get("historicalBranchSize"):
        d["size"] = data.get(c["historicalBranchSize"]) or d["size"]
    out["Type"] = code
    number = norm(d["number"])
    normal, extra = pattern(c["normal"], number), pattern(c["additional"], number)
    out["Additional Weld"] = "" if normal == extra else "Y" if extra else "N"
    if normal == extra:
        issues.append(["Error", "Review weld numbering convention"])
    for field, v in c["inspection"].items():
        out[field] = (
            (data.get(cfg["policy"]["date"], "") if v == "$date" else v)
            if result["complete"]
            else ""
        )
    ndt = report_results(c, refs, data, ctx.get("reports", {}), issues)
    for method, report in ndt.items():
        out[METHODS[method]] = report["value"]
    size = d["size"]
    sides = {}
    first_material_issue = len(issues)
    for side in ["from", "to"]:
        header = branch and side == "from"
        if not category:
            items, reason = [], "joint"
        elif branch and side == "to" and not size:
            items, reason = [], "header"
        else:
            items, reason = candidates(c, refs, d, side, size, header)
        manual = ctx.get("links", {}).get("material_" + side)
        selected, reason = choose(c, items, reason, manual, header)
        if header:
            size = selected["size"] if selected else ""
        field = "Material Desc (" + side.title() + ")"
        out[field] = selected["description"] if selected else ""
        data[field] = out[field]
        largest = (
            max((numeric(x["size"]) for x in items), default=None) if header else None
        )
        sides[side] = dict(
            selected=selected,
            items=items,
            reason=reason,
            message=c["messages"][reason],
            largest=largest,
            createRequired=bool(branch and side == "to" and size and reason == "size"),
            explanation=(
                ("Manual selection" if manual else "Eligible material")
                + " · "
                + selected["issuer"]
                + " · "
                + selected.get("master", "")
                + " · "
                + selected["size"]
                if selected
                else str(len(items)) + " eligible · " + c["messages"][reason]
            )
            + " · Heat "
            + (d[side + "Heat"] or "—")
            + " · Spec "
            + (d["spec"] or "—")
            + " · "
            + (d[side] or "—")
            + " · "
            + ("Header candidates" if header else "Size " + (size or "—")),
        )
        if not selected:
            severity = level(reason)
            message = c["messages"][reason]
            if sides[side]["createRequired"]:
                message += " · Verify physical entry and add confirmed header-size representation to EIDA and Material Master if missing"
            issues.append([severity, side.title() + " · " + message])
    out["Pipe Size"] = size
    if branch and not size and result["complete"] is False:
        issues.append(["Info", "Unconfirmed header size. Output size is blank."])
    bad = [k for k, x in sides.items() if not x["selected"]]
    status = (
        "Not Match"
        if not category
        else "Selection Required"
        if any(x["reason"] == "choose" for x in sides.values())
        else "Both Sides Issue"
        if len(bad) == 2
        else bad[0].title() + " Issue"
        if bad
        else "Match"
    )
    if ctx.get("waiver", {}).get("active") and status != "Match":
        for issue in issues[first_material_issue:]:
            if issue[1].startswith(("From · ", "To · ")):
                issue[0] = "Warning"
        issues.append(
            ["Warning", "Authorized material exception · " + ctx["waiver"]["reason"]]
        )
    result.update(
        materialStatus=status,
        sides=sides,
        classification=category,
        originalSize=d["size"],
        headerSize=size if branch else "",
        ndt=ndt,
    )
    result["upload"] = {
        h: v if h in cfg["policy"]["applicable"] else "" for h, v in out.items()
    }
    if c.get("checks"):
        format_output(c["checks"], result)
    return result


def enrich(p, result, context=None):
    if p.config.get("processing"):
        context = dict(context or {})
        waiver = context.get("waiver", {})
        if waiver.get("version") == p.version:
            context["waiver"] = {**waiver, "active": True}
        apply(p.config, result, sources(object_session(p), p), context)
    return result


def before_change(s, d):
    from db import Package
    from validation import assessment

    if not d or not d.details.get("role") and d.kind != "iso":
        return []
    return [
        (p, assessment(s, p))
        for p in s.query(Package)
        if p.config.get("processing") and (not d.scope or p.id == d.scope)
    ]


def after_change(s, u, previous):
    from validation import revalidate

    s.info.pop("reference_cache", None)
    for p, old in previous:
        revalidate(s, u, p, old)
