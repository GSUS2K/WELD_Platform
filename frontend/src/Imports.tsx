import { useEffect, useState } from "react";
import { useUnsaved, B, api, Options, download, badge, type Obj } from "./ui";
export default function Imports({
  p,
  me,
  db,
  run,
  busy,
  go,
  restoreState,
}: Obj) {
  const [file, F] = useState<File>(),
    [sheet, S] = useState(""),
    [sheets, L] = useState<string[]>([]),
    [header, H] = useState("1"),
    [view, V] = useState<Obj>(),
    [archive, Archive] = useState(!!restoreState?.archive),
    [initial, Initial] = useState("Draft"),
    [reason, Reason] = useState(""),
    [reviewPage, Page] = useState(0),
    [kind, K] = useState("weld"),
    [mapping, A] = useState<Obj>({}),
    [args, Args] = useState<Obj>({}),
    [headers, Headers] = useState<Obj>({}),
    [transforms, T] = useState<Obj>({}),
    [mode, U] = useState("both"),
    [historical, D] = useState(""),
    [batch, R] = useState<Obj>(),
    [selected, C] = useState<number[]>([]);
  useUnsaved(batch ? selected.length > 0 : Boolean(view));
  const cfg = p.config;
  const [result, filterResult] = useState("All rows");
  useEffect(() => {
    if (
      restoreState?.batch &&
      db.batches.some((b) => b.id === restoreState.batch && !b.closed)
    )
      run(async () => R(await api("batch/" + restoreState.batch)), false);
  }, []);
  const visibleRows =
    batch?.rows.filter(
      (row) =>
        result === "All rows" ||
        (result === "Blocked"
          ? row.error
          : result === "Newly completed"
            ? row.newlyComplete
            : !row.error && row.action === result),
    ) || [];
  const current = db.batches.find((b) => b.id === batch?.id);

  function upload(step: number, f = file) {
    run(async () => {
      if (!f) throw Error("Choose a workbook");
      const form = new FormData();
      form.append("file", f);
      if (step === 3)
        form.append(
          "options",
          JSON.stringify({
            kind,
            mapping,
            transforms: archive ? {} : transforms,
            args: archive ? {} : args,
            mode: archive ? "add" : mode,
            historical,
            archive,
            initial,
            reason,
          }),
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
        const preferred =
          (!archive &&
            kind === "weld" &&
            res.sheets.find(
              (n) =>
                n.trim().toLowerCase() === "master backup" && res.hasData?.[n],
            )) ||
          res.sheets[0];
        S(preferred);
        Headers(res.headers);
        H(String(res.headers?.[preferred] || 1));
        L(res.sheets);
      }
      if (step === 2) {
        const profiles = Object.keys(cfg.formats || {}).filter((key) => {
          const f = cfg.formats[key];
          return (
            !archive &&
            f.kind === kind &&
            f.sheet === sheet &&
            String(f.header) === header &&
            JSON.stringify(f.headers) === JSON.stringify(res.names) &&
            cfg.profiles[key]
          );
        });
        const matched = profiles.length === 1 ? profiles[0] : "";
        V({ ...res, matched });
        if (matched) {
          A(cfg.profiles[matched]);
          T(cfg.formats[matched].transforms || {});
          Args(cfg.formats[matched].args || {});
          D("");
          return;
        }
        T({});
        Args({});
        D("");
        A(
          Object.fromEntries(
            cfg[kind].map((c) => [
              c.name,
              res.names.includes(c.name)
                ? c.name
                : kind === "weld" &&
                    res.names.includes(
                      cfg.profiles["Weekly • Root and Cap"]?.[c.name],
                    )
                  ? cfg.profiles["Weekly • Root and Cap"][c.name]
                  : "",
            ]),
          ),
        );
      }
      if (step === 3) {
        Page(0);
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
                value={archive ? "archive" : kind}
                onChange={(e) => {
                  V(undefined);
                  Archive(e.target.value === "archive");
                  K(e.target.value === "archive" ? "weld" : e.target.value);
                  D("");
                  T({});
                }}
              >
                <option value="weld">Weekly welds</option>
                {cfg.policy && (
                  <option value="archive">
                    Overall Master · Historical import
                  </option>
                )}
                {!cfg.policy && (
                  <option value="material">Package material</option>
                )}
              </select>
              <input
                type="file"
                accept=".xlsx,.xlsm"
                onChange={(e) => {
                  V(undefined);
                  L([]);
                  const f = e.target.files?.[0];
                  F(f);
                  if (f) upload(1, f);
                }}
              />
            </div>
            {!(kind === "weld" && cfg.policy) &&
            !cfg[kind].some((c) => c.key) ? (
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
                        H(String(headers[e.target.value] || 1));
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
                {view.matched && (
                  <p>
                    Matching layout · {view.matched} · Check the suggested
                    mapping before processing.
                  </p>
                )}
                {archive && (
                  <article className="stack">
                    <h2>Historical Overall Master</h2>
                    <p>
                      Store original mapped values without current calculations.
                      Existing records cannot be replaced. Use a verified
                      external source for upload status.
                    </p>
                    <div className="row">
                      <label>
                        Default historical state
                        <select
                          value={initial}
                          disabled={!!historical}
                          onChange={(e) => Initial(e.target.value)}
                        >
                          <Options
                            items={[
                              "Draft",
                              "Exported",
                              "Uploaded to EIDA",
                              "Accepted",
                              "Rejected",
                            ]}
                          />
                        </select>
                      </label>
                      <label>
                        Source reference or reason
                        <input
                          required
                          value={reason}
                          onChange={(e) => Reason(e.target.value)}
                        />
                      </label>
                    </div>
                  </article>
                )}
                <p>
                  Cached formula results only. Unmap columns to ignore them.
                  Duplicate and blank headings show their Excel column letters.
                </p>
                {!!Object.keys(view.unavailable || {}).length && (
                  <p className="error">
                    Preview includes unavailable results. Recalculate and save
                    in Excel or unmap the affected headings.{" "}
                    {Object.values(view.unavailable)
                      .flat()
                      .slice(0, 8)
                      .join(", ")}
                  </p>
                )}
                <select
                  onChange={(e) => {
                    const name = e.target.value;
                    if (!name) return;
                    const profile = cfg.formats?.[name];
                    if (
                      profile &&
                      (profile.kind !== kind ||
                        profile.sheet !== sheet ||
                        profile.header !== header ||
                        JSON.stringify(view.names) !==
                          JSON.stringify(profile.headers)) &&
                      !confirm(
                        "Source format changed. Load and check every mapping?",
                      )
                    ) {
                      e.target.value = "";
                      return;
                    }
                    A(cfg.profiles[name]);
                    Args(profile?.args || {});
                    T(archive ? {} : profile?.transforms || {});
                  }}
                >
                  <option value="">Load saved mapping</option>
                  <Options items={Object.keys(cfg.profiles)} />
                </select>
                {!archive && kind === "weld" && cfg.processing && (
                  <article className="stack">
                    <h3>Weekly source fields</h3>
                    <p>
                      Choose the headings for this file. Unmapped values remain
                      available in the original batch.
                    </p>
                    <div className="formGrid">
                      {Object.entries({
                        "Pipe specification": cfg.processing.fields.spec,
                        WPS: cfg.processing.checks?.wps || "WPS",
                        "Incoming joint": cfg.processing.fields.joint,
                        "Source ISO": cfg.policy.original,
                        "From fitting": cfg.processing.fields.from,
                        "To fitting": cfg.processing.fields.to,
                      }).map(([label, k]: [string, string]) => (
                        <label key={label}>
                          {label}
                          <select
                            value={mapping[k] || ""}
                            onChange={(e) => {
                              A({ ...mapping, [k]: e.target.value });
                              T({ ...transforms, [k]: "" });
                            }}
                          >
                            <option value="">Unmapped</option>
                            <Options items={view.names} />
                          </select>
                        </label>
                      ))}
                    </div>
                  </article>
                )}
                <table>
                  <thead>
                    <tr>
                      <th>Destination</th>
                      <th>Source heading</th>
                      <th>{archive ? "Import method" : "Transform"}</th>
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
                            {mapping[c.name] &&
                              !view.names.includes(mapping[c.name]) && (
                                <option value={mapping[c.name]}>
                                  Missing · {mapping[c.name]}
                                </option>
                              )}
                            <Options items={view.names} />
                          </select>
                        </td>
                        <td>
                          <select
                            disabled={archive}
                            value={archive ? "" : transforms[c.name] || ""}
                            onChange={(e) =>
                              T({ ...transforms, [c.name]: e.target.value })
                            }
                          >
                            <option value="">Preserve</option>
                            <option value="trim">Trim</option>
                            <option value="upper">Uppercase</option>
                            <Options
                              items={[
                                "fixed",
                                "manual",
                                "blank",
                                "number",
                                "date",
                                "size",
                                "expression",
                                "lookup",
                              ]}
                            />
                          </select>
                          {["manual", "fixed", "expression", "date"].includes(
                            transforms[c.name],
                          ) && (
                            <input
                              aria-label={"Argument for " + c.name}
                              value={args[c.name] || ""}
                              placeholder={
                                transforms[c.name] === "date"
                                  ? "%Y-%m-%d"
                                  : transforms[c.name] === "expression"
                                    ? 'FIELD("Root")'
                                    : "Batch value"
                              }
                              onChange={(e) =>
                                Args({ ...args, [c.name]: e.target.value })
                              }
                            />
                          )}
                          {transforms[c.name] === "lookup" &&
                            ["Register", "Match field", "Return field"].map(
                              (label, i) => {
                                const parts = (args[c.name] || "").split("|");
                                const sources = db.datasets.filter(
                                  (d) => !d.scope || d.scope === p.id,
                                );
                                return (
                                  <select
                                    key={label}
                                    aria-label={label}
                                    value={parts[i] || ""}
                                    onChange={(e) => {
                                      if (!i) parts.length = 0;
                                      parts[i] = e.target.value;
                                      Args({
                                        ...args,
                                        [c.name]: parts.join("|"),
                                      });
                                    }}
                                  >
                                    <option value="">{label}</option>
                                    {(i
                                      ? sources.find(
                                          (d) => String(d.id) === parts[0],
                                        )?.fields || []
                                      : sources
                                    ).map((x) => (
                                      <option key={x.id} value={x.id}>
                                        {x.label || x.name}
                                      </option>
                                    ))}
                                  </select>
                                );
                              },
                            )}
                        </td>
                        <td>{view.rows[0]?.[1][mapping[c.name]]}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="row flex-wrap">
                  <select
                    disabled={archive}
                    value={archive ? "add" : mode}
                    onChange={(e) => U(e.target.value)}
                  >
                    <option value="both">Add and update</option>
                    <option value="add">Add only</option>
                    <option value="update">Update only</option>
                  </select>
                  {kind === "weld" && (archive || !cfg.policy) && (
                    <label>
                      Verified historical workflow only · never map the EIDA
                      upload default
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
                              formats: {
                                ...cfg.formats,
                                [n]: {
                                  kind,
                                  sheet,
                                  header,
                                  headers: view.names,
                                  args,
                                  transforms,
                                },
                              },
                            }),
                          );
                      }}
                    >
                      Save mapping
                    </B>
                  )}
                  <B
                    disabled={busy || (archive && !reason.trim())}
                    onClick={() => upload(3)}
                  >
                    Stage for review
                  </B>
                </div>
                <p>
                  Manual and fixed values apply to this batch. Expressions use
                  source headings with FIELD, IF, PART and CONCAT. Original
                  columns stay in the batch. Mapped blanks replace previous
                  values if approved. Unmapped existing fields stay unchanged.
                  Import one worksheet per batch.
                </p>
              </>
            )}
          </>
        ) : (
          <>
            <div className="row between">
              <h2>
                {current?.name} · {current?.settings.sheet}
              </h2>
              <span className="badge blue">Batch #{batch.id}</span>
            </div>
            <div className="row flex-wrap">
              <B
                variant="outline"
                onClick={() => {
                  if (
                    selected.length &&
                    !confirm("Discard these review selections?")
                  )
                    return;
                  C([]);
                  R(undefined);
                  filterResult("All rows");
                }}
              >
                Back to imports
              </B>
              <b>
                {visibleRows.length} / {batch.rows.length} rows
              </b>
              <select
                aria-label="Review filter"
                value={result}
                onChange={(e) => {
                  Page(0);
                  filterResult(e.target.value);
                }}
              >
                <Options
                  items={[
                    "All rows",
                    "New",
                    "Changed",
                    "Review resubmission",
                    "Newly completed",
                    "Blocked",
                  ]}
                />
              </select>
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
            <p>
              <B
                variant="ghost"
                disabled={!reviewPage}
                onClick={() => Page(reviewPage - 1)}
              >
                Previous
              </B>{" "}
              Page {reviewPage + 1}{" "}
              <B
                variant="ghost"
                disabled={(reviewPage + 1) * 50 >= visibleRows.length}
                onClick={() => Page(reviewPage + 1)}
              >
                Next
              </B>
              Approval applies to the whole batch, including hidden rows. Amber
              values changed. {selected.length} selected.
            </p>
            <div className="overflow-auto max-h-96">
              <table>
                <thead>
                  <tr>
                    <th>Approve</th>
                    <th>Result</th>
                    <th>Field comparison</th>
                    <th>Checks</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRows
                    .slice(reviewPage * 50, reviewPage * 50 + 50)
                    .map((x) => (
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
                          {x.unavailable && (
                            <p>Unavailable · {x.unavailable.join(", ")}</p>
                          )}
                          {x.outside && (
                            <p>
                              Possible match in another package. Review Overall
                              Master separately.
                            </p>
                          )}
                          {x.matches?.map((m) => (
                            <details key={m.id}>
                              <summary>
                                Weld #{m.id} · {m.status} · v{m.revision}
                              </summary>
                              {Object.keys(m.data)
                                .filter((k) => m.data[k] !== x.after[k])
                                .map((k) => (
                                  <div key={k}>
                                    {k} · {m.data[k] || "—"} →{" "}
                                    {x.after[k] || "—"}
                                  </div>
                                ))}
                            </details>
                          ))}
                          {[
                            "Duplicate provisional key",
                            "Incomplete provisional key",
                            "Compare possible matches",
                          ].includes(x.error) &&
                            me.permissions.includes("review") && (
                              <select
                                disabled={busy}
                                aria-label="Resolve match"
                                value=""
                                onChange={(e) => {
                                  const target = e.target.value;
                                  if (target)
                                    run(
                                      async () =>
                                        R(
                                          await api(
                                            "resolve/" +
                                              batch.id +
                                              "?line=" +
                                              x.line +
                                              "&target=" +
                                              target,
                                            {},
                                          ),
                                        ),
                                      false,
                                    );
                                }}
                              >
                                <option value="">Choose for preview</option>
                                <option value="0">Keep separate</option>
                                {x.matches
                                  .filter((m) => !m.locked)
                                  .map((m) => (
                                    <option key={m.id} value={m.id}>
                                      Revise Weld #{m.id}
                                    </option>
                                  ))}
                              </select>
                            )}
                          {x.choice != null && (
                            <p>
                              {x.choice
                                ? "Target Weld #" + x.choice
                                : "Separate record"}
                            </p>
                          )}
                          {x.revisionConflict && (
                            <p>Drawing revision changed · verify identity</p>
                          )}
                          {x.drawing && (
                            <p>
                              ISO · {x.drawing.method} · {x.drawing.report.date}{" "}
                              {x.drawing.report.scope}
                            </p>
                          )}
                          {x.materialStatus && badge(x.materialStatus)}
                          {x.newlyComplete && <div>Newly completed</div>}
                        </td>
                        <td>
                          <details>
                            <summary>Source and EIDA preview</summary>
                            <pre>
                              {JSON.stringify(
                                { original: x.raw, output: x.upload },
                                null,
                                2,
                              )}
                            </pre>
                          </details>
                          {Object.keys(x.after)
                            .filter(
                              (k) =>
                                x.after[k] || x.before[k] || x.processed?.[k],
                            )
                            .map((k) => (
                              <div className="compare" key={k}>
                                <span>{k}</span>
                                <span>{x.before[k] ?? "—"}</span>
                                <span>→</span>
                                <b
                                  className={
                                    x.before[k] !== x.after[k] ? "changed" : ""
                                  }
                                >
                                  {x.after[k] || "(blank)"}{" "}
                                  {x.processed &&
                                    x.processed[k] !== x.after[k] &&
                                    " · calculated " + x.processed[k]}
                                </b>
                              </div>
                            ))}
                          <div className="compare">
                            <span>Status</span>
                            <span>{x.previous || "—"}</span>
                            <span>→</span>
                            {badge(x.status)}
                          </div>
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
                      await api(
                        "review/" +
                          batch.id +
                          "?version=" +
                          (batch.version || 1),
                        selected,
                      );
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
                    if (
                      document.body.dataset.unsaved &&
                      !confirm(
                        "Discard pending selections and open another batch?",
                      )
                    )
                      return;
                    Page(0);
                    R(await api("batch/" + b.id));
                    filterResult("All rows");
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
