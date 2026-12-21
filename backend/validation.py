from db import Record
from register import evaluate, image, log


def assessment(s, p):
    records = s.query(Record).filter_by(package=p.id).all()
    materials = [r for r in records if r.kind == "material"]
    return {r.id: evaluate(p, r, materials) for r in records if r.kind == "weld"}


def revalidate(s, u, p, previous):
    current = assessment(s, p)
    for key, old in previous.items():
        new = current[key]
        if new == old:
            continue
        r = s.get(Record, key)
        significant = any(
            old.get(k) != new.get(k)
            for k in ("data", "selected", "issues", "complete", "upload")
        )
        if new.get("sides"):
            significant = significant or any(
                old.get("sides", {}).get(side, {}).get("selected")
                != new["sides"][side]["selected"]
                for side in new["sides"]
            )
            if significant:
                if r.context and "waiver" in r.context.details:
                    r.context.details = {
                        k: v for k, v in r.context.details.items() if k != "waiver"
                    }
                    new = evaluate(p, r, [])
                r.revision += 1
                s.flush()
                new.update(image(r))
        if significant and (
            r.submitted or r.status in ("Exported", "Approved", "Validated")
        ):
            r.status = "Requires revision"
            s.flush()
            new.update(image(r))
        log(s, u, "Revalidated", p, r, before=old, after=new)
