"""Exact approved aliases, dated drawing references and output-only formats."""

from collections import defaultdict
from datetime import date
from typing import Literal

from pydantic import BaseModel

from auth import check
from db import Dataset, Entry


class Checks(BaseModel):
    drawing: int = 0
    drawingSource: str = "f1"
    drawingResult: str = "f1"
    iso: int = 0
    isoSource: str = "f1"
    isoResult: str = "f2"
    levels: dict[str, Literal["Error", "Warning", "Info"]] = {
        "spec": "Error",
        "wps": "Error",
        "welder": "Error",
        "iso": "Error",
        "shop": "Error",
    }
    unweldedLevels: dict[str, Literal["Info", "Warning", "Error"]] = {}
    wps: str = "WPS"
    shop: str = "Shop / Field"
    revision: str = "Rev. No."
    stripRevisionZeros: bool = True
    normalizeShop: bool = True
    formats: dict[
        str,
        Literal[
            "Preserve",
            "Trim",
            "Upper",
            "Numeric",
            "YYYY-MM-DD",
            "DD/MM/YYYY",
            "MM/DD/YYYY",
        ],
    ] = {}


def ensure_checks(s, p, ensure):
    from catalog import Column

    for role, title in [
        ("spec", "Specification"),
        ("wps", "WPS"),
        ("welder", "Welder"),
    ]:
        ensure(
            role,
            None,
            title + " Master",
            [
                Column(id="f1", label=title, key=True).model_dump(),
                Column(id="f2", label="Confirmed aliases").model_dump(),
                Column(id="f3", label="Notes").model_dump(),
            ],
        )
    if not any(d.scope == p.id for d in s.query(Dataset).filter_by(kind="iso")):
        ensure(
            "iso",
            p.id,
            f"{p.name} · ISO Master ({p.id})",
            [
                Column(id="f1", label="Original ISO", key=True).model_dump(),
                Column(id="f2", label="EIDA identifier", required=True).model_dump(),
            ],
        )


def index(s, p, c):
    refs = {k: defaultdict(list) for k in ("spec", "wps", "welder", "iso", "drawing")}
    refs["report"] = {}
    for d in s.query(Dataset).filter((Dataset.scope == None) | (Dataset.scope == p.id)):
        role = d.details.get("role")
        if d.id in [c["drawing"], c["iso"]]:
            role = "drawing" if d.id == c["drawing"] else "iso"
            check(d.kind == role, "Wrong reference category")
            if role == "drawing":
                refs["report"] = dict(
                    name=d.name,
                    id=d.id,
                    date=d.details.get("reportDate"),
                    scope=d.details.get("scope"),
                )
            for x in s.query(Entry).filter_by(dataset=d.id):
                a = x.data.get(c[role + "Source"], "")
                if a.strip():
                    refs[role][a].append(x.data.get(c[role + "Result"], ""))
        elif role in ["spec", "wps", "welder"]:
            for x in s.query(Entry).filter_by(dataset=d.id):
                canonical = x.data.get("f1", "")
                for key in {
                    canonical,
                    *[v.strip() for v in x.data.get("f2", "").split("|")],
                }:
                    if key:
                        refs[role][key].append(canonical)
    return refs


def resolve(refs, iso):
    for source in ["drawing", "iso"]:
        values = refs[source].get(iso, [])
        if values:
            unique = set(values)
            return (values[0] if len(unique) == 1 and values[0].strip() else ""), source
    return "", "unresolved"


def verify(cfg, refs, result):
    p = cfg["policy"]
    c = cfg["processing"]["checks"]
    data = result["data"]
    out = result["upload"]

    def issue(k, msg):
        result["issues"].append(
            [
                (
                    c.get("unweldedLevels", {}).get(k)
                    if result["complete"] is False
                    else None
                )
                or c["levels"].get(k, "Error"),
                msg,
            ]
        )

    iso = data.get(p["original"], "")
    resolved, method = resolve(refs, iso)
    result["drawing"] = dict(
        report=refs["report"], method=method, original=iso, identifier=resolved
    )
    if not resolved:
        issue(
            "iso",
            "ISO · "
            + (
                "Conflicting or incomplete reference"
                if method != "unresolved"
                else "Original missing or unrecognized"
            ),
        )
    elif data.get(p["corrected"]) and data[p["corrected"]] != resolved:
        issue(
            "iso",
            "ISO · Existing correction differs from reference. Review before updating.",
        )
    else:
        data[p["corrected"]] = resolved
        out["Isometric No."] = resolved
    for role, key, destination in [
        ("spec", cfg["processing"]["fields"]["spec"], "Spec."),
        ("wps", c["wps"], "WPS"),
        ("welder", p["root"], "Welder 1"),
        ("welder", p["cap"], "Welder 2"),
    ]:
        value = data.get(key, "")
        hits = refs[role].get(value, [])
        if role == "welder" and not value:
            continue
        if len(hits) != 1:
            issue(
                role,
                destination
                + " · "
                + (
                    "Missing"
                    if not value.strip()
                    else "Conflicting aliases"
                    if hits
                    else "Unrecognized"
                ),
            )
        else:
            if hits[0] != value:
                result["trace"].append(
                    [destination + " confirmed alias · " + value, hits[0]]
                )
            data[key] = hits[0]
        out[destination] = data.get(key, "")
    rev = data.get(c["revision"], "")
    out["Rev. No."] = (
        (rev.lstrip("0") or "0")
        if c["stripRevisionZeros"] and rev.isascii() and rev.isdigit()
        else rev
    )
    shop = data.get(c["shop"], "")
    if c["normalizeShop"] and shop:
        if shop.strip().lower() in ["shop", "field"]:
            shop = shop.strip().title()
        else:
            issue("shop", "Shop / Field · Unrecognized value")
    out["Shop / Field"] = shop
    out["Weld No."] = data.get(cfg["processing"]["fields"]["number"], "")


def format_output(c, result):
    for h, op in c["formats"].items():
        v = result["upload"].get(h)
        if not v:
            continue
        try:
            if op == "Trim":
                v = v.strip()
            elif op == "Upper":
                v = v.upper()
            elif op == "Numeric":
                from rules import size_number

                v = str(size_number(v)).removesuffix(".0")
            elif op != "Preserve":
                v = date.fromisoformat(v).strftime(
                    {
                        "YYYY-MM-DD": "%Y-%m-%d",
                        "DD/MM/YYYY": "%d/%m/%Y",
                        "MM/DD/YYYY": "%m/%d/%Y",
                    }[op]
                )
            result["upload"][h] = v
        except (ValueError, ArithmeticError):
            result["issues"].append(["Error", "Invalid output format for " + h])
