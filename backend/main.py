from pathlib import Path
import sys
from typing import Annotated, Literal

from fastapi import Depends, FastAPI, Form, Request, Response, UploadFile
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, ValidationError
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import defer
from sqlalchemy.orm.exc import StaleDataError

from analytics import router
from auth import (
    Credentials,
    access,
    check,
    create_user,
    current,
    db,
    digest,
    roles,
    signin,
)
from catalog import catalog
from db import Batch, Event, Export, Login, Package, Project, Record, Session, User
from dispatch import permitted
from policy import HEADINGS
from processing import apply, configure, provision, sources
from register import apply_row, compare, evaluate, image, log
from rules import Config, identity, ordered, process, statuses
from seed import setup
from validation import assessment, revalidate
from workbooks import read

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
app.include_router(router)
DB = Annotated[Session, Depends(db, scope="function")]


@app.exception_handler(IntegrityError)
@app.exception_handler(StaleDataError)
async def conflict(request, e):
    return JSONResponse(
        {"detail": "Duplicate or stale revision. Refresh and try again."}, 409
    )


@app.middleware("http")
async def private(request, call_next):
    if request.method != "GET" and request.headers.get("x-weld") != "local":
        return JSONResponse({"detail": "Invalid request"}, 403)
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-store"
    return response


def package(s, u, id):
    p = s.query(Package).filter_by(id=id).with_for_update().first()
    check(p and access(u, id), "Package unavailable", 403)
    return p


@app.get("/api/session")
def session(s: DB, request: Request):
    if not s.query(User).first():
        return {"setup": True}
    u = current(s, request)
    return dict(name=u.name, role=u.role, permissions=roles[u.role], statuses=statuses)


@app.post("/api/login")
def login(
    s: DB,
    c: Credentials,
    response: Response,
    first: bool = False,
    demo: bool = False,
    processing: bool = False,
):
    if first:
        check(not s.query(User).first(), "Already initialized")
        setup(s, create_user(s, c, True), demo, processing)
    signin(s, c, response)


@app.post("/api/logout")
def logout(s: DB, request: Request, response: Response):
    s.query(Login).filter_by(token=digest(request.cookies.get("sid", ""))).delete()
    response.delete_cookie("sid")


@app.post("/api/users")
def users(s: DB, request: Request, c: Credentials):
    u = current(s, request, "admin")
    check(
        not u.scope and (not c.scope or c.role != "Administrator"),
        "Administrator must have global access",
    )
    check(set(c.scope) <= {p.id for p in s.query(Package)}, "Unknown package")
    a = create_user(s, c)
    log(s, u, "User created", name=a.name, role=a.role, scope=a.scope)


@app.get("/api/state")
def state(s: DB, request: Request):
    u = current(s, request)
    packages = {p.id: p for p in s.query(Package) if access(u, p.id)}
    projects = {
        x.id: x.name
        for x in s.query(Project)
        if not u.scope or any(p.project == x.id for p in packages.values())
    }
    records = (
        s.query(Record)
        .filter(Record.package.in_(packages.keys()))
        .order_by(Record.id.desc())
        .all()
    )
    materials = {
        k: [r for r in records if r.package == k and r.kind == "material"]
        for k in packages
    }
    users = {a.id: a for a in s.query(User)}
    return dict(
        projects=projects,
        **catalog(s, u),
        packages=list(packages.values()),
        records=[
            evaluate(packages[r.package], r, materials[r.package]) for r in records
        ],
        events=[
            dict(
                id=e.id,
                time=e.time,
                actor=users[e.actor].name,
                action=e.action,
                package=e.package,
                record=e.record,
                changes=e.changes,
            )
            for e in s.query(Event).order_by(Event.id.desc())
            if (e.package in packages if e.package else not u.scope)
        ],
        batches=[
            dict(
                id=b.id,
                name=b.name,
                package=b.package,
                closed=b.closed,
                settings=b.settings,
            )
            for b in s.query(Batch)
            .options(defer(Batch.source), defer(Batch.rows))
            .order_by(Batch.id.desc())
            if b.package in packages
        ],
        users=[dict(name=a.name, role=a.role, scope=a.scope) for a in users.values()]
        if u.role == "Administrator"
        else [],
        roles=list(roles),
    )


class Name(BaseModel):
    name: str = Field(min_length=1, max_length=80, pattern=r".*\S.*")
    project: int = 0
    copy_id: int = Field(default=0, alias="copy")


@app.post("/api/create")
def create(s: DB, request: Request, c: Name):
    u = current(s, request, "admin")
    if not c.project:
        s.add(Project(name=c.name))
        log(s, u, "Project created", name=c.name)
        return
    cfg = package(s, u, c.copy_id).config if c.copy_id else Config().model_dump()
    if c.copy_id and cfg.get("processing"):
        from copy import deepcopy

        cfg = deepcopy(cfg)
        cfg["processing"]["checks"].update(iso=0, drawing=0)
    p = Package(project=c.project, name=c.name, config=cfg)
    s.add(p)
    s.flush()
    if cfg.get("processing"):
        provision(s, p)
    log(s, u, "Package created", p, after=cfg)
    return p.id


def validate(cfg):
    for kind in ["material", "weld"]:
        names = [x["name"] for x in cfg[kind]]
        check(
            len(names) == len(set(names)) and all(x.strip() for x in names),
            "Duplicate or blank column",
        )
    fields = {c["name"] for c in cfg["weld"]}
    check(
        not cfg["completion"] or cfg["completion"] in fields, "Unknown completion field"
    )
    check(
        all(
            len(pair) == 2
            and pair[0] in fields
            and pair[1] in {c["name"] for c in cfg["material"]}
            for pair in cfg["match"]
        ),
        "Check matching fields",
    )
    if cfg.get("processing"):
        c = cfg["processing"]
        v = c["checks"]
        check(
            {v["wps"], v["shop"], v["revision"]} <= fields
            and set(v["formats"]) <= set(HEADINGS),
            "Check reference and formatting fields",
        )
        check(
            cfg.get("policy")
            and set(c["fields"].values())
            | {f for v in c["reports"].values() for f in [v["field"], *v["additional"]]}
            <= fields,
            "Check processing field references",
        )
    if cfg.get("policy"):
        policy = cfg["policy"]
        check(
            [v[0] for v in cfg["eida"] if len(v) == 2] == HEADINGS,
            "EIDA template headings and order must match the standard",
        )
        check(
            set(policy["applicable"]) <= set(HEADINGS)
            and set(policy["constants"]) <= set(HEADINGS),
            "Unknown EIDA heading",
        )
        check(
            set(
                policy["identity"]
                + [policy[k] for k in ("root", "cap", "date", "corrected", "original")]
            )
            <= fields,
            "Unknown welding or identity field",
        )
        check(
            len(
                set(policy[k] for k in ("root", "cap", "date", "corrected", "original"))
            )
            == 5,
            "Use separate source ISO, corrected ISO, welder and date fields",
        )
        check(
            len(set(policy["identity"])) == len(policy["identity"]),
            "Duplicate identity field",
        )
        check(
            not set(policy["identity"])
            & {r["target"] for r in cfg["rules"] if r["active"]},
            "Use stored fields for matching",
        )
    for r in ordered(cfg):
        check(
            not any(c["key"] and c["name"] == r["target"] for c in cfg["weld"]),
            "Cannot calculate identity",
        )
    check(
        not cfg["eida"]
        or (
            len(cfg["eida"]) == 49
            and all(len(x) == 2 and x[0] and x[1] in fields for x in cfg["eida"])
            and len(set(x[0] for x in cfg["eida"])) == 49
        ),
        "Supply 49 unique EIDA headings and mapped fields",
    )


@app.post("/api/config/{id}")
def config(s: DB, request: Request, id: int, version: int, c: Config):
    u = current(s, request, "admin")
    p = package(s, u, id)
    check(version == p.version, "Refresh configuration", 409)
    cfg = c.model_dump()
    validate(cfg)
    for kind in ["weld", "material"]:
        if s.query(Record).filter_by(package=id, kind=kind).first():
            check(
                (
                    not any(x["key"] for x in p.config[kind])
                    and not s.query(Record)
                    .filter_by(package=id, kind=kind)
                    .filter(~Record.identity.startswith("sample:"))
                    .first()
                    or [x["name"] for x in cfg[kind] if x["key"]]
                    == [x["name"] for x in p.config[kind] if x["key"]]
                )
                and {x["name"] for x in p.config[kind]}
                <= {x["name"] for x in cfg[kind]},
                "Existing fields and identity must be preserved. Hide unused fields.",
            )
    if cfg.get("processing"):
        provision(s, p)
    if cfg.get("processing"):
        from catalog import require

        v = cfg["processing"]["checks"]
        for role in ["drawing", "iso"]:
            if v[role]:
                ds = require(s, u, v[role])
                check(
                    ds.kind == role
                    and ds.scope in (None, p.id)
                    and {v[role + "Source"], v[role + "Result"]}
                    <= {f["id"] for f in ds.fields},
                    "Check ISO and drawing source fields",
                )
    previous = assessment(s, p)
    before = p.config
    p.config = cfg
    s.info.pop("reference_cache", None)
    s.flush()
    revalidate(s, u, p, previous)
    log(s, u, "Configuration saved", p, before=before, after=cfg)


@app.post("/api/test")
def test_rule(
    s: DB, request: Request, c: Config, data: dict[str, str], package_id: int = 0
):
    u = current(s, request, "admin")
    cfg = c.model_dump()
    validate(cfg)
    result = process(cfg, "weld", data)
    if cfg.get("processing"):
        p = package(s, u, package_id)
        apply(cfg, result, sources(s, p, cfg))
    return result


@app.get("/api/processing/{id}")
def preview_defaults(s: DB, request: Request, id: int):
    p = package(s, current(s, request, "admin"), id)
    check(
        p.config.get("policy") and p.name in ("F02B03", "F02B04"),
        "Select a supported package",
    )
    return configure(p.config, p.name)


class Options(BaseModel):
    archive: bool = False
    initial: Literal[
        "Draft", "Exported", "Uploaded to EIDA", "Accepted", "Rejected"
    ] = "Draft"
    reason: str = Field(default="", max_length=500)
    kind: Literal["weld", "material"] = "weld"
    mode: Literal["add", "update", "both"] = "both"
    mapping: dict[str, str]
    transforms: dict[str, str] = {}
    historical: str = ""
    args: dict[str, str] = {}


@app.post("/api/import/{id}")
def upload(
    s: DB,
    request: Request,
    id: int,
    file: UploadFile,
    sheet: str = "",
    header: int = 1,
    options: str = Form(""),
):
    u = current(s, request, "edit")
    p = package(s, u, id)
    raw = file.file.read(20000001)
    if not options and not sheet:
        from io import BytesIO
        from zipfile import ZipFile

        from openpyxl import load_workbook

        try:
            with ZipFile(BytesIO(raw)) as z:
                check(sum(i.file_size for i in z.infolist()) < 100000000, "Too large")
            book = load_workbook(BytesIO(raw), read_only=True, keep_links=False)
            guesses = {}
            populated = {}
            for ws in book.worksheets:
                rows = ws.iter_rows(
                    max_row=30, max_col=min(500, ws.max_column or 100), values_only=True
                )
                rows = list(rows)
                populated[ws.title] = (
                    sum(any(v is not None for v in row) for row in rows) > 1
                )
                guesses[ws.title] = max(
                    enumerate(rows, 1),
                    key=lambda pair: len(
                        {v for v in pair[1] if isinstance(v, str) and v.strip()}
                    ),
                    default=(1, None),
                )[0]
            return {"sheets": book.sheetnames, "headers": guesses, "hasData": populated}
        except Exception:
            check(False, "Choose a valid XLSX or XLSM workbook under 20 MB")
    view = read(raw, sheet, header, not options)
    if not options:
        return view
    try:
        o = Options.model_validate_json(options)
    except ValidationError:
        check(False, "Check import settings")
    check(
        all(not f or f in view["names"] for f in [*o.mapping.values(), o.historical]),
        "Check mapped headers",
    )
    check(
        not o.historical
        or not p.config.get("policy")
        or o.historical != o.mapping.get("Status"),
        "Use a separate verified workflow field, not EIDA Status",
    )
    check(not o.historical or o.kind == "weld", "Status applies only to welds")
    if p.config.get("policy") and o.historical:
        check(
            o.archive,
            "Use Overall Master historical import for historical workflow states",
        )
    if o.archive:
        check(
            o.kind == "weld"
            and p.config.get("policy")
            and o.mode == "add"
            and o.reason.strip(),
            "Historical imports require add-only mode and a source reference",
        )
        check(
            not any(o.transforms.values()),
            "Archive the original mapped values without transformations",
        )
    rows = compare(
        s,
        p,
        o.kind,
        view["rows"],
        o.mapping,
        o.historical,
        o.transforms,
        o.mode,
        o.args,
        u,
        archive=o.archive,
        initial=o.initial,
    )
    used = {
        key
        for f, key in o.mapping.items()
        if key and o.transforms.get(f) not in ["blank", "fixed", "manual", "expression"]
    }
    if o.historical:
        used.add(o.historical)
    if "expression" in o.transforms.values():
        for f, op in o.transforms.items():
            if op == "expression":
                import ast

                try:
                    for node in ast.walk(ast.parse(o.args.get(f, ""), mode="eval")):
                        if (
                            isinstance(node, ast.Call)
                            and getattr(node.func, "id", None) == "FIELD"
                            and node.args
                            and isinstance(node.args[0], ast.Constant)
                        ):
                            used.add(node.args[0].value)
                except SyntaxError:
                    check(False, "Invalid expression")
    for row in rows:
        missing = view["unavailable"].get(row["line"], [])
        if missing:
            row["unavailable"] = missing
            if used.intersection(missing):
                row["error"] = "Unavailable formula result · " + ", ".join(
                    sorted(used.intersection(missing))
                )
            elif not any(row["raw"].values()):
                row["error"] = "Empty row with unavailable formula results"
    check(rows, "No data rows")
    b = Batch(
        package=id,
        name=file.filename,
        source=raw,
        settings=dict(**o.model_dump(), sheet=sheet, header=header, version=p.version),
        rows=rows,
        closed=False,
    )
    s.add(b)
    s.flush()
    log(s, u, "Import staged", p, batch=b.id, name=b.name, count=len(rows))
    return dict(id=b.id, rows=rows, version=b.version)


@app.get("/api/batch/{id}")
def get_batch(s: DB, request: Request, id: int):
    u = current(s, request)
    b = s.get(Batch, id)
    check(b and access(u, b.package), "Batch unavailable", 403)
    return dict(id=id, rows=b.rows, version=b.version)


@app.post("/api/resolve/{id}")
def resolve(s: DB, request: Request, id: int, line: int, target: int):
    u = current(s, request, "review")
    b = s.query(Batch).filter_by(id=id).with_for_update().first()
    check(b and not b.closed, "Review already closed", 409)
    p = package(s, u, b.package)
    o = b.settings
    check(
        o["kind"] == "weld" and p.config.get("policy") and p.version == o["version"],
        "Preview again",
        409,
    )
    x = next((x for x in b.rows if x["line"] == line), None)
    check(
        x
        and x["error"]
        in (
            "Compare possible matches",
            "Incomplete provisional key",
            "Duplicate provisional key",
        ),
        "Not a pending conflict",
    )
    check(
        not target or not o.get("archive") and target in x["candidates"],
        "Historical imports cannot replace records",
    )
    row = compare(
        s,
        p,
        "weld",
        [(line, x["raw"])],
        o["mapping"],
        o["historical"],
        o["transforms"],
        o["mode"],
        o.get("args"),
        u,
        {line: target},
        o.get("archive", False),
        o.get("initial", "Draft"),
    )[0]
    check(not row["error"], row["error"] or "Cannot resolve")
    check(
        not target or all(a.get("choice") != target for a in b.rows),
        "Another row already targets this weld",
    )
    b.rows = [row if a["line"] == line else a for a in b.rows]
    log(s, u, "Import target selected", p, batch=id, line=line, target=target)
    s.flush()
    return dict(id=id, rows=b.rows, version=b.version)


@app.post("/api/review/{id}")
def review(
    s: DB, request: Request, id: int, lines: list[int], version: int | None = None
):
    u = current(s, request, "review")
    b = s.query(Batch).filter_by(id=id).with_for_update().first()
    check(b and not b.closed, "Review already closed", 409)
    p = package(s, u, b.package)
    check(
        not lines or p.version == b.settings["version"],
        "Configuration changed. Preview again.",
        409,
    )
    check(
        b.version == (version or 1),
        "Another reviewer changed the preview. Reopen this batch.",
        409,
    )
    from register import match_index

    idx = None
    if lines and b.settings["kind"] == "weld" and p.config.get("policy"):
        s.query(Package).filter_by(project=p.project).order_by(
            Package.id
        ).with_for_update().all()
        idx = match_index(s, p, u)
    chosen = set(lines)
    check(chosen <= {x["line"] for x in b.rows if not x["error"]}, "Invalid selection")
    previous = assessment(s, p) if b.settings["kind"] == "material" else None
    materials = (
        s.query(Record).filter_by(package=p.id, kind="material").all()
        if p.config["match"]
        else []
    )
    existing = {
        r.identity: r
        for r in s.query(Record).filter_by(package=p.id, kind=b.settings["kind"])
    }
    for x in b.rows:
        if x["line"] in chosen:
            if idx is not None:
                matches = idx.get(tuple(x.get("group") or []), [])
                check(
                    x.get("checkVersions", {})
                    == {str(r.id): r.revision for r in matches if r.package == p.id}
                    and sorted(r.id for r in matches if r.package == p.id)
                    == x["candidates"]
                    and any(r.package != p.id for r in matches) == x["outside"],
                    "Matches changed. Preview again.",
                    409,
                )
            if (
                p.config.get("processing")
                and b.settings["kind"] == "weld"
                and not b.settings.get("archive")
            ):
                from processing import enrich

                prior = existing.get(x["key"])
                context = image(prior)["context"] if prior else {}
                now = enrich(
                    p,
                    process(p.config, "weld", x["after"], materials),
                    {k: v for k, v in context.items() if k != "waiver"},
                )
                check(
                    now["upload"] == x["upload"]
                    and now["issues"] == x["issues"]
                    and now["drawing"] == x.get("drawing"),
                    "Reference results changed. Stage a fresh preview.",
                    409,
                )
            if x["status"] in (
                "Approved",
                "Validated",
                "Exported",
                "Uploaded to EIDA",
                "Accepted",
                "Rejected",
            ):
                check(
                    "approve" in roles[u.role],
                    "Historical status requires administrator review",
                    403,
                )
            apply_row(s, u, p, b, x, materials, existing.get(x["key"]))
    if previous is not None:
        revalidate(s, u, p, previous)
    b.closed = True
    log(
        s,
        u,
        "Review closed",
        p,
        batch=id,
        approved=lines,
        rejected=[x["line"] for x in b.rows if x["line"] not in chosen],
    )


from operations import Operation, operate


@app.post("/api/records/{id}")
def records(s: DB, request: Request, id: int, o: Operation):
    u = current(s, request)
    p = package(s, u, id)
    previous = (
        assessment(s, p)
        if o.action == "edit"
        and s.query(Record)
        .filter(
            Record.package == id,
            Record.kind == "material",
            Record.id.in_(o.revisions.keys()),
        )
        .first()
        else None
    )
    result = operate(s, u, p, o)
    if previous is not None:
        revalidate(s, u, p, previous)
    return result


@app.get("/api/download/{kind}/{id}")
def download(s: DB, request: Request, id: int, kind: Literal["export", "batch"]):
    u = current(s, request, "export" if kind == "export" else "review")
    item = s.get(Export if kind == "export" else Batch, id)
    check(
        item and (permitted(u, item) if kind == "export" else access(u, item.package)),
        "File unavailable",
        403,
    )
    return Response(
        item.content if kind == "export" else item.source,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    )


@app.post("/api/materials/{id}")
def add_material(s: DB, request: Request, id: int, data: dict[str, str]):
    u = current(s, request, "edit")
    p = package(s, u, id)
    cols = p.config["material"]
    check(set(data) <= {c["name"] for c in cols}, "Unknown field")
    check(all(len(v) <= 32767 for v in data.values()), "Material value too long")
    key = identity(cols, data)
    result = process(p.config, "material", data)
    check(not result["issues"], ", ".join(m for _, m in result["issues"]))
    previous = assessment(s, p)
    r = Record(
        package=id,
        kind="material",
        identity=key,
        data=data,
        submitted=False,
        status="Draft",
    )
    s.add(r)
    s.flush()
    log(s, u, "Material created", p, r, after=image(r))
    revalidate(s, u, p, previous)
    return r.id


assets = (
    Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent.parent))
    / "frontend"
    / "dist"
)
if assets.is_dir():
    app.mount("/", StaticFiles(directory=assets, html=True))
