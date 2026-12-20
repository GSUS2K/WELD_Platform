import secrets

import pytest
from fastapi.testclient import TestClient
from main import app, db
from rules import expression
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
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
    import db
    import sqlalchemy as sa
    from alembic import command
    from alembic.config import Config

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
