import { ProcessingReview } from "./Processing";
import { useState, useEffect } from "react";
import {
  Plus,
  Download,
  FileUp,
  ArrowLeft,
  ArrowRight,
  Search,
  Pencil,
  Save,
  GripVertical,
} from "lucide-react";
import { api, B, Modal, Options, date, type Obj } from "./ui";
const kinds = ["reference", "material", "iso", "weekly", "drawing", "history"];
function fields(db, id) {
  if (id) return db.datasets.find((d) => d.id === id)?.fields || [];
  return [
    ...new Map(
      db.packages
        .flatMap((p) => p.config.weld)
        .map((c) => [
          c.name,
          { id: c.name, label: c.label || c.name, type: c.type },
        ]),
    ).values(),
    { id: "@status", label: "Workflow status" },
  ] as any[];
}
function FieldSelect({ cols, value, set, title, blank = "Choose field" }: Obj) {
  return (
    <label>
      {title}
      <select value={value || ""} onChange={(e) => set(e.target.value)}>
        <option value="">{blank}</option>
        {cols.map((c) => (
          <option key={c.id} value={c.id}>
            {c.label}
          </option>
        ))}
      </select>
    </label>
  );
}
function useData(url, body) {
  const [result, set] = useState<any>(null),
    [error, fail] = useState("");
  const key = JSON.stringify(body);
  useEffect(() => {
    let alive = true;
    set(null);
    fail("");
    if (!body) return;
    const timer = setTimeout(
      () =>
        api(url, body)
          .then((x) => {
            if (alive) set(x);
          })
          .catch((e) => {
            if (alive) fail(e.message);
          }),
      160,
    );
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [key, url]);
  return { result, error };
}
function Pager({ page, set, total, size = 50 }: Obj) {
  return (
    <div className="row toolbar">
      <b>{total.toLocaleString()} records</b>
      <div className="grow" />
      <B variant="ghost" disabled={!page} onClick={() => set(page - 1)}>
        <ArrowLeft />
      </B>
      {page + 1} / {Math.max(1, Math.ceil(total / size))}
      <B
        variant="ghost"
        disabled={(page + 1) * size >= total}
        onClick={() => set(page + 1)}
      >
        <ArrowRight />
      </B>
    </div>
  );
}
async function reportFile(spec, format) {
  const res = await fetch("/api/report?format=" + format, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Weld": "local" },
    body: JSON.stringify(spec),
  });
  if (!res.ok) throw Error((await res.json()).detail || "Report unavailable");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(await res.blob());
  a.download = "WELD-report." + format;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
function Table({ result, select, sort, chosen }: Obj) {
  if (!result) return <p className="p-4">Loading…</p>;
  return (
    <div className="dataScroll">
      <table>
        <thead>
          <tr>
            {result.headers.map((h, i) => (
              <th key={i}>
                {sort ? (
                  <button onClick={() => sort(i)}>{h} ↕</button>
                ) : (
                  h || "(blank)"
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {result.rows.map((r, i) => (
            <tr
              key={i}
              tabIndex={select ? 0 : undefined}
              className={
                chosen === result.items?.[i]?.id && chosen ? "picked" : ""
              }
              onKeyDown={(e) => {
                if (e.key === "Enter") select?.(i);
              }}
              onClick={() => select?.(i)}
            >
              {r.map((v, j) => (
                <td title={String(v ?? "")} key={j}>
                  {v ?? "—"}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {!result.rows.length && <p className="empty">No matching records</p>}
    </div>
  );
}
function Editor({ ds, row, close, run, error }: Obj) {
  const [values, V] = useState(
    row?.data ||
      Object.fromEntries(ds.fields.map((f) => [f.id, f.default || ""])),
  );
  const [history, H] = useState<any[]>([]);
  useEffect(() => {
    if (row)
      run(
        async () => H(await api("datasets/" + ds.id + "/history/" + row.id)),
        false,
      );
  }, []);
  return (
    <Modal
      title={
        row ? "Reference #" + row.id + " · r" + row.revision : "New record"
      }
      close={close}
    >
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            await api("datasets/" + ds.id + "/row", {
              id: row?.id,
              revision: row?.revision,
              version: ds.version,
              data: values,
            });
            close();
          });
        }}
      >
        {["spec", "wps", "welder", "ndt"].includes(ds.details.role) && (
          <p>
            Separate confirmed aliases with |. Each alias must identify one
            value.
          </p>
        )}
        {ds.kind === "material" && (
          <p>
            Use verified material details only. Record any EIDA representation
            and physical reference separately.
          </p>
        )}
        <div className="formGrid">
          {ds.fields.map((f) => {
            const props = {
              value: values[f.id] || "",
              disabled: !!row && (f.key || f.readonly),
              required: f.required || f.key,
              onChange: (e) => V({ ...values, [f.id]: e.target.value }),
            };
            return (
              <label key={f.id}>
                {f.label}
                {f.reference
                  ? " · linked register #" + f.reference + " row ID"
                  : ""}
                {f.options?.length ? (
                  <select {...props}>
                    <option value="">Choose</option>
                    <Options items={f.options} />
                  </select>
                ) : (
                  <input
                    {...props}
                    type={f.type === "Date" ? "date" : "text"}
                  />
                )}
              </label>
            );
          })}
        </div>
        {error && <div className="error">{error}</div>}
        <B>Save record</B>
        {history.map((e, i) => (
          <details key={i}>
            <summary>
              {e.action} · {date(e.time)}
            </summary>
            <pre>{JSON.stringify(e.changes, null, 2)}</pre>
          </details>
        ))}
      </form>
    </Modal>
  );
}
function Definition({ db, ds, kind, p, run, error, close, choose }: Obj) {
  const [restricted, restrict] = useState(ds?.details.adminOnly === "yes");
  const [name, N] = useState(ds?.name || ""),
    [cols, C] = useState<any[]>(ds?.fields || []),
    [preview, P] = useState(false);
  function patch(i, change) {
    C(cols.map((f, j) => (i === j ? { ...f, ...change } : f)));
  }
  const config = {
    name,
    details: { adminOnly: restricted ? "yes" : "no" },
    kind: ds?.kind || kind,
    scope: ds?.scope || (kind === "iso" ? p.id : null),
    fields: cols,
  };
  return (
    <Modal
      title={preview ? "Review register definition" : "Register designer"}
      close={close}
    >
      <div className="stack">
        {!preview ? (
          <>
            <label>
              Register name
              <input
                list="registerNames"
                value={name}
                onChange={(e) => N(e.target.value)}
              />
              <datalist id="registerNames">
                {[
                  "Welder",
                  "WPS",
                  "Specification",
                  "Fluid Type",
                  "Fitting",
                  "Joint Type",
                  "Discipline",
                  "Location",
                ].map((n) => (
                  <option key={n} value={n + " Master"} />
                ))}
              </datalist>
            </label>
            <label>
              <input
                type="checkbox"
                checked={restricted}
                onChange={(e) => restrict(e.target.checked)}
              />
              Administrator edits only
            </label>
            {ds?.kind === "material" && ds.details.role && (
              <p>Field changes apply to all linked material masters.</p>
            )}
            {cols.map((f, i) => (
              <div key={i} className="row flex-wrap">
                <input
                  aria-label="Display name"
                  placeholder="Display name"
                  value={f.label}
                  onChange={(e) => patch(i, { label: e.target.value })}
                />
                <code>{f.id || "New"}</code>
                <input
                  placeholder="Heading aliases · separate with |"
                  value={(f.aliases || []).join("|")}
                  onChange={(e) =>
                    patch(i, { aliases: e.target.value.split("|") })
                  }
                />
                {!ds?.fields[i] && f.type === "Text" && (
                  <select
                    value={f.reference || ""}
                    onChange={(e) =>
                      patch(i, { reference: +e.target.value || null })
                    }
                  >
                    <option value="">No linked register</option>
                    {db.datasets
                      .filter((d) => !d.scope || d.scope === config.scope)
                      .map((d) => (
                        <option value={d.id} key={d.id}>
                          Row ID · {d.name}
                        </option>
                      ))}
                  </select>
                )}
                {!ds?.fields[i] && (
                  <>
                    <select
                      value={f.type}
                      onChange={(e) => patch(i, { type: e.target.value })}
                    >
                      <Options items={["Text", "Number", "Date"]} />
                    </select>
                    {["required", "key", "readonly"].map((t) => (
                      <label key={t}>
                        <input
                          type="checkbox"
                          checked={!!f[t]}
                          onChange={(e) => patch(i, { [t]: e.target.checked })}
                        />
                        {t}
                      </label>
                    ))}
                    <input
                      placeholder="Default"
                      onChange={(e) => patch(i, { default: e.target.value })}
                    />
                    <input
                      placeholder="Options separated by |"
                      onChange={(e) =>
                        patch(i, {
                          options: e.target.value.split("|").filter(Boolean),
                        })
                      }
                    />
                    <button onClick={() => C(cols.filter((_, j) => i !== j))}>
                      Remove
                    </button>
                  </>
                )}
              </div>
            ))}
            <B
              variant="outline"
              onClick={() => C([...cols, { label: "", type: "Text" }])}
            >
              Add field
            </B>
            <B
              disabled={
                !cols.length ||
                !name.trim() ||
                cols.some((c) => !c.label.trim())
              }
              onClick={() => P(true)}
            >
              Preview
            </B>
          </>
        ) : (
          <>
            <h2>
              {ds?.name || "New"} → {name}
            </h2>
            {cols.map((f, i) => (
              <p key={i}>
                {ds?.fields[i]?.label || "New"} → {f.label} · {f.type}{" "}
                {f.key ? "· Key" : ""}
              </p>
            ))}
            <div className="row">
              <B variant="outline" onClick={() => P(false)}>
                Back
              </B>
              <B
                onClick={() =>
                  run(async () => {
                    choose(
                      await api(
                        ds
                          ? "datasets/" +
                              ds.id +
                              "/fields?version=" +
                              ds.version
                          : "datasets",
                        config,
                      ),
                    );
                    close();
                  })
                }
              >
                Publish register
              </B>
            </div>
          </>
        )}
        {error && <div className="error">{error}</div>}
      </div>
    </Modal>
  );
}
function Importer({ ds, kind, p, run, error, choose, close }: Obj) {
  const [file, F] = useState<File>(),
    [preview, V] = useState<any>(),
    [args, A] = useState<any>({
      mode: "add",
      keys: "",
      sheet: "",
      header: kind === "drawing" ? 5 : 1,
      name: "",
      description: "",
      report_date: "",
    }),
    [map, M] = useState<Obj>({});
  const append = ds && ["reference", "material", "iso"].includes(kind);
  function change(k, v) {
    V(null);
    A({ ...args, [k]: v });
  }
  function send(confirm = false) {
    run(async () => {
      const body = new FormData();
      body.append("file", file!);
      body.append("mapping", JSON.stringify(map));
      const result = await api(
        "references/import?" +
          new URLSearchParams({
            ...args,
            token: preview?.token || "",
            kind,
            confirm,
            dataset: append ? ds.id : 0,
            scope: ["weekly", "iso"].includes(kind) ? p.id : 0,
          }),
        body,
      );
      if (confirm) {
        choose(result);
        close();
      } else V(result);
    }, confirm);
  }
  return (
    <Modal
      title={append ? "Import into " + ds.name : "Import " + kind + " snapshot"}
      close={close}
    >
      <div className="stack">
        <p>
          Excel imports use cached results. Duplicate or blank headings show
          column letters. The import never runs macros. Updates replace mapped
          cells, including mapped blanks.
        </p>
        <input
          type="file"
          accept=".xlsx,.xlsm,.csv,.tsv"
          onChange={(e) => {
            F(e.target.files?.[0]);
            V(null);
            M({});
          }}
        />
        <div className="formGrid">
          <label>
            Paste Excel rows including headings
            <textarea
              onChange={(e) => {
                F(new File([e.target.value], "pasted.tsv"));
                V(null);
                M({});
              }}
            />
          </label>
          {append && (
            <>
              <label>
                Operation
                <select
                  value={args.mode}
                  onChange={(e) => change("mode", e.target.value)}
                >
                  <option value="add">Add only</option>
                  <option value="update">Bulk update</option>
                  <option value="both">Add and update</option>
                </select>
              </label>
              <label>
                Match fields (defaults to configured keys)
                <select
                  multiple
                  value={args.keys.split(",")}
                  onChange={(e) =>
                    change(
                      "keys",
                      Array.from(e.target.selectedOptions, (x) => x.value).join(
                        ",",
                      ),
                    )
                  }
                >
                  {ds.fields.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
          {(append
            ? ["sheet", "header"]
            : ["name", "sheet", "header", "report_date", "description"]
          ).map((k) => (
            <label key={k}>
              {
                {
                  name: "Register name",
                  sheet: "Sheet (empty for first)",
                  header: "Header row",
                  report_date: "Report date",
                  description: "Report scope",
                }[k]
              }
              <input
                type={
                  k === "report_date"
                    ? "date"
                    : k === "header"
                      ? "number"
                      : "text"
                }
                value={args[k]}
                onChange={(e) => change(k, e.target.value)}
              />
            </label>
          ))}
        </div>
        <B disabled={!file} onClick={() => send()}>
          Read and preview
        </B>
        {preview && (
          <>
            {append && (
              <details open>
                <summary>Map source headings</summary>
                <div className="formGrid">
                  {ds.fields.map((f) => (
                    <label key={f.id}>
                      {f.label}
                      <select
                        value={
                          map[f.id] ??
                          ([f.label, ...(f.aliases || [])].find((k) =>
                            preview.names.includes(k),
                          ) ||
                            "")
                        }
                        onChange={(e) => {
                          M({ ...map, [f.id]: e.target.value });
                          V({ ...preview, dirty: true });
                        }}
                      >
                        <option value="">Unmapped</option>
                        <Options items={preview.names} />
                      </select>
                    </label>
                  ))}
                </div>
              </details>
            )}
            <p>
              {!!Object.keys(preview.unavailable || {}).length && (
                <strong>
                  Unavailable Excel results on{" "}
                  {Object.keys(preview.unavailable).length} rows. Check{" "}
                  {Array.from(
                    new Set(Object.values(preview.unavailable).flat()),
                  )
                    .slice(0, 8)
                    .join(", ")}
                  .{" "}
                </strong>
              )}
              {preview.valid} valid of {preview.total} · Duplicate lines{" "}
              {preview.duplicates.slice(0, 10).join(", ") || "none"} · Invalid
              lines {preview.errors.slice(0, 10).join(", ") || "none"}
            </p>
            {preview.updates > 0 && (
              <details open>
                <summary>{preview.updates} updates · first 50 changes</summary>
                {preview.changes.map((x) => (
                  <article key={x.line}>
                    Line {x.line} · #{x.id}
                    {ds.fields
                      .filter((f) => x.before[f.id] !== x.after[f.id])
                      .map((f) => (
                        <p key={f.id}>
                          {f.label} · {x.before[f.id] || "—"} →{" "}
                          {x.after[f.id] || "—"}
                        </p>
                      ))}
                  </article>
                ))}
              </details>
            )}
            {preview.preview.length > 0 && (
              <Table
                result={{
                  headers: Object.keys(preview.preview[0]),
                  rows: preview.preview.map(Object.values),
                }}
              />
            )}
            <B
              disabled={preview.dirty || preview.valid !== preview.total}
              onClick={() => send(true)}
            >
              Confirm import
            </B>
          </>
        )}
        {error && <div className="error">{error}</div>}
      </div>
    </Modal>
  );
}
export function Catalog(props: Obj) {
  const { db, page, p, me, scoped, run } = props;
  const types =
    page === 5
      ? ["material"]
      : page === 14
        ? ["iso"]
        : page === 15
          ? ["drawing", "history"]
          : ["reference", "weekly"];
  const [kind, K] = useState(types[0]),
    [id, I] = useState(0),
    [modal, M] = useState(""),
    [chosen, T] = useState<any>(),
    [query, Q] = useState<any>({ page: 0, q: "" }),
    [revision, R] = useState(0);
  const options = db.datasets.filter(
    (x) => x.kind === kind && (!x.scope || x.scope === scoped || !scoped),
  );
  const ds = options.find((x) => x.id === id) || options[0];
  const spec = { source: ds?.id, ...query };
  const { result, error } = useData(
    "report",
    ds ? { ...spec, refresh: revision } : null,
  );
  function choose(i) {
    I(i);
    T(null);
    Q({ page: 0, q: "" });
  }
  function close() {
    M("");
    T(null);
    R(revision + 1);
  }
  const edit =
    me.permissions.includes("edit") &&
    (me.permissions.includes("admin") ||
      (ds?.details.adminOnly !== "yes" &&
        !["ndt", "spec", "wps", "welder"].includes(ds?.details.role))) &&
    ["reference", "iso", "material"].includes(kind);
  const admin = me.permissions.includes("admin");
  const common = { ...props, kind, ds, choose, close };
  return (
    <div className="stack">
      <article className="panel">
        <div className="row toolbar flex-wrap">
          {types.length > 1 && (
            <select
              aria-label="Data type"
              value={kind}
              onChange={(e) => {
                K(e.target.value);
                choose(0);
              }}
            >
              {types.map((t) => (
                <option value={t} key={t}>
                  {
                    {
                      drawing: "Isometrics",
                      history: "Weld history",
                      reference: "Reference registers",
                      weekly: "Weekly sources",
                    }[t]
                  }
                </option>
              ))}
            </select>
          )}
          {ds && (
            <>
              <select
                aria-label="Dataset"
                value={ds.id}
                onChange={(e) => choose(+e.target.value)}
              >
                {options.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
              <input
                type="search"
                placeholder="Search all fields"
                value={query.q}
                onChange={(e) => {
                  T(null);
                  Q({ ...query, page: 0, q: e.target.value });
                }}
              />
            </>
          )}
          <div className="grow" />
          {ds?.details.role === "ndt" && (
            <select
              aria-label="NDT category"
              value={query.equals || ""}
              onChange={(e) =>
                Q({
                  ...query,
                  page: 0,
                  field: "n1",
                  equals: e.target.value || null,
                })
              }
            >
              <option value="">All NDT</option>
              <Options items={["RT", "MT", "PT", "UT", "PAUT"]} />
            </select>
          )}
          {admin && edit && (
            <>
              <B variant="outline" onClick={() => M("new")}>
                New register
              </B>
              {ds && (
                <B variant="outline" onClick={() => M("design")}>
                  Fields
                </B>
              )}
            </>
          )}
          {admin && (
            <B variant="outline" onClick={() => M("import")}>
              <FileUp />
              Import
            </B>
          )}
          {ds && edit && (
            <B onClick={() => M("add")}>
              <Plus />
              Add
            </B>
          )}
          {ds && me.permissions.includes("export") && (
            <B
              variant="outline"
              onClick={() => run(() => reportFile(spec, "xlsx"), false)}
            >
              <Download />
              Excel
            </B>
          )}
        </div>
        {ds && (
          <p className="sourceNote">
            {ds.details.sample ? "Workbook sample · " : ""}
            {ds.details.file} {ds.details.sheet} {ds.details.reportDate}{" "}
            {ds.details.scope} ·{" "}
            {ds.scope
              ? db.packages.find((x) => x.id === ds.scope)?.name
              : "Shared register"}
          </p>
        )}
        {!ds ? (
          <p className="empty">No register in this scope.</p>
        ) : error ? (
          <div className="error">{error}</div>
        ) : (
          <>
            <Table
              {...{ result }}
              chosen={chosen?.id}
              select={(i) => T(result.items[i])}
              sort={(i) => {
                const sort = ds.fields[i].id;
                Q({
                  ...query,
                  sort,
                  desc: query.sort === sort && !query.desc,
                  page: 0,
                });
              }}
            />
            {result && (
              <Pager
                page={query.page}
                set={(page) => Q({ ...query, page })}
                total={result.total}
              />
            )}
          </>
        )}
      </article>
      {chosen && ds && (
        <article>
          <div className="row between">
            <h2>
              #{chosen.id} · Revision {chosen.revision}
            </h2>
            {edit && (
              <B onClick={() => M("edit")}>
                <Pencil />
                Edit and view history
              </B>
            )}
            <button onClick={() => T(null)}>Close</button>
          </div>
          <p>
            {chosen.origin.file} {chosen.origin.sheet}{" "}
            {chosen.origin.line && "· Row " + chosen.origin.line}
          </p>
          <div className="formGrid">
            {ds.fields.map((f) => (
              <div key={f.id}>
                <p>{f.label}</p>
                {chosen.data[f.id] || "—"}
              </div>
            ))}
          </div>
        </article>
      )}
      {["add", "edit"].includes(modal) && (
        <Editor {...common} row={modal === "edit" ? chosen : null} />
      )}
      {["new", "design"].includes(modal) && (
        <Definition {...common} ds={modal === "new" ? null : ds} />
      )}
      {modal === "import" && <Importer {...common} />}
    </div>
  );
}

function Source({ db, value, set }: Obj) {
  return (
    <select
      aria-label="Source"
      value={value}
      onChange={(e) => set(+e.target.value)}
    >
      <option value="0">Weld register · stored fields</option>
      {db.datasets.map((x) => (
        <option key={x.id} value={x.id}>
          {x.name}
        </option>
      ))}
    </select>
  );
}
function Plot({ result, mode, select }: Obj) {
  const vals = result.rows.map((r) => Number(r[1] || 0)),
    max = Math.max(1, ...vals.map(Math.abs)),
    sum = vals.reduce((a, b) => a + b, 0);
  const colors = [
    "#087984",
    "#459fc6",
    "#d9952f",
    "#866cc3",
    "#37a18c",
    "#cb654c",
  ];
  let pos = 0;
  const stops = vals
    .map((n, i) => {
      const from = pos;
      pos += sum ? (100 * n) / sum : 0;
      return colors[i % 6] + " " + from + "% " + pos + "%";
    })
    .join(",");
  if (!result.rows.length) return <p className="empty">No matching values</p>;
  return (
    <div className="plot">
      {mode === "Donut" && sum > 0 && vals.every((x) => x >= 0) && (
        <div
          className="donut"
          style={{ background: "conic-gradient(" + stops + ")" }}
        >
          <b>{sum.toLocaleString()}</b>
        </div>
      )}
      {mode === "Line" && vals.length > 1 && (
        <svg viewBox="0 0 500 120">
          <polyline
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            points={vals
              .map((v, i) =>
                [(i * 490) / (vals.length - 1) + 5, 60 - (55 * v) / max].join(
                  ",",
                ),
              )
              .join(" ")}
          />
        </svg>
      )}
      {result.rows.map((r, i) => (
        <button className="row" key={i} onClick={() => select(i)}>
          <span>{r[0] || "(blank)"}</span>
          <div className="grow">
            <div
              style={{
                background: colors[i % 6],
                width:
                  (mode === "Bars" ? (Math.abs(vals[i]) / max) * 100 : 4) + "%",
                height: 9,
              }}
            />
          </div>
          <b>{r[1] ?? "Unavailable"}</b>
        </button>
      ))}
    </div>
  );
}
const initial = {
  source: 0,
  q: "",
  group: "",
  pivot: "",
  measure: "",
  operation: "Count",
  page: 0,
  mode: "Table",
  columns: [],
  sort: "",
  desc: false,
  field: "",
  equals: null,
};
export function Reports({
  db,
  run,
  me,
  scoped,
  project,
  jump,
  initialReport,
}: Obj) {
  const [spec, S] = useState<Obj>(initialReport || initial),
    [name, N] = useState(""),
    [shared, H] = useState(false),
    [selected, T] = useState<any>(),
    [back, Bk] = useState<any>();
  const defs = db.designs.filter((x) => x.kind === "report");
  const cols = fields(db, spec.source),
    args = { ...spec, package: scoped || 0, project };
  const { result, error } = useData("report", args);
  function patch(x) {
    S({ ...spec, page: 0, ...x });
    T(null);
  }
  function drill(i) {
    if (spec.group) {
      Bk(spec);
      patch({
        filters: { ...spec.filters, [spec.group]: result.rows[i][0] },
        group: "",
        pivot: "",
        measure: "",
        mode: "Table",
      });
    } else if (!spec.source)
      jump(db.records.find((x) => x.id === result.items[i].id));
    else T(result.items[i]);
  }
  return (
    <div className="stack">
      <article className="stack">
        <div className="row flex-wrap">
          <Source
            db={db}
            value={spec.source}
            set={(source) => {
              S({ ...initial, source });
              T(null);
              Bk(null);
            }}
          />
          <select
            value=""
            aria-label="Saved reports"
            onChange={(e) => {
              const d = defs.find((x) => x.id === +e.target.value);
              if (d) {
                S(d.body);
                N(d.name);
                T(null);
                Bk(null);
              }
            }}
          >
            <option value="">Open saved report</option>
            {defs.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
                {x.shared ? " · Shared" : ""}
              </option>
            ))}
          </select>
          <input
            placeholder="Report name"
            value={name}
            onChange={(e) => N(e.target.value)}
          />
          {me.permissions.includes("admin") && (
            <label>
              <input
                type="checkbox"
                checked={shared}
                onChange={(e) => H(e.target.checked)}
              />
              Share
            </label>
          )}
          <B
            disabled={!name.trim() || !result}
            onClick={() =>
              run(() =>
                api("designs", {
                  kind: "report",
                  name,
                  body: { ...spec, page: 0 },
                  shared,
                }),
              )
            }
          >
            <Save />
            Save as new
          </B>
          <B
            variant="ghost"
            onClick={() => {
              S(initial);
              T(null);
              N("");
              Bk(null);
            }}
          >
            Reset
          </B>
        </div>
        <div className="row flex-wrap">
          <label>
            Search
            <input
              value={spec.q}
              onChange={(e) => patch({ q: e.target.value })}
            />
          </label>
          <FieldSelect
            cols={cols}
            title="Group by"
            blank="Individual rows"
            value={spec.group}
            set={(group) =>
              patch({
                group,
                pivot: "",
                operation: "Count",
                measure: "",
                mode: "Table",
              })
            }
          />
          {spec.group ? (
            <>
              <FieldSelect
                cols={cols}
                title="Pivot"
                blank="None"
                value={spec.pivot}
                set={(pivot) => patch({ pivot, mode: "Table" })}
              />
              <label>
                Calculation
                <select
                  value={spec.operation}
                  onChange={(e) =>
                    patch({
                      operation: e.target.value,
                      measure: "",
                      mode: "Table",
                    })
                  }
                >
                  <Options items={["Count", "Distinct", "Sum", "Average"]} />
                </select>
              </label>
              {spec.operation !== "Count" && (
                <FieldSelect
                  cols={cols.filter(
                    (f) => spec.operation === "Distinct" || f.type === "Number",
                  )}
                  title="Measure"
                  value={spec.measure}
                  set={(measure) => patch({ measure })}
                />
              )}
              {!spec.pivot && (
                <label>
                  Display
                  <select
                    value={spec.mode}
                    onChange={(e) => patch({ mode: e.target.value })}
                  >
                    <Options
                      items={[
                        "Table",
                        "Bars",
                        "Line",
                        ...(spec.operation === "Count" ? ["Donut"] : []),
                      ]}
                    />
                  </select>
                </label>
              )}
            </>
          ) : (
            <>
              <FieldSelect
                title="Sort"
                cols={cols}
                value={spec.sort}
                set={(sort) => patch({ sort })}
              />
              <label>
                <input
                  type="checkbox"
                  checked={spec.desc}
                  onChange={(e) => patch({ desc: e.target.checked })}
                />
                Descending
              </label>
            </>
          )}
          {Object.entries(spec.filters || {}).map(([k, v]) => (
            <button
              className="link"
              key={k}
              onClick={() => {
                const filters = { ...spec.filters };
                delete filters[k];
                patch({ filters });
              }}
            >
              {cols.find((x) => x.id === k)?.label} = {String(v) || "(blank)"} ×
            </button>
          ))}
          <FieldSelect
            title="Exact filter"
            blank="All"
            cols={cols}
            value={spec.field}
            set={(field) => patch({ field, equals: field ? "" : null })}
          />
          {spec.field && (
            <label>
              Equals
              <input
                value={spec.equals}
                onChange={(e) => patch({ equals: e.target.value })}
              />
            </label>
          )}
        </div>
        {!spec.group && (
          <details>
            <summary>Output fields · {spec.columns.length || "All"}</summary>
            <div className="formGrid">
              {cols.map((c) => (
                <label key={c.id}>
                  <input
                    type="checkbox"
                    checked={spec.columns.includes(c.id)}
                    onChange={(e) =>
                      patch({
                        columns: e.target.checked
                          ? [...spec.columns, c.id]
                          : spec.columns.filter((k) => k !== c.id),
                      })
                    }
                  />
                  {c.label}
                </label>
              ))}
            </div>
          </details>
        )}
        <p>
          One row per current record in the selected source. No revision or
          candidate joins. Blank measures are excluded from distinct values and
          averages. Select a group to inspect its rows.
        </p>
      </article>
      {back && (
        <button
          className="link"
          onClick={() => {
            S(back);
            Bk(null);
            T(null);
          }}
        >
          ← Return to summary
        </button>
      )}
      {error ? (
        <div className="error">{error}</div>
      ) : (
        result && (
          <article className="panel">
            <div className="row toolbar">
              <b>{result.total} source records</b>
              <div className="grow" />
              {me.permissions.includes("export") &&
                ["xlsx", "csv"].map((x) => (
                  <B
                    variant="outline"
                    key={x}
                    onClick={() => run(() => reportFile(args, x), false)}
                  >
                    <Download />
                    {x.toUpperCase()}
                  </B>
                ))}
            </div>
            {spec.mode === "Table" ? (
              <Table result={result} select={drill} />
            ) : (
              <Plot mode={spec.mode} result={result} select={drill} />
            )}
            {!spec.group && (
              <Pager
                page={spec.page}
                set={(page) => patch({ page })}
                total={result.total}
              />
            )}
          </article>
        )
      )}
      {selected && (
        <article>
          <h2>Source #{selected.id}</h2>
          <p>
            {selected.origin.file} · {selected.origin.sheet} ·{" "}
            {selected.origin.line}
          </p>
          <div className="formGrid">
            {cols.map((c) => (
              <div key={c.id}>
                <p>{c.label}</p>
                {selected.data[c.id]}
              </div>
            ))}
          </div>
        </article>
      )}
    </div>
  );
}

export function Reconcile({ db, scoped, project }: Obj) {
  const [left, L] = useState(0),
    [right, R] = useState(
      db.datasets.find((x) => x.kind === "history")?.id || 0,
    ),
    [pairs, P] = useState<any[]>([["", "", "Key"]]),
    [page, S] = useState(0);
  const base = { project, package: scoped || 0, size: 30 };
  const body = pairs.every((x) => x[0] && x[1])
    ? {
        left: { ...base, source: left, page },
        right: { ...base, source: right },
        keys: pairs.filter((x) => x[2] === "Key").map((x) => x.slice(0, 2)),
        compare: pairs.filter((x) => x[2] !== "Key").map((x) => x.slice(0, 2)),
      }
    : null;
  const { result, error } = useData("compare", body);
  function update(next) {
    S(0);
    P(next);
  }
  const a = fields(db, left),
    b = fields(db, right);
  return (
    <div className="stack">
      <article className="stack">
        <h2>Read-only comparison</h2>
        <div className="row">
          <Source
            db={db}
            value={left}
            set={(v) => {
              L(v);
              update([["", "", "Key"]]);
            }}
          />
          →
          <Source
            db={db}
            value={right}
            set={(v) => {
              R(v);
              update([["", "", "Key"]]);
            }}
          />
        </div>
        {pairs.map((x, i) => (
          <div key={i} className="row flex-wrap">
            {[a, b].map((cols, j) => (
              <FieldSelect
                key={j}
                cols={cols}
                value={x[j]}
                set={(v) =>
                  update(
                    pairs.map((pair, n) =>
                      n === i ? pair.map((z, t) => (t === j ? v : z)) : pair,
                    ),
                  )
                }
              />
            ))}
            <b>{x[2]}</b>
            {i > 0 && (
              <button onClick={() => update(pairs.filter((_, n) => i !== n))}>
                Remove
              </button>
            )}
          </div>
        ))}
        <div className="row">
          <B
            variant="outline"
            onClick={() => update([...pairs, ["", "", "Key"]])}
          >
            Add key
          </B>
          <B
            variant="outline"
            onClick={() => update([...pairs, ["", "", "Compare"]])}
          >
            Compare field
          </B>
        </div>
        <p>
          Exact text comparison against the selected snapshot only. Missing
          results do not establish absence in EIDA. Up to six candidates are
          shown per source row.
        </p>
      </article>
      {error && <div className="error">{error}</div>}
      {result && (
        <article className="panel">
          <Pager total={result.total} page={page} set={S} size={30} />
          {result.items.map((x) => (
            <details key={x.left.id}>
              <summary>
                {x.key.join(" / ")} · {x.state}
              </summary>
              <div className="p-3">
                <p>
                  Source #{x.left.id} · {JSON.stringify(x.left.origin)}
                </p>
                {x.right.map((y) => (
                  <div key={y.id}>
                    <p>
                      Reference #{y.id} · {JSON.stringify(y.origin)}
                    </p>
                    <table>
                      <tbody>
                        {pairs.map(([f, g], i) => (
                          <tr key={i}>
                            <td>{a.find((c) => c.id === f)?.label}</td>
                            <td>{x.left.data[f]}</td>
                            <td>{b.find((c) => c.id === g)?.label}</td>
                            <td
                              className={
                                x.left.data[f] !== y.data[g] ? "changed" : ""
                              }
                            >
                              {y.data[g]}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ))}
              </div>
            </details>
          ))}
        </article>
      )}
    </div>
  );
}
function ChooseLink({ db, r, kind, change, value, title }: Obj) {
  const datasets = db.datasets.filter(
    (d) => d.kind === kind && (!d.scope || d.scope === r.package),
  );
  const [id, I] = useState(value?.dataset || datasets[0]?.id),
    [q, Q] = useState("");
  const { result, error } = useData(
    "report",
    id ? { source: id, q, size: 25 } : null,
  );
  const ds = datasets.find((d) => d.id === id);
  if (!ds) return <p>{title} · No applicable register</p>;
  return (
    <details>
      <summary>
        {title} · {value ? "#" + value.id + " r" + value.revision : "Unlinked"}
      </summary>
      {value && (
        <>
          <dl>
            {ds.fields
              .filter((f) => value.data[f.id])
              .map((f) => (
                <div key={f.id}>
                  <dt>{f.label}</dt>
                  <dd>{value.data[f.id]}</dd>
                </div>
              ))}
          </dl>
          <button className="link" onClick={() => change(null)}>
            Unlink
          </button>
        </>
      )}
      <select
        value={id}
        onChange={(e) => {
          I(+e.target.value);
          change(null);
        }}
      >
        {datasets.map((d) => (
          <option key={d.id} value={d.id}>
            {d.name}
          </option>
        ))}
      </select>
      <input
        value={q}
        onChange={(e) => Q(e.target.value)}
        placeholder="Search all fields"
      />
      {error && <p>{error}</p>}
      <p>Manual choice · showing up to 25 of {result?.total || 0}</p>
      {result?.items.map((item) => (
        <button
          key={item.id}
          className="candidate"
          onClick={() => change({ ...item, dataset: id })}
        >
          #{item.id} ·{" "}
          {Object.values(item.data).filter(Boolean).slice(0, 6).join(" · ")}
        </button>
      ))}
    </details>
  );
}
export function Relationships({ db, r, run, me, changes }: Obj) {
  const [adding, add] = useState<any>();
  const [links, L] = useState<Obj>(r.context?.links || {}),
    [category, C] = useState(r.context?.category || "");
  if (r.context?.archived)
    return (
      <p>
        Historical snapshot · {r.context.file} / {r.context.sheet} / row{" "}
        {r.context.line}. Select Reprocess to start a working revision.
      </p>
    );
  return (
    <div className="stack">
      <p>
        {r.context?.file} {r.context?.sheet}{" "}
        {r.context?.line && "· Row " + r.context.line}
      </p>
      <label>
        Joint category
        <input
          placeholder={r.classification || "Automatic"}
          list="cats"
          value={category}
          onChange={(e) => C(e.target.value)}
        />
      </label>
      <datalist id="cats">
        <Options items={["Branched", "Unbranched"]} />
      </datalist>
      {r.sides && <ProcessingReview {...{ r, links, L, db, me, run, add }} />}
      {adding && <Editor ds={adding} run={run} close={() => add(null)} />}
      {["material_from", "material_to", "iso"].map((k, i) =>
        r.sides && i < 2 ? null : (
          <ChooseLink
            key={k}
            title={["From material", "To material", "ISO correction"][i]}
            db={db}
            r={r}
            kind={i === 2 ? "iso" : "material"}
            value={links[k]}
            change={(v) => L({ ...links, [k]: v })}
          />
        ),
      )}
      <p>
        References preserve the selected revision. This does not replace source
        values or verify an engineering match.
      </p>
      {me.permissions.includes("edit") && (
        <B
          disabled={!!changes}
          onClick={() => {
            if (
              confirm(
                "Confirm these references and reset workflow status for review?",
              )
            )
              run(() =>
                api("links/" + r.id, {
                  revision: r.revision,
                  versions: Object.fromEntries(
                    Object.entries(links)
                      .filter(([, v]) => v)
                      .map(([k, v]) => [k, v.revision]),
                  ),
                  category,
                  ...Object.fromEntries(
                    Object.entries(links).map(([k, v]) => [k, v?.id ?? null]),
                  ),
                }),
              );
          }}
        >
          Confirm references
        </B>
      )}
    </div>
  );
}

export function Navigation({ defaults, icons, db, run }: Obj) {
  const active = db.designs.find((d) => d.kind === "navigation"),
    [items, S] = useState<any[]>(active?.body.items || defaults),
    [preview, V] = useState(false);
  const changes = db.events.filter(
    (e) => e.changes.kind === "navigation" && e.changes.after?.items,
  );
  function patch(i, x) {
    S(items.map((m, n) => (n === i ? { ...m, ...x } : m)));
  }
  return (
    <article className="stack">
      <h2>Module library</h2>
      <p>
        Display labels and icons use permanent module IDs. Hiding a shortcut
        does not grant or revoke data permissions.
      </p>
      <table>
        <thead>
          <tr>
            <th>Module</th>
            <th>Display name</th>
            <th>Description</th>
            <th>Icon</th>
            <th>Show</th>
            <th>Order</th>
          </tr>
        </thead>
        <tbody>
          {items.map((m, i) => {
            const Icon = icons[m.icon];
            return (
              <tr key={m.id}>
                <td>{defaults.find((x) => x.id === m.id).title}</td>
                <td>
                  <input
                    value={m.title}
                    onChange={(e) => patch(i, { title: e.target.value })}
                  />
                </td>
                <td>
                  <input
                    value={m.description || ""}
                    onChange={(e) => patch(i, { description: e.target.value })}
                  />
                </td>
                <td>
                  <div className="row">
                    <Icon />
                    <select
                      value={m.icon}
                      onChange={(e) => patch(i, { icon: +e.target.value })}
                    >
                      {defaults.map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.title}
                        </option>
                      ))}
                    </select>
                  </div>
                </td>
                <td>
                  <input
                    type="checkbox"
                    disabled={[0, 13].includes(m.id)}
                    checked={!m.hidden}
                    onChange={(e) => patch(i, { hidden: !e.target.checked })}
                  />
                </td>
                <td>
                  <button
                    disabled={!i}
                    onClick={() => {
                      const next = [...items];
                      next.splice(i - 1, 0, ...next.splice(i, 1));
                      S(next);
                    }}
                  >
                    ↑
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <B onClick={() => V(true)}>Preview navigation</B>
      {preview && (
        <Modal title="Publish shared navigation" close={() => V(false)}>
          <div className="stack">
            {items.map((m) => (
              <p key={m.id}>
                {active?.body.items.find((x) => x.id === m.id)?.title ||
                  defaults.find((x) => x.id === m.id).title}{" "}
                → {m.title} {m.hidden ? " · Hidden" : ""}
              </p>
            ))}
            <B
              onClick={() => {
                V(false);
                run(() =>
                  api("designs", {
                    name: "Workspace",
                    kind: "navigation",
                    body: { items },
                    shared: true,
                    id: active?.id,
                    version: active?.version,
                  }),
                );
              }}
            >
              Publish
            </B>
          </div>
        </Modal>
      )}
      {changes.map((e) => (
        <button
          className="link"
          key={e.id}
          onClick={() => S(e.changes.after.items)}
        >
          Load revision {e.changes.revision} · {date(e.time)}
        </button>
      ))}
    </article>
  );
}
export function DashboardWidgets({
  db,
  me,
  project,
  scoped,
  run,
  openReport,
}: Obj) {
  const [edit, V] = useState(false);
  const saved =
    db.designs.find((x) => x.kind === "dashboard" && !x.shared) ||
    db.designs.find((x) => x.kind === "dashboard");
  const [items, S] = useState<Obj[]>(saved?.body.items || []);
  const reports = db.designs.filter((x) => x.kind === "report");
  function publish(shared) {
    const old = db.designs.find(
      (x) => x.kind === "dashboard" && x.shared === shared,
    );
    run(() =>
      api("designs", {
        kind: "dashboard",
        name: "Dashboard",
        shared,
        id: old?.id,
        version: old?.version,
        body: { items },
      }),
    );
    V(false);
  }
  return (
    <>
      <div className="row between">
        <h2>Workspace</h2>
        <button className="link" onClick={() => V(!edit)}>
          {edit ? "Close editor" : "Customize dashboard"}
        </button>
      </div>
      {edit && (
        <article className="stack">
          <p>
            Add a saved report as a live widget. Shared dashboards require
            shared reports.
          </p>
          <div className="row flex-wrap">
            {reports.map((x) => (
              <B
                key={x.id}
                variant="outline"
                onClick={() => S([...items, { id: x.id, wide: false }])}
              >
                + {x.name}
              </B>
            ))}
            {!reports.length && (
              <B onClick={() => openReport(null)}>Create report</B>
            )}
          </div>
          <div className="row">
            <B onClick={() => publish(false)}>Save personal layout</B>
            {me.permissions.includes("admin") && (
              <B
                disabled={items.some(
                  (i) => !reports.find((r) => r.id === i.id)?.shared,
                )}
                onClick={() => publish(true)}
              >
                Publish standard layout
              </B>
            )}
          </div>
        </article>
      )}
      {items.length > 0 && (
        <div className="widgetGrid">
          {items.map((item, i) => {
            const d = reports.find((r) => r.id === item.id);
            return (
              <article
                key={i}
                style={{ gridColumn: item.wide ? "1/-1" : "auto" }}
              >
                {edit && (
                  <div className="row">
                    <button
                      disabled={!i}
                      onClick={() => {
                        const n = [...items];
                        n.splice(i - 1, 0, ...n.splice(i, 1));
                        S(n);
                      }}
                    >
                      Move up
                    </button>
                    <button
                      onClick={() =>
                        S(
                          items.map((x, j) =>
                            i === j ? { ...x, wide: !x.wide } : x,
                          ),
                        )
                      }
                    >
                      Resize
                    </button>
                    <button onClick={() => S(items.filter((_, n) => n !== i))}>
                      Remove
                    </button>
                  </div>
                )}
                {d ? (
                  <Widget {...{ d, project, scoped, openReport }} />
                ) : (
                  <p>Report unavailable</p>
                )}
              </article>
            );
          })}
        </div>
      )}
    </>
  );
}
function Widget({ d, project, scoped, openReport }: Obj) {
  const { result, error } = useData("report", {
    ...d.body,
    project,
    package: scoped || 0,
    page: 0,
    size: 10,
  });
  return (
    <>
      <button className="link" onClick={() => openReport(d.body)}>
        {d.name} ↗
      </button>
      {error && <p>{error}</p>}
      {result && (
        <>
          <h1>{result.total.toLocaleString()} records</h1>
          {d.body.mode === "Table" ? (
            <Table result={result} select={() => openReport(d.body)} />
          ) : (
            <Plot
              result={result}
              mode={d.body.mode}
              select={(i) =>
                openReport({
                  ...d.body,
                  field: d.body.group,
                  equals: result.rows[i][0],
                  group: "",
                  pivot: "",
                  mode: "Table",
                })
              }
            />
          )}
        </>
      )}
    </>
  );
}
