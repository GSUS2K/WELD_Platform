import json
from io import BytesIO
from zipfile import ZipFile

from openpyxl import Workbook, load_workbook
from test_flow import api as api
from workbooks import read, write
from policy import HEADINGS


def test_cached_and_missing_results(api):
    book = Workbook()
    book.active.append(["Code", "Code", None, "Unused"])
    book.active.append(["001", "=1+1", "ABC", "=2+2"])
    original, out = BytesIO(), BytesIO()
    book.save(original)
    with ZipFile(original) as src, ZipFile(out, "w") as dst:
        for name in src.namelist():
            raw = src.read(name)
            if name.endswith("sheet1.xml"):
                raw = (
                    raw.replace(b"<v />", b"<v></v>")
                    .replace(b"<v/>", b"<v></v>")
                    .replace(b"<f>1+1</f><v></v>", b"<f>1+1</f><v>2</v>")
                )
            dst.writestr(name, raw)
    preview = read(out.getvalue())
    assert preview["names"] == ["[A] Code", "[B] Code", "[C] Untitled", "Unused"]
    assert preview["rows"][0][1]["[B] Code"] == "2"
    assert preview["unavailable"] == {2: ["Unused"]}
    cfg = {"weld": [{"name": "ID", "key": True}, {"name": "Result"}]}
    assert api.post("/api/config/1?version=1", json=cfg).is_success
    for col in ("[B] Code", "Unused"):
        response = api.post(
            "/api/import/1?sheet=Sheet",
            files={"file": ("test.xlsm", out.getvalue())},
            data={
                "options": json.dumps({"mapping": {"ID": "[A] Code", "Result": col}})
            },
        )
        row = response.json()["rows"][0]
        assert row["after"]["ID"] == "001"
        assert bool(row["error"]) == (col == "Unused")


def test_archive(api):
    values = {
        "Isometric No.": "D",
        "Sheet No.": "01",
        "Weld No.": "SW01",
        "Material Desc (From)": "OLD",
        "Pipe Size": "002",
        "Date": "2024-02-29",
        "X-Ray": "old report",
    }
    options = dict(
        mapping={k: k for k in values},
        mode="add",
        archive=True,
        reason="verified backup",
        initial="Uploaded to EIDA",
    )

    def stage():
        response = api.post(
            "/api/import/1?sheet=Sheet",
            files={
                "file": ("history.xlsx", write(list(values), [list(values.values())]))
            },
            data={"options": json.dumps(options)},
        )
        assert response.is_success, response.text
        return response.json()["rows"][0]

    assert not stage()["error"]
    assert api.post("/api/review/1", json=[2]).is_success
    assert stage()["error"]
    assert api.post("/api/resolve/2?line=2&target=1").status_code == 422
    cfg = api.get("/api/processing/1").json()
    assert api.post("/api/config/1?version=1", json=cfg).is_success

    def record():
        return api.get("/api/state").json()["records"][0]

    assert record()["data"] == values and record()["context"]["archived"]
    op = dict(revisions={"1": 1}, version=2)
    assert (
        api.post(
            "/api/records/1",
            json=dict(**op, action="edit", changes={"1": {"Pipe Size": "3"}}),
        ).status_code
        == 422
    )
    assert api.post(
        "/api/records/1", json=dict(**op, action="reprocess", reason="correct size")
    ).is_success
    assert record()["status"] == "Requires revision" and record()["revision"] == 2
    events = api.get("/api/state").json()["events"]
    assert (
        next(e for e in events if e["action"] == "Import approved")["changes"][
            "submittedSnapshot"
        ]
        == values
    )


def test_excel_types():
    values = {"Sheet No.": "001", "Date": "2024-02-29", "Heat No (From)": "00017"}
    data = write(HEADINGS, [[values.get(h, "") for h in HEADINGS]], eida=True)
    ws = load_workbook(BytesIO(data)).active
    assert ws.max_column == 49 and ws["Q2"].data_type == "d"
    assert ws["C2"].value == "001" and ws["W2"].value == "00017"
    assert read(data)["rows"][0][1]["Date"] == "2024-02-29"


def test_sheet_identity_and_output():
    from policy import install, projection, business_key

    cfg = install({}, "F02B03")
    for text, expected in [
        ("1 of 3", "1/3"),
        ("01 OF 3", "01/3"),
        ("1/3", "1/3"),
        ("A of B", "A of B"),
    ]:
        row = {"Isometric No.": "A", "Sheet No.": text, "Weld No.": "B"}
        assert business_key(cfg["policy"], row) == ("A", expected, "B")
        assert projection(cfg, row, False)["Sheet No."] == expected
        assert row["Sheet No."] == text
    cfg["policy"]["normalizeSheet"] = False
    assert business_key(cfg["policy"], {**row, "Sheet No.": "1 OF 3"})[1] == "1 OF 3"


def test_profile_copy_publish_and_restore(api):
    cfg = api.get("/api/processing/1").json()
    cfg["processing"]["priorities"] = ["A", "B"]
    assert api.post("/api/config/1?version=1", json=cfg).is_success
    pid = api.post(
        "/api/create", json={"name": "Separate workflow", "copy": 1, "project": 1}
    ).json()

    def current(id):
        return next(
            p for p in api.get("/api/state").json()["packages"] if p["id"] == id
        )

    duplicate = current(pid)
    assert duplicate["config"]["processing"]["priorities"] == ["A", "B"]
    duplicate["config"]["processing"]["priorities"] = ["B", "A"]
    url = f"/api/config/{pid}?version=1"
    assert api.post(url, json=duplicate["config"]).is_success
    assert current(1)["config"]["processing"]["priorities"] == ["A", "B"]
    assert api.post(url, json=cfg).status_code == 409
    assert api.post(f"/api/config/{pid}?version=2", json=cfg).is_success
    assert current(pid)["version"] == 3
