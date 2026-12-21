import { Relationships } from "./Catalog";
import { useState } from "react";
import {
  ChevronRight,
  ChevronDown,
  Folder,
  FolderOpen,
  Package,
  History,
  Star,
  Clock3,
  Search,
  Trash2,
  Inbox,
  FileCheck2,
  TriangleAlert,
  Database,
  Box,
  ClipboardCheck,
  ArrowRight,
  FileSpreadsheet,
  CheckCircle2,
  Activity,
  Layers,
  FileInput,
} from "lucide-react";
import { B, badge, date, download, type Obj } from "./ui";

export function labelFor(record, db) {
  const fields =
    db.packages.find((p) => p.id === record.package)?.config[record.kind] || [];
  return (
    fields
      .filter((c) => c.key)
      .map((c) => record.data[c.name])
      .join(" / ") ||
    [record.data["Isometric No."], record.data["Weld No."]]
      .filter(Boolean)
      .join(" / ") ||
    "#" + record.id
  );
}
export function Explorer({
  db,
  project,
  pkg,
  scope,
  bookmarks,
  setBookmarks,
  recent,
  jump,
  searches,
  restore,
  forget,
}: Obj) {
  const [closed, fold] = useState<number[]>([]);
  function recordButton(id) {
    const r = db.records.find((r) => r.id === id);
    if (!r) return null;
    return (
      <button key={id} onClick={() => jump(r)}>
        {r.kind === "weld" ? <Database /> : <Box />}
        <span>{labelFor(r, db)}</span>
        <small>{db.packages.find((p) => p.id === r.package)?.name}</small>
      </button>
    );
  }
  return (
    <div className="explorer">
      <h3>Explorer</h3>
      <details open>
        <summary>
          <Layers />
          Project structure
        </summary>
        <button
          className={!project && !pkg ? "picked" : ""}
          onClick={() => scope(0, 0)}
        >
          <FolderOpen />
          All projects
        </button>
        {Object.entries(db.projects).map(([key, name]) => {
          const id = +key,
            open = !closed.includes(id);
          return (
            <div className="branch" key={key}>
              <div className="row">
                <button
                  aria-label={"Toggle " + name}
                  onClick={() =>
                    fold(
                      open ? [...closed, id] : closed.filter((x) => x !== id),
                    )
                  }
                >
                  {open ? <ChevronDown /> : <ChevronRight />}
                </button>
                <button
                  className={project === id && !pkg ? "picked" : ""}
                  onClick={() => scope(id, 0)}
                >
                  {open ? <FolderOpen /> : <Folder />}
                  <span>{String(name)}</span>
                </button>
              </div>
              {open &&
                db.packages
                  .filter((p) => p.project === id)
                  .map((p) => (
                    <button
                      className={"leaf " + (pkg === p.id ? "picked" : "")}
                      key={p.id}
                      onClick={() => scope(id, p.id)}
                    >
                      <Package />
                      {p.name}
                      <small>
                        {
                          db.records.filter(
                            (r) => r.package === p.id && r.kind === "weld",
                          ).length
                        }
                      </small>
                    </button>
                  ))}
            </div>
          );
        })}
      </details>
      <details open>
        <summary>
          <Star />
          Favorites
        </summary>
        {bookmarks.length ? (
          bookmarks.map(recordButton)
        ) : (
          <p>Star a record in Details to pin it here.</p>
        )}
      </details>
      <details open>
        <summary>
          <Search />
          Saved searches
        </summary>
        {searches.length ? (
          searches.map((s, i) => (
            <div key={s.name} className="row">
              <button onClick={() => restore(s)}>
                <span>{s.name}</span>
              </button>
              <button title="Remove search" onClick={() => forget(i)}>
                <Trash2 />
              </button>
            </div>
          ))
        ) : (
          <p>Save a filtered register for quick access.</p>
        )}
      </details>
      <details open>
        <summary>
          <Clock3 />
          Recently viewed
        </summary>
        {recent.length ? (
          recent.map(recordButton)
        ) : (
          <p>Open a record to start your list.</p>
        )}
      </details>
    </div>
  );
}
export function Dashboard({
  db,
  welds,
  issues,
  packs,
  events,
  go,
  scoped,
  scope,
  me,
  jump,
  openBatch,
  drill,
}: Obj) {
  const [tab, setTab] = useState("Work queue");
  const packages = packs.filter((p) => !scoped || p.id === scoped);
  const ready = welds.filter(
    (x) => x.status === "Approved" && !issues.includes(x),
  );
  const pending = db.batches.filter(
    (b) => !b.closed && packages.some((p) => p.id === b.package),
  );
  const revisions = welds.filter((x) => x.status === "Requires revision");
  const complete = welds.filter((x) => x.complete).length;
  const metrics = [
    [Database, "Total welds", welds.length, 2, "teal"],
    [
      CheckCircle2,
      "Completed",
      welds.some((r) => r.complete != null) ? complete : "Unavailable",
      4,
      "green",
    ],
    [TriangleAlert, "Needs correction", issues.length, 9, "orange"],
    [FileCheck2, "Approved & clear", ready.length, 10, "blue"],
  ];
  const queue = [
    ...pending.map((b) => ({
      name: b.name,
      type: "Import review",
      id: b.id,
      package: b.package,
    })),
    ...revisions.map((r) => ({
      name: labelFor(r, db),
      type: "Requires revision",
      r,
      package: r.package,
    })),
    ...issues
      .filter((r) => r.status !== "Requires revision")
      .map((r) => ({
        name: labelFor(r, db),
        type: r.issues.find((x) => x[0] === "Error")[1],
        r,
        package: r.package,
      })),
  ];
  return (
    <div className="stack">
      {!welds.length && (
        <article className="row between flex-wrap">
          <div>
            <h2>Set up the register</h2>
            <p>
              Define key fields for a package before staging its first workbook.
            </p>
          </div>
          {me.permissions.includes("admin") && (
            <B onClick={() => go(6)}>
              Configure columns <ArrowRight />
            </B>
          )}
        </article>
      )}
      <div className="metrics">
        {metrics.map(([Icon, title, n, page, color]: any) => (
          <button key={title} onClick={() => drill(title)}>
            <span className={"tile " + color}>
              <Icon />
            </span>
            <div>
              <p>{title}</p>
              <strong>{n.toLocaleString()}</strong>
            </div>
            <ChevronRight />
          </button>
        ))}
      </div>
      <div className="overview">
        <article className="panel">
          <div className="sectionTitle">
            <h2>
              <Layers />
              Package progress
            </h2>
            <button className="link" onClick={() => go(2)}>
              Overall Master <ArrowRight />
            </button>
          </div>
          <table>
            <thead>
              <tr>
                <th>Package</th>
                <th>Completion</th>
                <th>Matched</th>
                <th>Errors</th>
              </tr>
            </thead>
            <tbody>
              {packages.map((p) => {
                const records = welds.filter((r) => r.package === p.id),
                  done = records.filter((r) => r.complete).length;
                return (
                  <tr key={p.id}>
                    <td>
                      <button
                        className="link"
                        onClick={() => scope(p.project, p.id, 2)}
                      >
                        <Package />
                        {p.name}
                      </button>
                      <p>{db.projects[p.project]}</p>
                    </td>
                    <td>
                      <div className="row">
                        {records.some((r) => r.complete != null)
                          ? done + " completed"
                          : "Unavailable"}
                      </div>
                    </td>
                    <td>
                      {records.some((r) => r.sides || r.candidates != null)
                        ? records.filter(
                            (r) =>
                              r.materialStatus === "Match" ||
                              (r.selected &&
                                r.candidates?.includes(r.selected)),
                          ).length
                        : "Unavailable"}
                    </td>
                    <td>{issues.filter((r) => r.package === p.id).length}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </article>
        <article className="panel">
          <div className="sectionTitle">
            <h2>
              <ClipboardCheck />
              Processing status
            </h2>
          </div>
          {[
            [FileInput, "Imports awaiting review", pending.length, 3],
            [History, "Requires revision", revisions.length, 2],
            [
              Activity,
              "Pending completion",
              welds.some((r) => r.complete != null)
                ? welds.filter((r) => r.complete === false).length
                : "Unavailable",
              4,
            ],
            [
              Box,
              "Multiple material candidates",
              welds.filter(
                (r) =>
                  r.materialStatus === "Selection Required" ||
                  (r.candidates?.length > 1 && !r.choice),
              ).length,
              9,
            ],
          ].map(([Icon, label, n, page]: any) => (
            <button
              key={label}
              className="statLine"
              onClick={() =>
                page === 3
                  ? pending.length === 1
                    ? openBatch(pending[0].id)
                    : setTab("Import reviews")
                  : drill(label)
              }
            >
              <Icon />
              {label}
              <b>{n}</b>
              <ChevronRight />
            </button>
          ))}
        </article>
      </div>
      <article className="panel">
        <div className="tabs">
          {[
            "Work queue",
            "Import reviews",
            "Recent activity",
            "File history",
          ].map((t) => (
            <button
              key={t}
              className={tab === t ? "current" : ""}
              onClick={() => setTab(t)}
            >
              {t}
              {t === "Work queue" && <b>{queue.length}</b>}
            </button>
          ))}
        </div>
        {tab === "Import reviews" ? (
          pending.length ? (
            <div className="scrollList">
              {pending.map((b) => (
                <button
                  key={b.id}
                  className="task"
                  onClick={() => openBatch(b.id)}
                >
                  <FileInput />
                  <b>{b.name}</b>
                  <span>
                    {db.packages.find((p) => p.id === b.package)?.name}
                  </span>
                  <span>Review import</span>
                  <ChevronRight />
                </button>
              ))}
            </div>
          ) : (
            <div className="empty">No imports awaiting review</div>
          )
        ) : tab === "Work queue" ? (
          queue.length ? (
            <div className="scrollList">
              {queue.map((item: any, i) => (
                <button
                  className="task"
                  key={i}
                  onClick={() => (item.r ? jump(item.r) : openBatch(item.id))}
                >
                  {item.r ? <TriangleAlert /> : <FileSpreadsheet />}
                  <b>{item.name}</b>
                  <span>
                    {db.packages.find((p) => p.id === item.package)?.name}
                  </span>
                  <span>{item.type}</span>
                  <ChevronRight />
                </button>
              ))}
            </div>
          ) : (
            <div className="empty">
              <Inbox />
              No open imports, revisions or blocking errors.
            </div>
          )
        ) : (
          <ActivityList
            {...{ events, db, me }}
            files={tab === "File history"}
            short
          />
        )}
      </article>
    </div>
  );
}
export function ActivityList({ events, db, q = "", files, short, me }: Obj) {
  const items = events.filter(
    (e) =>
      (!files || e.changes.export || e.changes.batch) &&
      JSON.stringify(e).toLowerCase().includes(q.toLowerCase()),
  );
  return (
    <div className={short ? "scrollList" : "panel"}>
      {!items.length && <div className="empty">No matching activity</div>}
      {items.map((e) => (
        <details key={e.id}>
          <summary className="event">
            <Activity />
            <b>{e.action}</b>
            <span>{db.packages.find((p) => p.id === e.package)?.name}</span>
            <span>{e.actor}</span>
            <time>{date(e.time)}</time>
          </summary>
          {e.changes.export && me.permissions.includes("export") && (
            <B
              onClick={() =>
                download(e.changes.export, e.changes.name || "export.xlsx")
              }
            >
              Download snapshot
            </B>
          )}
          <pre>{JSON.stringify(e.changes, null, 2)}</pre>
        </details>
      ))}
    </div>
  );
}
export function Inspector({
  r,
  db,
  events,
  open,
  star,
  bookmarks,
  close,
  run,
  me,
  changes,
}: Obj) {
  const [tab, set] = useState("Properties");
  const pkg = db.packages.find((p) => p.id === r.package);
  const linked = db.records.find((x) => x.id === r.selected);
  const history = events.filter(
    (e) => e.record === r.id || e.changes.ids?.includes(r.id),
  );
  const pinned = bookmarks.includes(r.id);
  return (
    <section className="inspector">
      <div className="sectionTitle">
        <h2>Details</h2>
        <button aria-label="Close details" onClick={close}>
          ✕
        </button>
      </div>
      <div className="identity">
        <div className="row">
          <span className="tile teal">
            {r.kind === "material" ? <Box /> : <Database />}
          </span>
          <div>
            <h2>{labelFor(r, db)}</h2>
            <p>
              {pkg.name} · Revision {r.revision}
            </p>
          </div>
          <button
            className="ml-auto"
            aria-label={pinned ? "Remove favorite" : "Add favorite"}
            onClick={() => star(r.id)}
          >
            <Star
              color={pinned ? "#d38c12" : undefined}
              fill={pinned ? "#ffc54a" : "none"}
            />
          </button>
        </div>
        {badge(r.status)}
      </div>
      <div className="tabs">
        {["Properties", "Links", "Checks", "History"].map((t) => (
          <button
            key={t}
            className={tab === t ? "current" : ""}
            onClick={() => set(t)}
          >
            {t}
          </button>
        ))}
      </div>
      <div className="inspectBody">
        {tab === "Properties" ? (
          <dl>
            {Object.entries(r.data).map(([k, v]) => (
              <div key={k}>
                <dt>
                  {pkg.config[r.kind]?.find((c) => c.name === k)?.label || k}
                </dt>
                <dd className={r.source[k] !== v ? "calculated" : ""}>
                  {String(v || "—")}
                </dd>
              </div>
            ))}
            {linked && (
              <div>
                <dt>Material</dt>
                <dd>{labelFor(linked, db)}</dd>
              </div>
            )}
          </dl>
        ) : tab === "Links" ? (
          <Relationships
            key={r.id + "-" + r.revision}
            {...{ db, r, run, me, changes }}
          />
        ) : tab === "Checks" ? (
          <>
            {!r.issues.length && <p>No issues from configured checks.</p>}
            {r.issues.map(([level, text], i) => (
              <div className="check" key={i}>
                {badge(level)} {text}
              </div>
            ))}
            {r.trace?.map(([exp, v]) => (
              <p key={exp}>
                {exp} → {v}
              </p>
            ))}
          </>
        ) : (
          <>
            {history.length === 0 && <p>No recorded changes.</p>}
            {history.map((e) => (
              <details key={e.id}>
                <summary>
                  {e.action}
                  <p>
                    {e.actor} · {date(e.time)}
                  </p>
                </summary>
                {e.changes.reason && <p>{e.changes.reason}</p>}
                {e.changes.submittedSnapshot && (
                  <details>
                    <summary>Submitted snapshot</summary>
                    <pre>
                      {JSON.stringify(e.changes.submittedSnapshot, null, 2)}
                    </pre>
                  </details>
                )}
                {e.changes.original && (
                  <details>
                    <summary>Original source row</summary>
                    <pre>{JSON.stringify(e.changes.original, null, 2)}</pre>
                  </details>
                )}
                {e.changes.before?.source && e.changes.after?.source && (
                  <table>
                    <thead>
                      <tr>
                        <th>Field</th>
                        <th>Previous</th>
                        <th>Updated</th>
                      </tr>
                    </thead>
                    <tbody>
                      {Object.keys(e.changes.after.source)
                        .filter(
                          (k) =>
                            e.changes.before.source[k] !==
                            e.changes.after.source[k],
                        )
                        .map((k) => (
                          <tr key={k}>
                            <td>{k}</td>
                            <td>{e.changes.before.source[k] || "—"}</td>
                            <td>{e.changes.after.source[k] || "—"}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                )}
                <pre>{JSON.stringify(e.changes, null, 2)}</pre>
              </details>
            ))}
          </>
        )}
      </div>
      <B variant="outline" onClick={open}>
        Open full record <ArrowRight />
      </B>
    </section>
  );
}
