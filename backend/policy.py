"""Versioned WELD defaults. Only explicitly configured packages use these policies."""

import re
from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, Field

HEADINGS = """Isometric No.|Rev. No.|Sheet No.|Print|Validated|Additional Weld|Weld No.|Spool No.|Fusion No.|Shop / Field|Pipe Size|Spec.|Type|WPS|Welder 1|Welder 2|Date|Coupon No.|Machine Type|Machine No|Weld Head #|Material Desc (From)|Heat No (From)|Material Desc (To)|Heat No (To)|Backing Gas Bottle|Backing First Weld|Oxygen meter / Reading|QCR|QCR A/R|QCR Date|QAR N/A|QAR A/R|QAR Date|X-Ray|Bor|MPi|DPi|UT|Visual|Status|Comments|Weld Type|Fluid Type|Discipline|Weld Unique Id|Document Identifier|Date Created|Test Pack""".split(
    "|"
)
UNUSED = {
    "Fusion No.",
    "Coupon No.",
    "Machine Type",
    "Machine No",
    "Weld Head #",
    "Backing Gas Bottle",
    "Backing First Weld",
    "Oxygen meter / Reading",
    "Bor",
    "Fluid Type",
    "Weld Unique Id",
    "Document Identifier",
    "Date Created",
    "Test Pack",
}


class Policy(BaseModel):
    applicable: list[str] = [h for h in HEADINGS if h not in UNUSED]
    identity: list[str] = Field(
        default=["Isometric No.", "Sheet No.", "Weld No."], min_length=1
    )
    original: str = "Source ISO"
    corrected: str = "Isometric No."
    root: str = "Welder 1"
    cap: str = "Welder 2"
    date: str = "Date"
    normalizeSheet: bool = False
    fallback: bool = True
    reverseFallback: bool = True
    visual: bool = True
    visualValue: str = "Y"
    defaultStatus: str = "Accepted"
    comments: Literal["Blank", "Mapped"] = "Blank"
    checkWelding: bool = True
    constants: dict[str, str] = {}


def defaults(package):
    return Policy(
        normalizeSheet=True, comments="Mapped" if package == "F02B03" else "Blank"
    ).model_dump()


def sheet_number(value):
    match = re.fullmatch(r"\s*([0-9]+)\s+of\s+([0-9]+)\s*", value, re.IGNORECASE)
    return "/".join(match.groups()) if match else value


def business_key(policy, d):
    values = tuple(
        sheet_number(d.get(field, ""))
        if field == "Sheet No." and policy.get("normalizeSheet")
        else d.get(field, "")
        for field in policy["identity"]
    )
    return values if all(str(v).strip() for v in values) else None


def engineering(policy, d, issues, trace):
    root, cap, date_field = (policy[k] for k in ["root", "cap", "date"])
    has_root, has_cap, has_date = (
        bool(d.get(k, "").strip()) for k in [root, cap, date_field]
    )
    if policy["fallback"] and has_root and not has_cap:
        d[cap] = d[root]
        trace.append(["Copy first welder when second is blank", d[cap]])
    if policy["reverseFallback"] and has_cap and not has_root:
        d[root] = d[cap]
        trace.append(["Copy second welder when first is blank", d[root]])
    if policy["checkWelding"]:
        if not has_root and has_cap and not policy["reverseFallback"]:
            issues.append(
                [
                    "Error",
                    f"{root} missing while {cap} is present. Review Cap-only input.",
                ]
            )
        if (has_root or has_cap) and not has_date:
            issues.append(
                ["Error", date_field + " missing for recorded welder information"]
            )
        if has_date and not has_root and not has_cap:
            issues.append(["Error", "Welding date present without welder information"])
    if not d.get(policy["corrected"], "").strip():
        issues.append(["Warning", "Corrected ISO not confirmed"])
    if has_date:
        try:
            parsed = datetime.strptime(d[date_field], "%Y-%m-%d").date()
            if parsed.isoformat() != d[date_field] or parsed.year < 1900:
                raise ValueError
        except ValueError:
            issues.append(["Error", date_field + " must be a valid YYYY-MM-DD date"])
            return None
        return True
    if not (has_root or has_cap or has_date):
        return False
    return None


def projection(cfg, d, complete):
    policy = cfg.get("policy")
    out = {h: d.get(f, "") for h, f in cfg.get("eida", [])}
    if not policy:
        return out
    out.update(policy["constants"])
    if policy.get("normalizeSheet") and "Sheet No." in out:
        out["Sheet No."] = sheet_number(out["Sheet No."])
    if policy["visual"]:
        out["Visual"] = policy["visualValue"] if complete is True else ""
    out["Status"] = policy["defaultStatus"]
    if policy["comments"] == "Blank":
        out["Comments"] = ""
    return {h: v if h in policy["applicable"] else "" for h, v in out.items()}


def install(cfg, package):
    from rules import ColumnSpec, Config

    data = Config.model_validate(cfg).model_dump()
    known = {c["name"] for c in data["weld"]}
    for h in [*HEADINGS, "Source ISO"]:
        if h not in known:
            data["weld"].append(
                ColumnSpec(name=h, visible=h not in UNUSED, export=True).model_dump()
            )
    data["policy"] = defaults(package)
    data["eida"] = [[h, h] for h in HEADINGS]
    data["profiles"]["Weekly • Root and Cap"] = {
        "Welder 1": "Root",
        "Welder 2": "Cap",
        "Source ISO": "ISO",
    }
    return data


def transform(raw, mapping, transforms, args, columns, lookup):
    from rules import expression, size_number

    out = {}
    for c in columns:
        f = c["name"]
        key = mapping.get(f)
        op = transforms.get(f, "")
        if not key and op not in ("fixed", "blank", "expression", "manual"):
            continue
        v = raw.get(key, "")
        arg = args.get(f, "")
        if op == "trim":
            v = v.strip()
        elif op == "upper":
            v = v.upper()
        elif op == "number" and v:
            n = Decimal(v)
            if not n.is_finite() or abs(n.adjusted()) > 307:
                raise ValueError("Invalid number")
            v = format(n, "f")
        elif op == "date" and v:
            v = datetime.strptime(v, arg or "%Y-%m-%d").date().isoformat()
        elif op == "size" and v:
            v = str(size_number(v))
        elif op in ("fixed", "manual"):
            v = arg
        elif op == "blank":
            v = ""
        elif op == "expression":
            refs = set()
            if len(arg) > 500:
                raise ValueError("Expression too long")
            v = str(expression(arg, raw, refs))
            if not refs <= raw.keys():
                raise ValueError("Source field missing")
        elif op == "lookup":
            v = lookup(arg, v)
        if len(v) > 32767:
            raise ValueError("Cell too long")
        out[f] = v
    return out
