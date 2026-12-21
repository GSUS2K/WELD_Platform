import ast
import json
import operator
from typing import Literal

from pydantic import BaseModel, Field

from auth import check
from policy import Policy, engineering, projection
from processing import Settings

statuses = [
    "Draft",
    "Under review",
    "Validated",
    "Approved",
    "Exported",
    "Uploaded to EIDA",
    "Accepted",
    "Rejected",
    "Requires revision",
]
external = statuses[5:8]


class ColumnSpec(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    type: Literal["Text", "Number", "Date"] = "Text"
    label: str = Field(default="", max_length=100)
    key: bool = False
    required: bool = False
    editable: bool = True
    visible: bool = True
    export: bool = True
    options: list[str] = []
    default: str = ""


class Rule(BaseModel):
    target: str = ""
    expression: str = Field(max_length=500)
    message: str = ""
    severity: Literal["Error", "Warning", "Info"] = "Error"
    active: bool = False


class Config(BaseModel):
    processing: Settings | None = None
    policy: Policy | None = None
    formats: dict[str, dict] = {}
    weld: list[ColumnSpec] = []
    material: list[ColumnSpec] = []
    completion: str = ""
    completeValue: str = ""
    match: list[list[str]] = []
    rules: list[Rule] = []
    profiles: dict[str, dict[str, str]] = {}
    eida: list[list[str]] = []


def identity(cols, data):
    keys = [data.get(c["name"], "") for c in cols if c["key"]]
    check(keys and all(k.strip() for k in keys), "Missing identity")
    return json.dumps(keys, ensure_ascii=False)


def complete(cfg, d):
    f = cfg["completion"]
    if not f:
        return None
    return (
        d.get(f, "") == cfg["completeValue"]
        if cfg["completeValue"]
        else bool(d.get(f, "").strip())
    )


ops = {
    ast.Eq: operator.eq,
    ast.NotEq: operator.ne,
    ast.Lt: operator.lt,
    ast.Gt: operator.gt,
    ast.LtE: operator.le,
    ast.GtE: operator.ge,
    ast.Add: operator.add,
    ast.Sub: operator.sub,
    ast.Mult: operator.mul,
    ast.Div: operator.truediv,
}


def size_number(value):
    import re
    from fractions import Fraction

    text = str(value).strip().rstrip('"').strip()
    if not re.fullmatch(r"(?:[0-9]+[ -])?[0-9]+/[0-9]+|[0-9]+(?:[.][0-9]+)?", text):
        raise ValueError("Invalid nominal size")
    return float(sum(Fraction(x) for x in text.replace("-", " ").split()))


def expression(code, data, refs):
    def run(n):
        if isinstance(n, ast.Constant) and type(n.value) in (str, float, int, bool):
            return n.value
        if isinstance(n, ast.Call) and isinstance(n.func, ast.Name) and not n.keywords:
            f = n.func.id
            if f == "FIELD":
                check(
                    len(n.args) == 1 and isinstance(n.args[0], ast.Constant),
                    "Use FIELD with a literal name",
                )
                k = n.args[0].value
                check(
                    type(k) == str and len(n.args) == 1, "Use FIELD with a literal name"
                )
                refs.add(k)
                return data.get(k, "")
            if f == "IF" and len(n.args) == 3:
                return run(n.args[1] if run(n.args[0]) else n.args[2])
            funcs = {
                "AND": lambda *x: all(x),
                "OR": lambda *x: any(x),
                "NOT": operator.not_,
                "BLANK": lambda x: not str(x).strip(),
                "UPPER": lambda x: str(x).upper(),
                "TRIM": lambda x: str(x).strip(),
                "NUMBER": float,
                "SIZE": size_number,
                "CONCAT": lambda *x: (
                    "".join(map(str, x))
                    if sum(len(str(v)) for v in x) <= 32767
                    else (_ for _ in ()).throw(ValueError())
                ),
                "PART": lambda text, sep, n: str(text).split(str(sep))[int(n) - 1],
            }
            if f in funcs:
                return funcs[f](*map(run, n.args))
        if isinstance(n, ast.Compare) and len(n.ops) == 1:
            return ops[type(n.ops[0])](run(n.left), run(n.comparators[0]))
        if isinstance(n, ast.BinOp):
            a, b = run(n.left), run(n.right)
            check(
                type(a) in (float, int) and type(b) in (float, int),
                "Use NUMBER for arithmetic",
            )
            return ops[type(n.op)](float(a), float(b))
        raise ValueError("Unsupported expression")

    return run(ast.parse(code, mode="eval").body)


def ordered(cfg):
    pending = []
    names = {c["name"] for c in cfg["weld"]}
    for r in cfg["rules"]:
        if not r["active"]:
            continue
        refs = set()
        try:
            for node in ast.walk(ast.parse(r["expression"], mode="eval")):
                if (
                    isinstance(node, ast.Call)
                    and getattr(node.func, "id", "") == "FIELD"
                ):
                    refs.add(node.args[0].value)
        except Exception:
            check(False, "Invalid field reference or expression")
        check(
            refs <= names and (not r["target"] or r["target"] in names),
            "Unknown rule field",
        )
        pending.append((r, refs))
    while pending:
        targets = {r["target"] for r, _ in pending if r["target"]}
        item = next((x for x in pending if not x[1] & targets), None)
        check(item, "Circular rule dependency")
        pending.remove(item)
        yield item[0]


def process(cfg, kind, source, materials=()):
    d = dict(source)
    issues = []
    trace = []
    candidates = None
    completed = None
    if kind == "weld":
        for r in ordered(cfg):
            try:
                v = expression(r["expression"], d, set())
                trace.append([r["expression"], str(v)])
                if r["target"]:
                    d[r["target"]] = str(v)
                elif not v:
                    issues.append([r["severity"], r["message"] or r["expression"]])
            except Exception:
                issues.append(["Error", "Cannot evaluate " + r["expression"]])
        if cfg.get("policy"):
            completed = engineering(cfg["policy"], d, issues, trace)
        if cfg["match"]:
            candidates = [
                m.id
                for m in materials
                if all(d.get(a) and d.get(a) == m.data.get(b) for a, b in cfg["match"])
            ]
            if len(candidates) != 1:
                issues.append(
                    [
                        "Error",
                        "Multiple matching materials"
                        if candidates
                        else "No matching material",
                    ]
                )
    for c in cfg[kind]:
        v = d.get(c["name"], "")
        if (c["required"] or c["key"]) and not v.strip():
            issues.append(["Error", c["name"] + " is required"])
        if v and c.get("type") in ("Number", "Date"):
            try:
                from datetime import date
                from decimal import Decimal

                if c["type"] == "Number":
                    n = Decimal(v)
                    if (
                        not n.is_finite()
                        or len(n.as_tuple().digits) > 15
                        or abs(n.adjusted()) > 307
                    ):
                        raise ValueError()
                else:
                    if date.fromisoformat(v).year < 1900:
                        raise ValueError()
            except Exception:
                issues.append(["Error", "Invalid " + c["type"] + " for " + c["name"]])
        if v and c["options"] and v not in c["options"]:
            issues.append(["Error", "Invalid " + c["name"]])
    if kind == "weld" and not cfg.get("policy"):
        completed = complete(cfg, d)
    return dict(
        upload=projection(cfg, d, completed) if kind == "weld" else {},
        data=d,
        issues=issues,
        trace=trace,
        candidates=candidates,
        complete=completed,
    )
