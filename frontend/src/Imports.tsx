import { useState } from "react";
import { B, api, Options, download, badge, type Obj } from "./ui";
export default function Imports({ p, me, db, run, busy, go }: Obj) {
  const [file, F] = useState<File>(),
    [sheet, S] = useState(""),
    [sheets, L] = useState<string[]>([]),
    [header, H] = useState("1"),
    [view, V] = useState<Obj>(),
    [kind, K] = useState("weld"),
    [mapping, A] = useState<Obj>({}),
    [transforms, T] = useState<Obj>({}),
    [mode, U] = useState("both"),
    [historical, D] = useState(""),
    [batch, R] = useState<Obj>(),
    [selected, C] = useState<number[]>([]);
  const cfg = p.config;
  function upload(step: number, f = file) {
    run(async () => {
      if (!f) throw Error("Choose a workbook");
      const form = new FormData();
      form.append("file", f);
      if (step === 3)
        form.append(
          "options",
          JSON.stringify({ kind, mapping, transforms, mode, historical }),
        );
      const res = await api(
        "import/" +
          p.id +
          (step > 1
            ? "?sheet=" + encodeURIComponent(sheet) + "&header=" + header
            : ""),
        form,
      );
      if (step === 1) {
        S(res.sheets[0]);
        L(res.sheets);
      }
      if (step === 2) {
        V(res);
        T({});
        D("");
        A(
          Object.fromEntries(
            cfg[kind].map((c) => [
              c.name,
              res.names.includes(c.name) ? c.name : "",
            ]),
          ),
        );
      }
      if (step === 3) {
        R(res);
        C([]);
      }
    }, step === 3);
  }
  const batches = db.batches.filter((b) => b.package === p.id);
  return (
    <div className="stack">
      <article className="stack">
        <div className="steps">
          {["Workbook", "Map columns", "Review changes"].map((s, i) => (
            <b
              className={i === (batch ? 2 : view ? 1 : 0) ? "current" : ""}
              key={s}
            >
              {i + 1}　{s}
            </b>
          ))}
        </div>
        {!batch ? (
          <>
            <div className="row flex-wrap">
              <select
                value={kind}
                onChange={(e) => {
                  V(undefined);
                  K(e.target.value);
                }}
              >
                <option value="weld">Welds · Weekly or historical</option>
                <option value="material">Material Master</option>
              </select>
              <input
                type="file"
                accept=".xlsx"
                onChange={(e) => {
                  V(undefined);
                  L([]);
                  const f = e.target.files?.[0];
                  F(f);
                  if (f) upload(1, f);
                }}
              />
            </div>
            {!cfg[kind].some((c) => c.key) ? (
              <div>
                Define your fields and unique identifier in{" "}
                <button className="link" onClick={() => go(6)}>
                  Column Manager
                </button>{" "}
                before mapping.
              </div>
            ) : (
              sheets.length > 0 && (
                <div className="row flex-wrap">
                  <label>
                    Worksheet
                    <select
                      value={sheet}
                      onChange={(e) => {
                        S(e.target.value);
                        V(undefined);
                      }}
                    >
                      <Options items={sheets} />
                    </select>
                  </label>
                  <label>
                    Header row
                    <input
                      type="number"
                      min="1"
                      max="500"
                      value={header}
                      onChange={(e) => {
                        H(e.target.value);
                        V(undefined);
                      }}
                    />
                  </label>
                  <B disabled={busy} onClick={() => upload(2)}>
                    Read headings
                  </B>
                </div>
              )
            )}
            {view && (
              <>
                <select
                  onChange={(e) => {
                    if (e.target.value) A(cfg.profiles[e.target.value]);
                  }}
                >
                  <option value="">Load saved mapping</option>
                  <Options items={Object.keys(cfg.profiles)} />
                </select>
                <table>
                  <thead>
                    <tr>
                      <th>Destination</th>
                      <th>Source heading</th>
                      <th>Transform</th>
                      <th>First row</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cfg[kind].map((c) => (
                      <tr key={c.name}>
                        <td>
                          {c.name}
                          {c.key ? " · Key" : ""}
                        </td>
                        <td>
                          <select
                            value={mapping[c.name] || ""}
                            onChange={(e) =>
                              A({ ...mapping, [c.name]: e.target.value })
                            }
                          >
                            <option value="">Unmapped</option>
                            <Options items={view.names} />
                          </select>
                        </td>
                        <td>
                          <select
                            value={transforms[c.name] || ""}
                            onChange={(e) =>
                              T({ ...transforms, [c.name]: e.target.value })
                            }
                          >
                            <option value="">Preserve</option>
                            <option value="trim">Trim</option>
                            <option value="upper">Uppercase</option>
                          </select>
                        </td>
                        <td>{view.rows[0]?.[1][mapping[c.name]]}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="row flex-wrap">
                  <select value={mode} onChange={(e) => U(e.target.value)}>
                    <option value="both">Add and update</option>
                    <option value="add">Add only</option>
                    <option value="update">Update only</option>
                  </select>
                  {kind === "weld" && (
                    <label>
                      Historical workflow status
                      <select
                        value={historical}
                        onChange={(e) => D(e.target.value)}
                      >
                        <option value="">No historical status</option>
                        <Options items={view.names} />
                      </select>
                    </label>
                  )}
                  {me.permissions.includes("admin") && (
                    <B
                      variant="outline"
                      onClick={() => {
                        const n = prompt("Profile name");
                        if (
                          n &&
                          (!cfg.profiles[n] || confirm("Replace profile?"))
                        )
                          run(() =>
                            api("config/" + p.id + "?version=" + p.version, {
                              ...cfg,
                              profiles: { ...cfg.profiles, [n]: mapping },
                            }),
                          );
                      }}
                    >
                      Save mapping
                    </B>
                  )}
                  <B disabled={busy} onClick={() => upload(3)}>
                    Stage for review
                  </B>
                </div>
                <p>
                  Mapped blanks replace previous values if approved. Unmapped
                  existing fields stay unchanged. Import one worksheet per
                  batch.
                </p>
              </>
            )}
          </>
        ) : (
          <>
            <div className="row">
              <B variant="outline" onClick={() => R(undefined)}>
                Back to imports
              </B>
              <b>{batch.rows.length} rows</b>
              <B
                variant="outline"
                onClick={() =>
                  C(
                    batch.rows
                      .filter((x) => !x.error && x.action === "New")
                      .map((x) => x.line),
                  )
                }
              >
                Select new rows
              </B>
              <B variant="ghost" onClick={() => C([])}>
                Clear
              </B>
            </div>
            <div className="overflow-auto max-h-96">
              <table>
                <thead>
                  <tr>
                    <th>Approve</th>
                    <th>Result</th>
                    <th>Previous → Proposed</th>
                    <th>Checks</th>
                  </tr>
                </thead>
                <tbody>
                  {batch.rows.map((x) => (
                    <tr key={x.line}>
                      <td>
                        <input
                          type="checkbox"
                          disabled={!!x.error}
                          checked={selected.includes(x.line)}
                          onChange={(e) =>
                            C(
                              e.target.checked
                                ? [...selected, x.line]
                                : selected.filter((n) => n !== x.line),
                            )
                          }
                        />{" "}
                        {x.line}
                      </td>
                      <td>
                        {badge(x.error || x.action)}
                        {x.newlyComplete && <div>Newly completed</div>}
                      </td>
                      <td>
                        {Object.keys(x.after).map((k) => (
                          <div
                            key={k}
                            className={
                              x.before[k] === x.after[k] ? "muted" : ""
                            }
                          >
                            {k} · {x.before[k] ?? "—"} →{" "}
                            {x.after[k] || "(blank)"}
                          </div>
                        ))}
                        {x.previous || "—"} → {x.status}
                      </td>
                      <td>
                        {x.issues.map(([l, m], i) => (
                          <p key={i}>
                            {l} · {m}
                          </p>
                        ))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {me.permissions.includes("review") && (
              <B
                disabled={busy}
                onClick={() => {
                  if (
                    confirm(
                      "Approve " +
                        selected.length +
                        " and reject the other " +
                        (batch.rows.length - selected.length) +
                        " rows?",
                    )
                  )
                    run(async () => {
                      await api("review/" + batch.id, selected);
                      R(undefined);
                      V(undefined);
                    });
                }}
              >
                Approve {selected.length} and reject remaining rows
              </B>
            )}
          </>
        )}
      </article>
      <article>
        <h2>Import history</h2>
        {batches.map((b) => (
          <div className="row py-3" key={b.id}>
            #{b.id} · {b.name} · {b.settings.sheet}{" "}
            {badge(b.closed ? "Closed" : "Under review")}
            {!b.closed && (
              <button
                className="link"
                onClick={() =>
                  run(async () => {
                    R(await api("batch/" + b.id));
                    C([]);
                  }, false)
                }
              >
                Compare
              </button>
            )}
            <button
              className="link ml-auto"
              disabled={!me.permissions.includes("review")}
              onClick={() => download(b.id, b.name, "batch")}
            >
              Original workbook
            </button>
          </div>
        ))}
      </article>
    </div>
  );
}
