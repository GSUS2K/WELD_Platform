import secrets

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from main import app, db
from rules import expression
from workbooks import read, write


@pytest.fixture
def api(tmp_path):
    from db import Base

    engine = create_engine("sqlite:///" + str(tmp_path / "test.db"))
    Base.metadata.create_all(engine)

    def local():
        with sessionmaker(engine, expire_on_commit=False).begin() as s:
            yield s

    app.dependency_overrides[db] = local
    c = TestClient(app, headers={"X-Weld": "local"})
    assert c.get("/api/session").json()["setup"]
    assert c.post(
        "/api/login?first=true", json=dict(name="test", password=secrets.token_hex(16))
    ).is_success
    yield c
    app.dependency_overrides.clear()


def test_history(api):
    c = api
    cfg = dict(weld=[dict(name="ID", key=True), dict(name="Date")], completion="Date")
    assert c.post("/api/config/1?version=1", json=cfg).is_success

    def stage(rows):
        import json

        res = c.post(
            "/api/import/1?sheet=Sheet",
            files={"file": ("file.xlsx", write(["ID", "Date", "Status"], rows))},
            data={
                "options": json.dumps(
                    dict(mapping={"ID": "ID", "Date": "Date"}, historical="Status")
                )
            },
        )
        assert res.is_success, res.text
        return res.json()

    a = stage([["001", "", "Uploaded to EIDA"], ["2", "", ""], ["2", "", ""]])
    assert a["rows"][1]["error"] and a["rows"][2]["error"]
    assert c.post("/api/review/1", json=[2]).is_success
    op = dict(action="master", revisions={"1": 1}, version=2)
    assert c.post("/api/records/1", json=op).json() == 1
    assert c.get("/api/state").json()["records"][0]["status"] == "Uploaded to EIDA"
    b = stage([["001", "Today", ""]])
    assert (
        b["rows"][0]["newlyComplete"] and b["rows"][0]["status"] == "Requires revision"
    )
    stage([["001", "Other", ""]])
    assert c.post("/api/review/2", json=[2]).is_success
    assert c.post("/api/review/3", json=[2]).status_code == 409
    assert c.post("/api/records/1", json=op).status_code == 409
    assert read(c.get("/api/download/export/1").content)["rows"][0][1]["Date"] == ""
    assert c.get("/api/state").json()["records"][0]["data"]["Date"] == "Today"


def test_permissions(api):
    c = api
    creds = dict(name="viewer", password=secrets.token_hex(14), scope=[2])
    assert c.post("/api/users", json=creds).is_success
    c.post("/api/logout")
    assert c.get("/api/state").status_code == 401
    c.post("/api/login", json=creds)
    assert len(c.get("/api/state").json()["packages"]) == 1
    assert c.post("/api/create", json={"name": "x"}).status_code == 403


def test_rules():
    assert expression('IF(BLANK(FIELD("A")), "yes", "no")', {}, set()) == "yes"
    with pytest.raises(ValueError):
        expression('open("x")', {}, set())
    assert read(write(["x"], [["=1+1"]]))["rows"][0][1]["x"] == "=1+1"


def test_export_boundary(api):
    import json

    c = api
    template = [[f"Synthetic {i}", "ID"] for i in range(49)]
    cfg = dict(
        weld=[dict(name="ID", key=True), dict(name="Value", required=True)],
        eida=template,
    )
    assert c.post("/api/config/1?version=1", json=cfg).is_success
    xlsx = write(["ID", "Value"], [["001", "test"], ["002", ""]])
    assert c.post(
        "/api/import/1?sheet=Sheet",
        files={"file": ("test.xlsx", xlsx)},
        data={"options": json.dumps({"mapping": {"ID": "ID", "Value": "Value"}})},
    ).is_success
    assert c.post("/api/review/1", json=[2, 3]).is_success

    def apply(action, rev, value="", id=1):
        return c.post(
            "/api/records/1",
            json=dict(action=action, revisions={str(id): rev}, version=2, value=value),
        )

    assert apply("master", 1, id=2).status_code == 422
    assert apply("eida", 1).status_code == 422
    assert apply("status", 1, "Approved").is_success
    assert apply("eida", 2).is_success

    def row():
        return next(x for x in c.get("/api/state").json()["records"] if x["id"] == 1)

    assert row()["status"] == "Exported" and not row()["submitted"]
    assert read(c.get("/api/download/export/1").content)["names"] == [
        k for k, _ in template
    ]
    assert apply("status", 3, "Uploaded to EIDA").is_success
    assert row()["submitted"]
    assert apply("status", 4, "Accepted").is_success
    assert row()["status"] == "Accepted"
    assert c.post(
        "/api/records/1",
        json=dict(
            action="edit",
            version=2,
            revisions={"1": 5},
            changes={"1": {"Value": "new"}},
        ),
    ).is_success
    assert row()["status"] == "Requires revision"
    assert apply("eida", 6).status_code == 422


def test_cycle(api):
    cfg = dict(
        weld=[dict(name="A"), dict(name="B")],
        rules=[
            dict(active=True, target="A", expression='FIELD("B")'),
            dict(active=True, target="B", expression='FIELD("A")'),
        ],
    )
    assert api.post("/api/config/1?version=1", json=cfg).status_code == 422


def test_append_only(tmp_path, monkeypatch):
    import sqlalchemy as sa
    from alembic import command
    from alembic.config import Config

    import db

    engine = sa.create_engine("sqlite:///" + str(tmp_path / "migrate.db"))
    monkeypatch.setattr(db, "engine", engine)
    command.upgrade(Config("alembic.ini"), "head")
    with engine.begin() as conn:
        conn.execute(
            db.Export.__table__.insert().values(name="a", snapshot={}, content=b"a")
        )
        for query in [sa.update(db.Export).values(name="b"), sa.delete(db.Export)]:
            with pytest.raises(sa.exc.IntegrityError):
                conn.execute(query)


def test_material_revalidation(api):
    import json

    c = api
    cfg = dict(
        weld=[dict(name="ID", key=True), dict(name="Lot")],
        material=[dict(name="Code", key=True), dict(name="Lot")],
        match=[["Lot", "Lot"]],
    )
    assert c.post("/api/config/1?version=1", json=cfg).is_success
    xlsx = write(["ID", "Lot"], [["001", "X"]])
    assert c.post(
        "/api/import/1?sheet=Sheet",
        files={"file": ("test.xlsx", xlsx)},
        data={"options": json.dumps({"mapping": {"ID": "ID", "Lot": "Lot"}})},
    ).is_success
    assert c.post("/api/review/1", json=[2]).is_success

    def weld():
        return next(
            r for r in c.get("/api/state").json()["records"] if r["kind"] == "weld"
        )

    assert weld()["issues"]
    assert c.post("/api/materials/1", json={"Code": "a", "Lot": "X"}).is_success
    assert c.post("/api/materials/1", json={"Code": "a", "Lot": "X"}).status_code == 409
    assert not weld()["issues"]
    assert c.post(
        "/api/records/1",
        json=dict(action="status", value="Approved", revisions={"1": 1}, version=2),
    ).is_success
    assert c.post("/api/materials/1", json={"Code": "b", "Lot": "X"}).is_success
    assert weld()["status"] == "Requires revision" and len(weld()["candidates"]) == 2
    assert c.post(
        "/api/records/1",
        json=dict(action="select", value="2", revisions={"1": 3}, version=2),
    ).is_success
    assert not weld()["issues"] and weld()["selected"] == 2


def test_reference_reporting_and_permissions(api):
    c = api
    fields = [
        dict(id="f1", label="Code", key=True),
        dict(id="f2", label="Zone"),
        dict(id="f3", label="Units", type="Number"),
    ]
    payload = dict(name="Lots", fields=fields, scope=1)
    assert c.post("/api/datasets", json=payload).json() == 1
    xlsx = write(
        ["Code", "Zone", "Units"], [["01", "A", "2"], ["02", "A", "4"], ["03", "B", ""]]
    )

    def send(confirm):
        return c.post(
            "/api/references/import?kind=reference&dataset=1&confirm=" + confirm,
            files={"file": ("sample.xlsx", xlsx)},
        )

    assert send("false").json()["valid"] == 3
    assert send("true").json() == 1
    assert send("true").status_code == 422
    spec = dict(source=1, group="f2", operation="Average", measure="f3")
    assert c.post("/api/report", json=spec).json()["rows"] == [["A", 3.0], ["B", None]]
    assert (
        c.post("/api/report", json={**spec, "operation": "Sum"}).json()["rows"][0][1]
        == 6
    )
    assert (
        c.post("/api/report", json={**spec, "operation": "Distinct"}).json()["rows"][1][
            1
        ]
        == 0
    )
    assert c.post("/api/report", json={"source": 1, "q": "02"}).json()["total"] == 1
    result = c.post(
        "/api/report",
        json={"source": 1, "field": "f2", "equals": "A", "page": 1, "size": 1},
    ).json()
    assert result["total"] == 2 and result["rows"][0][0] == "02"
    fields[1]["label"] = "Area"
    assert c.post("/api/datasets/1/fields?version=1", json=payload).is_success
    assert read(c.post("/api/report?format=xlsx", json=spec).content)["names"] == [
        "Area",
        "Average",
    ]
    edit = dict(id=1, revision=1, version=2, data={"f1": "01", "f2": "B", "f3": "10"})
    assert c.post("/api/datasets/1/row", json=edit).is_success
    assert c.post("/api/datasets/1/row", json=edit).status_code == 409
    assert (
        c.get("/api/datasets/1/history/1").json()[0]["changes"]["before"]["f2"] == "A"
    )
    login = dict(name="Scope", scope=[2], password=secrets.token_hex(20))
    c.post("/api/users", json=login)
    c.post("/api/login", json=login)
    assert c.post("/api/report", json=spec).status_code == 403
    assert c.post("/api/report?format=csv", json={}).status_code == 403
    assert not c.get("/api/state").json()["datasets"]


def test_independent_links_and_reconciliation(api):
    import json

    c = api
    assert c.post(
        "/api/config/1?version=1", json={"weld": [dict(name="ID", key=True)]}
    ).is_success
    xlsx = write(["ID"], [["01"], ["02"]])
    res = c.post(
        "/api/import/1?sheet=Sheet",
        files={"file": ("test.xlsx", xlsx)},
        data={"options": json.dumps({"mapping": {"ID": "ID"}})},
    )
    assert res.is_success and c.post("/api/review/1", json=[2, 3]).is_success
    for i, kind in enumerate(["material", "iso"], 1):
        assert (
            c.post(
                "/api/datasets",
                json={
                    "name": kind,
                    "fields": [dict(id="f1", label="ID")],
                    "kind": kind,
                },
            ).json()
            == i
        )
    for i in [1, 1, 2]:
        assert c.post(
            f"/api/datasets/{i}/row", json={"data": {"f1": "01"}, "version": 1}
        ).is_success
    links = dict(
        versions={"material_from": 1, "material_to": 1, "iso": 1},
        material_from=1,
        material_to=2,
        iso=3,
        revision=1,
        category="Branched",
    )
    assert c.post("/api/links/1", json={**links, "iso": 1}).status_code == 422
    assert c.post("/api/links/1", json=links).is_success
    assert c.post("/api/links/1", json=links).status_code == 409
    assert c.post(
        "/api/datasets/1/row",
        json={"id": 2, "revision": 1, "data": {"f1": "03"}, "version": 1},
    ).is_success
    r = next(x for x in c.get("/api/state").json()["records"] if x["id"] == 1)
    assert r["context"]["links"]["material_to"]["data"]["f1"] == "01"
    assert r["context"]["links"]["material_from"]["id"] == 1
    assert (
        c.post("/api/links/1", json={**links, "revision": r["revision"]}).status_code
        == 409
    )
    spec = {
        "left": {},
        "right": {"source": 1},
        "keys": [["ID", "f1"]],
        "compare": [["ID", "f1"]],
    }
    assert [r["state"] for r in c.post("/api/compare", json=spec).json()["items"]] == [
        "Unchanged",
        "Not found in selected source",
    ]
    assert expression('SIZE("1 1/2") == SIZE("1.5")', {}, set())


def test_snapshot_paging_and_navigation(api):
    c = api
    xlsx = write(["Code", "Group"], [[f"{i:05}", str(i % 10)] for i in range(10000)])
    res = c.post(
        "/api/references/import?kind=history&name=Sample&description=Test&report_date=2026-01-01&confirm=true",
        files={"file": ("fixture.xlsx", xlsx)},
    )
    assert res.is_success, res.text
    assert (
        c.post(
            "/api/datasets/1/row", json=dict(version=1, data={"f1": "x"})
        ).status_code
        == 422
    )
    assert (
        c.post("/api/report", json=dict(source=1, page=199, size=50)).json()["rows"][
            -1
        ][0]
        == "09999"
    )
    assert c.post("/api/report", json=dict(source=1, group="f2")).json()["rows"] == [
        [str(i), 1000] for i in range(10)
    ]
    layout = dict(
        kind="navigation",
        name="Shared",
        shared=True,
        body={"items": [dict(id=2, title="Weld registry", icon=1)]},
    )
    assert c.post("/api/designs", json=layout).is_success
    assert c.get("/api/state").json()["designs"][0]["body"] == layout["body"]


@pytest.mark.parametrize(
    "root,cap,when,first,second,completed,blocked",
    [
        ("A", "B", "2026-12-01", "A", "B", True, False),
        ("A", "", "2026-12-01", "A", "A", True, False),
        ("", "B", "2026-12-01", "B", "B", True, False),
        ("", "", "", "", "", False, False),
        ("", "", "2026-12-01", "", "", True, True),
        ("A", "", "", "A", "A", None, True),
        ("", "B", "", "B", "B", None, True),
    ],
)
def test_welding(root, cap, when, first, second, completed, blocked):
    from policy import UNUSED, install
    from rules import process

    for name in ["F02B03", "F02B04"]:
        cfg = install({}, name)
        raw = {
            "Welder 1": root,
            "Welder 2": cap,
            "Date": when,
            "Comments": "original",
            **{h: "internal" for h in UNUSED},
        }
        result = process(cfg, "weld", raw)
        out = result["upload"]
        assert len(out) == 49 and len(cfg["policy"]["applicable"]) == 35
        assert result["complete"] is completed
        assert any(i[0] == "Error" for i in result["issues"]) == blocked
        assert all(out[h] == "" for h in UNUSED)
        assert (out["Welder 1"], out["Welder 2"], out["Date"]) == (first, second, when)
        assert out["Status"] == "Accepted" and out["Visual"] == (
            "Y" if completed else ""
        )
        assert out["Comments"] == ("original" if name == "F02B03" else "")
        assert (raw["Welder 1"], raw["Welder 2"]) == (root, cap)


def test_provisional_review(api):
    import json

    from policy import HEADINGS

    def stage(cap, package=1):
        raw = {
            "ISO": "old",
            "Corrected": "ISO1",
            "Sheet": "01",
            "Number": "03",
            "Cap": cap,
            "When": "2026-12-01",
            "Extra": "retained",
            "Weld Unique Id": "external",
        }
        options = dict(
            mapping={
                "Isometric No.": "Corrected",
                "Source ISO": "ISO",
                "Weld No.": "Number",
                "Sheet No.": "Sheet",
                "Welder 2": "Cap",
                "Date": "When",
                "Weld Unique Id": "Weld Unique Id",
            },
            transforms={"Comments": "expression"},
            args={"Comments": 'CONCAT(FIELD("ISO"),"-",FIELD("Sheet"))'},
        )
        r = api.post(
            f"/api/import/{package}?sheet=Sheet",
            files={"file": ("weekly.xlsx", write(list(raw), [list(raw.values())]))},
            data={"options": json.dumps(options)},
        )
        assert r.is_success, r.text
        return r.json()["rows"][0]

    first = stage("B")
    assert first["raw"]["Extra"] == "retained" and first["after"]["Source ISO"] == "old"
    assert first["upload"]["Comments"] == "old-01" and first["status"] == "Draft"
    stage("C")
    assert api.post("/api/review/1", json=[2]).is_success
    assert api.post("/api/review/2", json=[2]).status_code == 409

    def op(rev, action, value=""):
        return api.post(
            "/api/records/1",
            json=dict(revisions={"1": rev}, version=1, action=action, value=value),
        )

    assert op(1, "status", "Approved").is_success
    assert op(2, "eida").is_success
    assert api.get("/api/state").json()["records"][0]["status"] == "Exported"
    assert op(3, "status", "Uploaded to EIDA").is_success
    conflict = stage("C")
    assert conflict["error"] and conflict["matches"][0]["id"] == 1
    assert not api.post("/api/review/3", json=[2]).is_success
    resolved = api.post("/api/resolve/3?line=2&target=1").json()
    assert resolved["rows"][0]["status"] == "Requires revision"
    assert api.post("/api/review/3?version=2", json=[2]).is_success
    stored = api.get("/api/state").json()["records"][0]
    assert (
        stored["submitted"]
        and stored["data"]["Welder 1"] == "C"
        and stored["source"]["Welder 1"] == ""
    )
    snapshot = read(api.get("/api/download/export/1").content)
    assert snapshot["names"] == HEADINGS
    data = snapshot["rows"][0][1]
    assert (
        data["Welder 1"] == "B"
        and data["Weld Unique Id"] == ""
        and data["Status"] == "Accepted"
    )
    other = stage("C", 2)
    assert other["outside"] and not other["matches"] and other["error"]
    assert not api.post("/api/resolve/4?line=2&target=1").is_success
    assert api.post("/api/resolve/4?line=2&target=0").is_success
    assert api.post("/api/review/4?version=2", json=[2]).is_success
    assert len(api.get("/api/state").json()["records"]) == 2


def test_duplicate_decisions_and_date_correction(api):
    import json

    fields = ["Isometric No.", "Sheet No.", "Weld No.", "Date"]
    row = ["T", "01", "03", "2026-12-01"]
    result = api.post(
        "/api/import/1?sheet=Sheet",
        files={"file": ("test.xlsx", write(fields, [row, row]))},
        data={"options": json.dumps({"mapping": {f: f for f in fields}})},
    ).json()
    assert all(x["error"] == "Duplicate provisional key" for x in result["rows"])
    assert api.post("/api/resolve/1?line=2&target=0").is_success
    assert api.post("/api/review/1", json=[2]).status_code == 409
    assert api.post("/api/review/1?version=2", json=[2]).is_success
    record = api.get("/api/state").json()["records"][0]
    assert record["complete"] and record["upload"]["Visual"] == "Y" and record["issues"]
    assert api.post(
        "/api/records/1",
        json={
            "action": "edit",
            "changes": {"1": {"Date": ""}},
            "reason": "Verified the date was entered in error",
            "revisions": {"1": 1},
            "version": 1,
        },
    ).is_success
    record = api.get("/api/state").json()["records"][0]
    assert (
        record["complete"] is False
        and record["upload"]["Visual"] == ""
        and not record["issues"]
    )
    assert api.get("/api/batch/1").json()["rows"][0]["raw"]["Date"] == row[-1]


def test_transformations():
    from policy import transform

    source = {
        "Text": "aa/bb",
        "Date": "30-11-2026",
        "Size": "1 1/2",
        "Quantity": "003",
        "Code": "A",
    }
    ops = {
        "Text": "expression",
        "Date": "date",
        "Size": "size",
        "Quantity": "number",
        "Code": "lookup",
        "Blank": "blank",
        "New": "fixed",
    }
    args = {
        "Text": 'IF(BLANK(FIELD("Text")), "", PART(FIELD("Text"), "/", 2))',
        "Date": "%d-%m-%Y",
        "New": "X",
        "Code": "source",
    }
    result = transform(
        source,
        {k: k for k in source},
        ops,
        args,
        [{"name": k} for k in ops],
        lambda a, v: a + v,
    )
    assert result == {
        "Text": "bb",
        "Date": "2026-11-30",
        "Size": "1.5",
        "Quantity": "3",
        "Code": "sourceA",
        "Blank": "",
        "New": "X",
    }
    assert source["Quantity"] == "003"
