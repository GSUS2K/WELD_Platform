import { useEffect, useState } from "react";
import { api, B, download, date, Options, type Obj } from "./ui";

function Submission({ db, book, run, close }: Obj) {
  const [method, M] = useState("Manual"),
    [reference, R] = useState(""),
    [when, W] = useState(""),
    [dataset, D] = useState(0),
    [keys, K] = useState<Obj>({});
  const reports = db.datasets.filter((d) => d.kind === "history");
  const report = reports.find((d) => d.id === dataset);
  const rows = db.records.filter(
    (r) => book.ids.includes(r.id) && r.status === "Exported",
  );
  const [ids, S] = useState(rows.map((r) => r.id));
  return (
    <article className="stack">
      <h2>Upload confirmation · {book.name}</h2>
      <p>
        Only confirm after the external upload. This records submission
        separately from acceptance.
      </p>
      <div className="row flex-wrap">
        <label>
          Method
          <select value={method} onChange={(e) => M(e.target.value)}>
            <Options items={["Manual", "Report"]} />
          </select>
        </label>
        <label>
          Submission date
          <input type="date" value={when} onChange={(e) => W(e.target.value)} />
        </label>
        <label>
          Supporting reference
          <input value={reference} onChange={(e) => R(e.target.value)} />
        </label>
        {method === "Report" && (
          <>
            <select
              aria-label="EIDA weld history"
              value={dataset}
              onChange={(e) => {
                D(+e.target.value);
                K({});
              }}
            >
              <option value="">Choose EIDA history</option>
              {reports.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} · {d.details.reportDate}
                </option>
              ))}
            </select>
            {report &&
              ["Isometric No.", "Sheet No.", "Weld No.", "Rev. No."].map(
                (h) => (
                  <label key={h}>
                    {h}
                    <select
                      value={keys[h] || ""}
                      onChange={(e) => K({ ...keys, [h]: e.target.value })}
                    >
                      <option value="">Select heading</option>
                      {report.fields.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.label}
                        </option>
                      ))}
                    </select>
                  </label>
                ),
              )}
          </>
        )}
      </div>
      <details>
        <summary>
          {ids.length} selected from {rows.length} exported records
        </summary>
        {rows.map((r) => (
          <label key={r.id}>
            <input
              type="checkbox"
              checked={ids.includes(r.id)}
              onChange={() =>
                S(
                  ids.includes(r.id)
                    ? ids.filter((i) => i !== r.id)
                    : [...ids, r.id],
                )
              }
            />
            #{r.id} · {r.upload["Isometric No."]} · {r.upload["Weld No."]}
          </label>
        ))}
      </details>
      <div className="row">
        <B variant="outline" onClick={close}>
          Leave exported
        </B>
        <B
          disabled={!ids.length || !reference.trim() || !when}
          onClick={() => {
            if (confirm("Record these uploads?"))
              run(async () => {
                await api("submission/" + book.export, {
                  ids,
                  method,
                  reference,
                  submitted: when,
                  dataset: method === "Report" ? dataset : 0,
                  keys:
                    method === "Report"
                      ? Object.fromEntries(
                          Object.entries(keys).filter(([, v]) => v),
                        )
                      : {},
                });
                close();
              });
          }}
        >
          Confirm uploaded
        </B>
      </div>
    </article>
  );
}

export default function Dispatch({ p, db, me, q, run, busy }: Obj) {
  const [combined, C] = useState(false),
    [repeat, R] = useState(false),
    [batch, A] = useState(0),
    [selected, S] = useState<number[]>([]),
    [preview, P] = useState<any>(),
    [book, H] = useState<any>(),
    [name, N] = useState("EIDA"),
    [page, G] = useState(0);
  const [previewPage, turn] = useState(0);
  useEffect(() => {
    P(null);
    G(0);
  }, [q]);
  const packs = db.packages.filter(
    (x) => x.project === p.project && (combined || x.id === p.id),
  );
  const rows = db.records.filter(
    (r) =>
      r.kind === "weld" &&
      packs.some((x) => x.id === r.package) &&
      (!batch || r.context.batch === batch) &&
      (!q ||
        [r.id, r.status, ...Object.values(r.data)]
          .join(" ")
          .toLowerCase()
          .includes(q.toLowerCase())),
  );
  const history = db.events.filter(
    (e) =>
      e.action === "Workbook exported" &&
      e.changes.kind === "eida" &&
      packs.some((x) => x.id === e.package),
  );
  function reset() {
    S([]);
    P(null);
    G(0);
  }
  const candidates = rows.filter((r) => selected.includes(r.id));
  function prepare(items) {
    const body = {
      revisions: Object.fromEntries(items.map((x) => [x.id, x.revision])),
      versions: Object.fromEntries(packs.map((x) => [x.id, x.version])),
      repeat,
    };
    run(async () => {
      const list = await api("dispatch", body);
      turn(0);
      P({
        body,
        list,
        include: list.filter((x) => !x.errors.length).map((x) => x.id),
      });
    }, false);
  }
  return (
    <div className="stack">
      {book && (
        <Submission
          key={book.export}
          {...{ book, db, run }}
          close={() => H(null)}
        />
      )}
      <article className="stack">
        <div className="row flex-wrap">
          <h2>{combined ? "Combined project export" : p.name + " · EIDA"}</h2>
          <label>
            <input
              type="checkbox"
              checked={combined}
              onChange={() => {
                C(!combined);
                A(0);
                reset();
              }}
            />
            Combine packages
          </label>
          <label>
            <input
              type="checkbox"
              checked={repeat}
              onChange={() => {
                R(!repeat);
                reset();
              }}
            />
            Allow explicit re-export
          </label>
          <select
            aria-label="Import batch"
            value={batch}
            onChange={(e) => {
              A(+e.target.value);
              reset();
            }}
          >
            <option value="0">All batches</option>
            {db.batches
              .filter((b) => b.closed && packs.some((x) => x.id === b.package))
              .map((b) => (
                <option key={b.id} value={b.id}>
                  #{b.id} · {b.name}
                </option>
              ))}
          </select>
        </div>
        <div className="row flex-wrap">
          <B
            disabled={!candidates.length || busy}
            onClick={() => prepare(candidates)}
          >
            Preview selected ({candidates.length})
          </B>
          <B
            variant="outline"
            disabled={!rows.length || busy}
            onClick={() => prepare(rows)}
          >
            Preview filtered ({rows.length})
          </B>
          <B variant="ghost" disabled={!page} onClick={() => G(page - 1)}>
            Previous
          </B>
          <span>Page {page + 1}</span>
          <B
            variant="ghost"
            disabled={(page + 1) * 50 >= rows.length}
            onClick={() => G(page + 1)}
          >
            Next
          </B>
        </div>
        {preview && (
          <article className="stack">
            <h2>
              {preview.include.length} included ·{" "}
              {preview.list.length - preview.include.length} excluded
            </h2>
            <p>
              Each package uses its published 49-column template. Output Status
              is independent of upload confirmation.
            </p>
            <div className="row">
              <B
                variant="ghost"
                disabled={!previewPage}
                onClick={() => turn(previewPage - 1)}
              >
                Previous results
              </B>
              Preview page {previewPage + 1}
              <B
                variant="ghost"
                disabled={(previewPage + 1) * 30 >= preview.list.length}
                onClick={() => turn(previewPage + 1)}
              >
                Next results
              </B>
            </div>
            <div className="overflow-auto max-h-96">
              <table>
                <thead>
                  <tr>
                    <th>Weld</th>
                    <th>Template</th>
                    <th>Result</th>
                    {Object.keys(preview.list[0].values).map((k) => (
                      <th key={k}>{k}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {preview.list
                    .slice(previewPage * 30, previewPage * 30 + 30)
                    .map((x) => (
                      <tr key={x.id}>
                        <td>#{x.id}</td>
                        <td>
                          {x.package} v{x.version}
                        </td>
                        <td>
                          {x.errors.length
                            ? "Excluded · " + x.errors.join(" · ")
                            : "Included"}{" "}
                          {x.warnings.join(" · ")}
                        </td>
                        {Object.values(x.values).map((v, i) => (
                          <td key={i}>{String(v)}</td>
                        ))}
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
            <div className="row">
              <input
                aria-label="Filename"
                value={name}
                onChange={(e) => N(e.target.value)}
              />
              <B
                disabled={!preview.include.length || busy}
                onClick={() => {
                  if (
                    confirm(
                      "Generate a workbook for the included records only?",
                    )
                  )
                    run(async () => {
                      const id = await api("dispatch", {
                        ...preview.body,
                        include: preview.include,
                        filename: name,
                      });
                      download(id, name + ".xlsx");
                      H({ export: id, ids: preview.include, name });
                      reset();
                    });
                }}
              >
                Generate Excel
              </B>
              <B variant="outline" onClick={() => P(null)}>
                Close preview
              </B>
            </div>
          </article>
        )}
        <table>
          <thead>
            <tr>
              <th>Weld ID</th>
              <th>Package</th>
              <th>ISO</th>
              <th>Sheet</th>
              <th>Weld</th>
              <th>Category</th>
              <th>Workflow</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(page * 50, page * 50 + 50).map((r) => (
              <tr key={r.id}>
                <td>
                  <label>
                    <input
                      type="checkbox"
                      checked={selected.includes(r.id)}
                      onChange={() => {
                        P(null);
                        S(
                          selected.includes(r.id)
                            ? selected.filter((i) => i !== r.id)
                            : [...selected, r.id],
                        );
                      }}
                    />
                    #{r.id}
                  </label>
                </td>
                <td>{packs.find((x) => x.id === r.package).name}</td>
                {["Isometric No.", "Sheet No.", "Weld No."].map((k) => (
                  <td key={k}>{r.upload[k]}</td>
                ))}
                <td>{r.classification}</td>
                <td>{r.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </article>
      <article>
        <h2>EIDA export history</h2>
        {history.map((e) => (
          <div className="row" key={e.id}>
            <button
              className="link"
              onClick={() => download(e.changes.export, e.changes.name)}
            >
              {e.changes.name} · {date(e.time)} ·{" "}
              {packs.find((x) => x.id === e.package)?.name}
            </button>
            {me.permissions.includes("approve") && (
              <button className="link" onClick={() => H(e.changes)}>
                Confirm upload
              </button>
            )}
          </div>
        ))}
      </article>
    </div>
  );
}
