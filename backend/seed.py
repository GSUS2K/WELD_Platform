from db import Package, Project, Record
from policy import install
from register import log
from rules import ColumnSpec, Config, identity, statuses


def setup(s, u, demo, processing=False):
    project = Project(name="Synthetic • North Terminal" if demo else "Local project")
    s.add(project)
    s.flush()
    for offset, name in enumerate(["F02B03", "F02B04"]):
        cfg = Config()
        if demo:
            cfg.weld = [
                ColumnSpec(name=n, key=i == 0, required=i < 2)
                for i, n in enumerate(
                    ["Weld ID", "Line number", "Joint", "Heat number", "Completed"]
                )
            ]
            cfg.material = [
                ColumnSpec(name="Heat number", key=True),
                ColumnSpec(name="Description"),
            ]
            cfg.completion = "Completed"
            cfg.match = [["Heat number", "Heat number"]]
        p = Package(
            project=project.id,
            name=name,
            config=cfg.model_dump() if demo else install({}, name),
        )
        s.add(p)
        s.flush()
        if processing and not demo:
            from db import Dataset
            from processing import configure, provision

            provision(s, p)
            settings = configure(p.config, p.name)
            settings["processing"]["checks"]["iso"] = (
                s.query(Dataset).filter_by(kind="iso", scope=p.id).one().id
            )
            p.config = settings
            s.flush()
        log(s, u, "Package created", p, after=p.config)
        if not demo:
            continue
        for i in range(12):
            data = {"Heat number": f"H-{310 + i}", "Description": f"Sample lot {i + 1}"}
            s.add(
                Record(
                    package=p.id,
                    kind="material",
                    data=data,
                    identity=identity(p.config["material"], data),
                    submitted=False,
                    status="Draft",
                )
            )
        for i in range(84 + offset * 38):
            data = {
                "Weld ID": f"W-{i + 1:04}",
                "Line number": f"LN-{410 + i // 6}",
                "Joint": f"J-{i % 6 + 1:02}",
                "Heat number": f"H-{310 + i % 14}",
                "Completed": f"2026-12-{i % 18 + 1:02}" if i % 5 else "",
            }
            r = Record(
                package=p.id,
                kind="weld",
                identity=identity(p.config["weld"], data),
                data=data,
                status=statuses[i % 9],
                submitted=i % 9 >= 5,
            )
            s.add(r)
            s.flush()
        log(s, u, "Synthetic records added", p, count=84 + offset * 38)
