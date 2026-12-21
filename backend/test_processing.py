import json
from collections import defaultdict

import pytest
from test_flow import api as api

from policy import install
from processing import apply, configure
from register import blocked
from rules import process
from workbooks import read, write


@pytest.fixture(autouse=True)
def synthetic_settings(monkeypatch):
    import processing

    def sample(name):
        code = "SECOND" if name == "F02B04" else name
        return dict(
            priorities=["ALPHA", "BETA"],
            restrictions={"AREA2": ["BETA"]} if name == "F02B04" else {},
            requireLocation=name == "F02B04",
            reports={
                k: dict(
                    source="RT-S-" if k == "RT" else "",
                    prefix="TEST/" + k + "/{year}/BETA/" + code + "/S-",
                    field=v,
                )
                for k, v in processing.METHODS.items()
            },
        )

    monkeypatch.setattr(processing, "site_defaults", sample)


def fixture(name="F02B03", **changes):
    cfg = configure(install({}, name), name)
    raw = {
        "Isometric No.": "D1",
        "Weld No.": "SW01",
        "Sheet No.": "1",
        "Pipe Size": "2",
        "From fitting": "PIPE",
        "To fitting": "OLET",
        "Incoming joint": "BUTT",
        "Location": "AREA1",
        "Spec.": "A",
        "Heat No (From)": "H1",
        "Heat No (To)": "H2",
        "Date": "2026-10-01",
        "Welder 1": "w",
        **changes,
    }
    refs = {k: defaultdict(list) for k in ["overall", "package", "ndt"]}

    def add(id, side="from", issuer="ALPHA", size="2.00", master="overall", **kw):
        heat = "H1" if side == "from" else "H2"
        item = dict(
            id=id,
            revision=1,
            heat=heat,
            issuer=issuer,
            description="Material " + str(id),
            spec="A",
            fitting="PIPE" if side == "from" else "OLET",
            size=size,
        )
        refs[master][heat].append({**item, **kw})

    def run(ctx=None):
        return apply(cfg, process(cfg, "weld", raw), refs, ctx)

    return cfg["processing"], raw, refs, add, run


@pytest.mark.parametrize(
    "kind,a,b,expected,code",
    [
        ("FILLET", "PIPE", "PIPE", "Branched", "FW"),
        ("FILLET", "PIPE", "OLET", "Branched", "FW"),
        ("FILLET", "OLET", "PIPE", "Unbranched", "FW"),
        ("FILLET", "TEE", "PIPE", "", "FW"),
        ("FILLET", "PIPE", "WELDOLET", "Branched", "FW"),
        ("FILLET", "SOCKOLET", "PIPE", "Unbranched", "FW"),
        ("FILLET", "", "PIPE", "", "FW"),
        ("BRANCH", "", "", "Branched", "FW"),
        ("BUTT", "", "", "Unbranched", "BW"),
        ("SOCKET", "", "", "Unbranched", "FW"),
        ("SW", "", "", "Unbranched", "FW"),
        ("FW", "", "", "", ""),
        ("", "", "", "", ""),
    ],
)
def test_direction(kind, a, b, expected, code):
    c, raw, _, _, run = fixture(
        **{"Incoming joint": kind, "From fitting": a, "To fitting": b}
    )
    r = run()
    assert r["classification"] == expected and r["upload"]["Type"] == code
    assert raw["Incoming joint"] == kind
    if not expected:
        assert r["materialStatus"] == "Not Match" and blocked(r)
    assert run({"category": "Branched"})["classification"] == "Branched"


@pytest.mark.parametrize("name", ["F02B03", "F02B04"])
def test_issuer_choice_and_sources(name):
    c, d, refs, add, run = fixture(name)
    add(1, issuer="OTHER")
    add(2, issuer="BETA")
    add(3)
    add(4, "to")
    assert run()["materialStatus"] == "Selection Required"
    r = run({"links": {"material_from": {"id": 3, "revision": 1}}})
    assert r["materialStatus"] == "Match" and not blocked(r)
    assert [i["id"] for i in r["sides"]["from"]["items"]] == [3, 2, 1]
    assert r["sides"]["from"]["selected"]["id"] == 3
    ctx = {"links": {"material_from": {"id": 2, "revision": 1}}}
    assert run(ctx)["sides"]["from"]["selected"]["id"] == 2
    d["Location"] = "AREA2"
    if name == "F02B04":
        assert (
            run()["sides"]["from"]["selected"]["id"] == 2
            and run()["sides"]["to"]["reason"] == "issuer"
        )
        add(5, "to", "BETA")
        d["Location"] = ""
        assert run()["sides"]["from"]["reason"] == "location"
        d["Location"] = "AREA2"
    c["source"] = "Package"
    assert run()["materialStatus"] == "Both Sides Issue"
    add(6, issuer="ALPHA")
    c["fallback"] = True
    if name == "F02B04":
        assert run()["sides"]["from"]["selected"]["issuer"] == "BETA"
    else:
        assert run()["sides"]["from"]["reason"] == "choose"
    add(7, issuer="BETA", master="package")
    assert run()["sides"]["from"]["selected"]["id"] == 7
    assert run(ctx)["sides"]["from"]["reason"] == "invalid"


@pytest.mark.parametrize("header", ["2", "6"])
def test_branch(header):
    c, d, refs, add, run = fixture(**{"Incoming joint": "BRANCH"})
    add(1, size=header)
    assert run()["materialStatus"] == "To Issue"
    add(2, "to", size=header + ".00")
    assert run()["materialStatus"] == "Match"
    assert run()["upload"]["Pipe Size"] == header and d["Pipe Size"] == "2"
    add(3, size="8", issuer="BETA")
    r = run()
    assert (
        r["sides"]["from"]["largest"] == 8
        and r["materialStatus"] == "Selection Required"
        and not r["headerSize"]
    )
    assert (
        run({"links": {"material_from": {"id": 1, "revision": 1}}})["materialStatus"]
        == "Match"
    )


def test_defaults_and_severity():
    c, d, _, add, run = fixture()
    assert blocked(run()) and run()["materialStatus"] == "Both Sides Issue"
    c["severity"]["unknown"] = "Warning"
    assert not blocked(run())
    for number, expected in [
        ("SW01", "N"),
        ("AB1Z", "Y"),
        ("SW01A", "Y"),
        ("RT22AA", ""),
        ("1", ""),
    ]:
        d["Weld No."] = number
        assert run()["upload"]["Additional Weld"] == expected
    d["Weld No."] = "ABC2"
    for date in ["2026-10-01", "2026-10-02", ""]:
        d["Date"] = date
        if not date:
            d["Welder 1"] = ""
        out = run()["upload"]
        assert [
            out[k]
            for k in [
                "Print",
                "Validated",
                "Comments",
                "Discipline",
                "Weld Type",
                "Status",
            ]
        ] == ["Y", "N", "F02B03", "Piping", "Schedule", "Accepted"]
        assert out["QCR Date"] == out["QAR Date"] == date
        assert out["QCR"] == out["QAR N/A"] == ("Y" if date else "")
        assert out["QCR A/R"] == out["QAR A/R"] == ("A" if date else "")
    assert not blocked(run()) and run()["materialStatus"] != "Match"
    assert fixture("F02B04")[-1]()["upload"]["Comments"] == ""


def test_ndt():
    c, d, refs, _, run = fixture("F02B04")
    assert not run()["upload"]["X-Ray"]
    d["X-Ray"] = "RT-S-084"
    d["MPi"] = "MT-S-11"
    r = run()
    assert (
        r["ndt"]["RT"]["suggested"] == "TEST/RT/26/BETA/SECOND/S-084"
        and not r["upload"]["X-Ray"]
    )
    assert not r["ndt"]["MT"]["suggested"]
    refs["ndt"]["RT", "RT-S-084"].append({"value": "confirmed"})
    assert run()["upload"]["X-Ray"] == "confirmed"
    d["X-Ray"] = "RT-S-084;RT-S-086"
    assert not run()["upload"]["X-Ray"]
    assert (
        run({"reports": {"RT": {"number": "RT-S-084", "original": d["X-Ray"]}}})[
            "upload"
        ]["X-Ray"]
        == "confirmed"
    )


def test_configured_workflow(api):
    cfg = api.get("/api/processing/1").json()
    r = api.post("/api/config/1?version=1", json=cfg)
    assert r.is_success, r.text
    datasets = {
        d["details"]["role"]: d for d in api.get("/api/state").json()["datasets"]
    }
    master = datasets["overall"]["id"]
    for role, v in [("spec", "A"), ("wps", "P1"), ("welder", "w")]:
        assert api.post(
            "/api/datasets/" + str(datasets[role]["id"]) + "/row",
            json={"version": 1, "data": {"f1": v}},
        ).is_success
    ds = datasets["iso"]
    assert api.post(
        "/api/datasets/" + str(ds["id"]) + "/row",
        json={"version": 1, "data": {"f1": "source", "f2": "D1"}},
    ).is_success
    cfg["processing"]["checks"]["iso"] = ds["id"]
    assert api.post("/api/config/1?version=2", json=cfg).is_success
    _, d, _, _, _ = fixture(
        **{"X-Ray": "RT-S-084", "WPS": "P1", "Source ISO": "source"}
    )
    stage = api.post(
        "/api/import/1?sheet=Sheet",
        files={"file": ("test.xlsx", write(list(d), [list(d.values())]))},
        data={"options": json.dumps({"mapping": {k: k for k in d}})},
    )
    assert stage.is_success, stage.text
    assert api.post("/api/review/1", json=[2]).is_success

    def weld():
        return api.get("/api/state").json()["records"][0]

    assert weld()["materialStatus"] == "Both Sides Issue"

    def bulk(body, options):
        return api.post(
            f"/api/references/import?kind=material&dataset={master}&" + options,
            files={"file": ("rows.csv", body)},
        )

    csv = "Heat No,Pipe Spec.,Size,Type,Material Description,Entity\nH1,A,2,PIPE,Tube,ALPHA\nH2,A,2,OLET,Outlet,BETA"
    assert bulk(csv, "confirm=true").is_success
    assert weld()["materialStatus"] == "Match"
    value = weld()["ndt"]["RT"]["suggested"]
    assert value == "TEST/RT/26/BETA/F02B03/S-084"
    result = api.post(
        "/api/reports/confirm/1",
        json={
            "revision": weld()["revision"],
            "method": "RT",
            "number": "RT-S-084",
            "value": value,
            "reuse": True,
        },
    )
    assert result.is_success, result.text
    assert weld()["upload"]["X-Ray"] == value and not blocked(weld())

    def op(action):
        return api.post(
            "/api/records/1",
            json={
                "revisions": {"1": weld()["revision"]},
                "version": 3,
                "action": action,
                "value": "Approved",
            },
        )

    assert op("status").is_success and op("eida").is_success
    change = "Heat No\tSize\nH1\t4"

    def paste(args=""):
        return api.post(
            f"/api/references/import?kind=material&dataset={master}&mode=update&keys=f1"
            + args,
            files={"file": ("paste.tsv", change)},
        )

    token = paste().json()["token"]
    assert paste("&confirm=true&token=" + token).is_success
    assert paste("&confirm=true&token=" + token).status_code == 409
    assert (
        weld()["status"] == "Requires revision"
        and weld()["materialStatus"] == "From Issue"
    )
    assert (
        read(api.get("/api/download/export/1").content)["rows"][0][1][
            "Material Desc (From)"
        ]
        == "Tube"
    )
    assert api.post(
        "/api/waiver/1",
        json={"revision": weld()["revision"], "reason": "Reviewed separately"},
    ).is_success
    assert not blocked(weld()) and weld()["materialStatus"] == "From Issue"


def test_drawing_and_alias_precedence():
    c, data, refs, add, run = fixture(
        **{
            "Source ISO": "ORIGINAL",
            "Isometric No.": "",
            "Rev. No.": "003",
            "Shop / Field": "FIELD",
            "Spec.": "ALIAS",
            "WPS": "P",
        }
    )
    refs["checks"] = {
        "drawing": {"ORIGINAL": ["DRAW"]},
        "report": {"date": "2026-01-01", "scope": "test"},
        "iso": {"ORIGINAL": ["CORR"]},
        "spec": {"ALIAS": ["A"]},
        "wps": {"P": ["P"]},
        "welder": {"w": ["w"]},
    }
    add(1)
    add(2, "to")
    r = run()
    assert not blocked(r) and r["drawing"]["method"] == "drawing"
    assert [
        r["upload"][k] for k in ["Isometric No.", "Spec.", "Rev. No.", "Shop / Field"]
    ] == ["DRAW", "A", "3", "Field"]
    assert data["Spec."] == "ALIAS"
    refs["checks"]["drawing"]["ORIGINAL"].append("Other")
    assert blocked(run()) and not run()["drawing"]["identifier"]
    refs["checks"]["drawing"].clear()
    assert run()["upload"]["Isometric No."] == "CORR"
    refs["checks"]["spec"]["ALIAS"].append("B")
    assert blocked(run()) and run()["upload"]["Spec."] == "ALIAS"
    data["WPS"] = "unknown"
    assert any("WPS" in m for level, m in run()["issues"])


def test_combined_export_and_confirmation(api):
    for pid in (1, 2):
        cfg = api.get(f"/api/processing/{pid}").json()
        assert api.post(f"/api/config/{pid}?version=1", json=cfg).is_success
    datasets = api.get("/api/state").json()["datasets"]
    for ds in datasets:
        role = ds["details"]["role"]
        if role not in ("spec", "wps", "iso"):
            continue
        values = (
            {"f1": "A"}
            if role == "spec"
            else {"f1": "P"}
            if role == "wps"
            else {"f1": "raw", "f2": "D"}
        )
        assert api.post(
            f"/api/datasets/{ds['id']}/row", json={"version": 1, "data": values}
        ).is_success
    for pid in (1, 2):
        cfg = api.get("/api/state").json()["packages"][pid - 1]["config"]
        cfg["processing"]["checks"]["iso"] = next(
            d["id"] for d in datasets if d["kind"] == "iso" and d["scope"] == pid
        )
        assert api.post(f"/api/config/{pid}?version=2", json=cfg).is_success
        row = {
            "Source ISO": "raw",
            "Spec.": "A",
            "WPS": "P",
            "Weld No.": "AB0" + str(pid) + "X",
            "Sheet No.": "01",
            "Incoming joint": "BRANCH" if pid == 1 else "BUTT",
            "Location": "AREA2",
        }
        res = api.post(
            f"/api/import/{pid}?sheet=Sheet",
            files={"file": ("weekly.xlsx", write(list(row), [list(row.values())]))},
            data={"options": json.dumps({"mapping": {k: k for k in row}})},
        )
        assert res.is_success, res.text
        assert res.json()["rows"][0]["after"]["Isometric No."] == "D"
        assert api.post(f"/api/review/{pid}", json=[2]).is_success
        assert api.post(
            f"/api/records/{pid}",
            json={
                "action": "status",
                "value": "Approved",
                "revisions": {str(pid): 1},
                "version": 3,
            },
        ).is_success
    body = dict(versions={"1": 3, "2": 3}, revisions={"1": 2, "2": 2})
    preview = api.post("/api/dispatch", json=body).json()
    assert not any(x["errors"] for x in preview)
    assert api.post("/api/dispatch", json={**body, "include": [1, 2]}).json() == 1
    workbook = read(api.get("/api/download/export/1").content)
    assert len(workbook["names"]) == 49
    assert [row["Comments"] for i, row in workbook["rows"]] == ["F02B03", ""]
    assert [row["Type"] for i, row in workbook["rows"]] == ["FW", "BW"]
    assert all(
        x["status"] == "Exported" for x in api.get("/api/state").json()["records"]
    )
    confirm = dict(
        ids=[1], submitted="2025-01-02", method="Manual", reference="upload ticket"
    )
    assert api.post("/api/submission/1", json=confirm).is_success
    ref = api.post(
        "/api/references/import?kind=history&name=Test&description=scope&report_date=2025-01-02&confirm=true",
        files={
            "file": (
                "report.xlsx",
                write(["ISO", "Sheet", "Weld"], [["D", "01", "AB02X"]]),
            )
        },
    )
    confirm.update(
        ids=[2],
        method="Report",
        dataset=ref.json(),
        keys={"Isometric No.": "f1", "Sheet No.": "f2", "Weld No.": "f3"},
    )
    conflict = api.post(
        "/api/references/import?kind=history&name=Conflict&description=scope&report_date=2025-01-02&confirm=true",
        files={
            "file": (
                "conflict.xlsx",
                write(["ISO", "Sheet", "Weld", "WPS"], [["D", "01", "AB02X", "wrong"]]),
            )
        },
    )
    assert conflict.is_success
    rejected = api.post(
        "/api/submission/1", json={**confirm, "dataset": conflict.json()}
    )
    assert rejected.status_code == 422 and "WPS" in rejected.text
    assert api.post("/api/submission/1", json=confirm).is_success
    body["revisions"] = {"1": 4, "2": 4}
    assert all(x["errors"] for x in api.post("/api/dispatch", json=body).json())
    assert (
        api.post(
            "/api/dispatch", json={**body, "repeat": True, "include": [1, 2]}
        ).json()
        == 2
    )
    assert all(
        x["status"] == "Uploaded to EIDA"
        for x in api.get("/api/state").json()["records"]
    )


def test_master_relationships_and_alias_import(api):
    a = api.post(
        "/api/datasets",
        json={"name": "Parent", "fields": [{"id": "f1", "label": "Code", "key": True}]},
    ).json()
    assert api.post(
        f"/api/datasets/{a}/row", json={"version": 1, "data": {"f1": "test"}}
    ).is_success
    b = api.post(
        "/api/datasets",
        json={
            "name": "Child",
            "fields": [
                {
                    "id": "f1",
                    "label": "Linked",
                    "aliases": ["Parent ID"],
                    "reference": a,
                }
            ],
        },
    ).json()
    assert (
        api.post(
            f"/api/datasets/{b}/row", json={"version": 1, "data": {"f1": "9999"}}
        ).status_code
        == 422
    )
    res = api.post(
        f"/api/references/import?kind=reference&dataset={b}&confirm=true",
        files={"file": ("test.csv", "Parent ID\n1")},
    )
    assert res.is_success, res.text


def test_repair_fields_and_sizes():
    c, d, refs, add, run = fixture(
        **{"X-Ray": "RT-S-010", "RT repair report": "RT-S-011", "Pipe Size": "1 1/2"}
    )
    add(1, size="1.500", issuer="OTHER")
    add(2, "to", size="1-1/2")
    r = run()
    assert r["materialStatus"] == "Match"
    assert (
        r["ndt"]["RT"]["numbers"] == ["RT-S-010", "RT-S-011"]
        and not r["upload"]["X-Ray"]
    )
    d["Spec."] = "other"
    assert run()["sides"]["from"]["reason"] == "spec"
    d["Spec."] = "A"
    d["From fitting"] = "TUBE"
    assert run()["sides"]["from"]["reason"] == "fitting"
    c["aliases"]["TUBE"] = "PIPE"
    assert run()["materialStatus"] == "Match"
    d["Pipe Size"] = "2"
    assert run()["sides"]["from"]["reason"] == "size"


@pytest.mark.parametrize("package", ["F02B03", "F02B04"])
def test_directional_branch_confirmation(package):
    c, d, refs, add, run = fixture(package, **{"Incoming joint": "FILLET"})
    add(1, size="6")
    add(2, size="6", issuer="BETA")
    add(3, "to", size="2")
    assert run()["sides"]["from"]["reason"] == "choose" and not run()["headerSize"]
    ctx = {"links": {"material_from": {"id": 1, "revision": 1}}}
    assert run(ctx)["sides"]["to"]["createRequired"]
    add(4, "to", size="6")
    assert run(ctx)["sides"]["to"]["selected"]["id"] == 4
    assert run(ctx)["originalSize"] == "2"
    d["Date"] = "2025-02-29"
    assert blocked(run(ctx))
    d["Date"] = d["Welder 1"] = ""
    c["unweldedSeverity"]["choose"] = "Warning"
    assert ["Warning", "From · " + c["messages"]["choose"]] in run()["issues"]
