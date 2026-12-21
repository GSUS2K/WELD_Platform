import { useState } from "react";
import { B, api, Options, badge, type Obj } from "./ui";

function ReportReview({ r, method, x, me, run }: Obj) {
  const [number, N] = useState(x.number),
    [value, V] = useState(x.value || x.suggested),
    [reuse, S] = useState(false);
  return (
    <details open={!x.value}>
      <summary>
        {method} · {x.value || "Confirmation required"}
      </summary>
      <p>Original · {x.original}</p>
      {x.options?.[number]?.suggestion && (
        <p>Suggested only · {x.options[number].suggestion}</p>
      )}
      {me.permissions.includes("review") && (
        <>
          <label>
            Original report
            <select
              value={number}
              onChange={(e) => {
                N(e.target.value);
                const option = x.options?.[e.target.value];
                V(option?.confirmed || option?.suggestion || "");
              }}
            >
              <option value="">Choose report</option>
              <Options items={x.numbers} />
            </select>
          </label>
          <label>
            Verified EIDA number
            <input value={value} onChange={(e) => V(e.target.value)} />
          </label>
          {me.permissions.includes("admin") && (
            <label>
              <input
                type="checkbox"
                checked={reuse}
                onChange={(e) => S(e.target.checked)}
              />
              Save to NDT Master
            </label>
          )}
          <B
            disabled={!number || !value.trim()}
            onClick={() => {
              if (
                confirm(
                  "Confirm verified report and reset workflow for review?",
                )
              )
                run(() =>
                  api("reports/confirm/" + r.id, {
                    revision: r.revision,
                    method,
                    number,
                    value,
                    reuse,
                  }),
                );
            }}
          >
            Confirm report
          </B>
        </>
      )}
    </details>
  );
}
export function ProcessingReview({ r, links, L, db, me, run, add }: Obj) {
  const c = db.packages.find((p) => p.id === r.package).config.processing;
  return (
    <div className="stack">
      <h3>
        {r.classification || "Classification required"} ·{" "}
        {r.upload.Type || "Unknown type"}
      </h3>
      <p>
        Incoming size · {r.originalSize || "—"}{" "}
        {r.classification === "Branched" &&
          " / Header · " + (r.headerSize || "Pending")}
      </p>
      {r.drawing && (
        <div>
          ISO · {r.drawing.original || "Missing"} →{" "}
          {r.drawing.identifier || "Unresolved"} · {r.drawing.method}
          <p>
            {r.drawing.report.name} {r.drawing.report.date}{" "}
            {r.drawing.report.scope}
          </p>
        </div>
      )}
      {badge(r.materialStatus)}
      {["from", "to"].map((side) => {
        const x = r.sides[side],
          field = "material_" + side,
          active = links[field];
        return (
          <section key={side}>
            <b>
              {side === "from" ? "From" : "To"} · {x.message}
            </b>
            <p>{x.explanation}</p>
            {x.createRequired && (
              <strong>
                Check for a header-size entry. If missing, create it manually in
                EIDA and the Material Master.
              </strong>
            )}
            {x.largest != null && <p>Largest eligible size · {x.largest}</p>}
            {x.selected && (
              <p>
                {x.selected.description} · {x.selected.size} ·{" "}
                {x.selected.issuer}
                <br />
                {x.selected.master} · #{x.selected.id} r{x.selected.revision}{" "}
                {x.selected.representation}
              </p>
            )}
            <select
              aria-label={side + " material"}
              value={active?.id || ""}
              disabled={!me.permissions.includes("edit")}
              onChange={(e) =>
                L({
                  ...links,
                  [field]:
                    x.items.find((i) => i.id === +e.target.value) || null,
                  ...(side === "from" && r.classification === "Branched"
                    ? { material_to: null }
                    : {}),
                })
              }
            >
              <option value="">Automatic · {x.items.length} eligible</option>
              {active && !x.items.some((i) => i.id === active.id) && (
                <option value={active.id}>
                  Invalid selection #{active.id}
                </option>
              )}
              {x.items.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.issuer} · {i.size} · {i.description} · #{i.id} r
                  {i.revision}
                </option>
              ))}
            </select>
          </section>
        );
      })}
      <small>
        Confirm a changed From size first. Review To again after recalculation.
      </small>
      {me.permissions.includes("edit") &&
        db.datasets
          .filter(
            (d) =>
              (d.details.role === "overall" &&
                (c.source === "Overall" || c.fallback)) ||
              (d.details.role === "package" &&
                d.scope === r.package &&
                c.source === "Package"),
          )
          .map((d) => (
            <button key={d.id} className="link" onClick={() => add(d)}>
              Add verified entry to {d.name}
            </button>
          ))}
      <small>
        Record representation and physical reference separately. Update EIDA
        manually.
      </small>
      {r.materialStatus !== "Match" && me.permissions.includes("admin") && (
        <button
          className="link"
          onClick={() => {
            const reason = prompt(
              "Enter a documented reason to authorize a material exception.",
            );
            if (reason)
              run(() =>
                api("waiver/" + r.id, { revision: r.revision, reason }),
              );
          }}
        >
          Authorize material exception
        </button>
      )}
      {Object.keys(r.ndt)
        .filter((k) => r.ndt[k].original)
        .map((method) => (
          <ReportReview
            key={method}
            {...{ r, method, x: r.ndt[method], me, run }}
          />
        ))}
      <small>
        Configured QCR and QAR output values are not inspection evidence.
      </small>
    </div>
  );
}

function JsonSetting({ label, value, save }: Obj) {
  const [text, T] = useState(JSON.stringify(value, null, 2)),
    [error, E] = useState("");
  return (
    <details>
      <summary>{label}</summary>
      <textarea rows={9} value={text} onChange={(e) => T(e.target.value)} />
      <B
        variant="outline"
        onClick={() => {
          try {
            save(JSON.parse(text));
            E("");
          } catch {
            E("Check JSON syntax");
          }
        }}
      >
        Apply to draft
      </B>
      {error && <p className="error">{error}</p>}
    </details>
  );
}

export function ProcessingSettings({ db, p, cfg, set, fields }: Obj) {
  const c = cfg.processing;
  const v = c.checks;
  function verify(patch) {
    update({ checks: { ...v, ...patch } });
  }
  const update = (patch) => set({ ...cfg, processing: { ...c, ...patch } });
  return (
    <article className="stack">
      {v && (
        <>
          <h2>Master validation and output formatting</h2>
          {["drawing", "iso"].map((role) => {
            const options = db.datasets.filter(
              (d) => d.kind === role && (!d.scope || d.scope === p.id),
            );
            const ds = options.find((d) => d.id === v[role]);
            return (
              <div className="row flex-wrap" key={role}>
                <label>
                  {role === "drawing"
                    ? "1 · EIDA drawing reference"
                    : "2 · ISO Master"}
                  <select
                    value={v[role]}
                    onChange={(e) => verify({ [role]: +e.target.value })}
                  >
                    <option value={0}>Unconfigured</option>
                    {options.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </label>
                {ds &&
                  ["Source", "Result"].map((k) => (
                    <label key={k}>
                      {k}
                      <select
                        value={v[role + k]}
                        onChange={(e) => verify({ [role + k]: e.target.value })}
                      >
                        {ds.fields.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                {ds?.details.reportDate} {ds?.details.scope}
              </div>
            );
          })}
          <details>
            <summary>Verification fields and severity</summary>
            {["wps", "revision", "shop"].map((k) => (
              <label key={k}>
                {k}
                <select
                  value={v[k]}
                  onChange={(e) => verify({ [k]: e.target.value })}
                >
                  <Options items={fields} />
                </select>
              </label>
            ))}
            {Object.keys(v.levels).map((k) => (
              <label key={k}>
                {k} · Welded
                <select
                  value={v.levels[k]}
                  onChange={(e) =>
                    verify({ levels: { ...v.levels, [k]: e.target.value } })
                  }
                >
                  <Options items={["Error", "Warning", "Info"]} />
                </select>
                Unwelded
                <select
                  value={v.unweldedLevels?.[k] || v.levels[k]}
                  onChange={(e) =>
                    verify({
                      unweldedLevels: {
                        ...v.unweldedLevels,
                        [k]: e.target.value,
                      },
                    })
                  }
                >
                  <Options items={["Error", "Warning", "Info"]} />
                </select>
              </label>
            ))}
          </details>
          <details>
            <summary>Export template · formats</summary>
            <label>
              <input
                type="checkbox"
                checked={v.stripRevisionZeros}
                onChange={(e) =>
                  verify({ stripRevisionZeros: e.target.checked })
                }
              />
              Remove leading zeros from numeric revisions
            </label>
            <label>
              <input
                type="checkbox"
                checked={v.normalizeShop}
                onChange={(e) => verify({ normalizeShop: e.target.checked })}
              />
              Normalize Shop or Field
            </label>
            <div className="formGrid">
              {[
                "Sheet No.",
                "Weld No.",
                "Isometric No.",
                "Pipe Size",
                "Date",
                "QCR Date",
                "QAR Date",
                "Weld Unique Id",
              ].map((k) => (
                <label key={k}>
                  {k}
                  <select
                    value={v.formats[k] || "Preserve"}
                    onChange={(e) =>
                      verify({ formats: { ...v.formats, [k]: e.target.value } })
                    }
                  >
                    <Options
                      items={
                        k.includes("Date")
                          ? [
                              "Preserve",
                              "YYYY-MM-DD",
                              "DD/MM/YYYY",
                              "MM/DD/YYYY",
                            ]
                          : [
                              "Preserve",
                              "Trim",
                              "Upper",
                              ...(k === "Pipe Size" ? ["Numeric"] : []),
                            ]
                      }
                    />
                  </select>
                </label>
              ))}
            </div>
          </details>
        </>
      )}
      <h2>Material selection and joint rules</h2>
      <div className="row flex-wrap">
        <label>
          Primary master
          <select
            value={c.source}
            onChange={(e) => update({ source: e.target.value })}
          >
            <Options items={["Overall", "Package"]} />
          </select>
        </label>
        {c.source === "Package" && (
          <label>
            <input
              type="checkbox"
              checked={c.fallback}
              onChange={(e) => update({ fallback: e.target.checked })}
            />
            Try Overall only when no eligible result exists
          </label>
        )}
        <label>
          <input
            type="checkbox"
            checked={c.requireLocation}
            onChange={(e) => update({ requireLocation: e.target.checked })}
          />
          Require location
        </label>
        <label>
          Issuer priority · comma separated
          <input
            value={c.priorities.join(",")}
            onChange={(e) =>
              update({
                priorities: e.target.value
                  .toUpperCase()
                  .split(",")
                  .map((x) => x.trim()),
              })
            }
          />
        </label>
      </div>
      <details>
        <summary>Working field mappings</summary>
        <div className="formGrid">
          {Object.keys(c.fields).map((k) => (
            <label key={k}>
              {k}
              <select
                value={c.fields[k]}
                onChange={(e) =>
                  update({ fields: { ...c.fields, [k]: e.target.value } })
                }
              >
                <Options items={fields} />
              </select>
            </label>
          ))}
        </div>
      </details>
      {Object.entries({
        restrictions: "Allowed issuers by location",
        material: "Material master field IDs",
        aliases: "Fitting aliases",
        olets: "Olet categories",
        types: "Joint classification and EIDA codes",
        combinations: "Directional FILLET pairs",
        inspection: "Welded QCR and QAR · $date uses welding date",
      }).map(([k, label]) => (
        <JsonSetting
          key={k + JSON.stringify(c[k])}
          label={label}
          value={c[k]}
          save={(v) => update({ [k]: v })}
        />
      ))}
      <details>
        <summary>Side checks and messages</summary>
        <p>
          Choose severity for welded joints first, then unwelded joints.
          Multiple eligible matches always require confirmation.
        </p>
        {Object.keys(c.messages).map((k) => (
          <div className="row" key={k}>
            <label>
              {k}
              <input
                value={c.messages[k]}
                onChange={(e) =>
                  update({ messages: { ...c.messages, [k]: e.target.value } })
                }
              />
            </label>
            {k !== "ok" && (
              <select
                aria-label={k + " welded"}
                value={c.severity[k]}
                onChange={(e) =>
                  update({ severity: { ...c.severity, [k]: e.target.value } })
                }
              >
                <Options items={["Error", "Warning", "Info"]} />
              </select>
            )}
            {k !== "ok" && (
              <label>
                Unwelded
                <select
                  value={c.unweldedSeverity?.[k] || "Info"}
                  onChange={(e) =>
                    update({
                      unweldedSeverity: {
                        ...c.unweldedSeverity,
                        [k]: e.target.value,
                      },
                    })
                  }
                >
                  <Options items={["Error", "Warning", "Info"]} />
                </select>
              </label>
            )}
          </div>
        ))}
      </details>
      <details>
        <summary>Weld numbering</summary>
        <p>
          @ matches letters, # matches digits, ? matches one letter. Separate
          alternatives with commas.
        </p>
        {["normal", "additional"].map((k) => (
          <label key={k}>
            {k}
            <input
              value={c[k].join(",")}
              onChange={(e) => update({ [k]: e.target.value.split(",") })}
            />
          </label>
        ))}
      </details>
      <details>
        <summary>NDT report conversion</summary>
        <p>
          Blank source prefixes disable suggestions. Use {"{year}"} for the
          configured year.
        </p>
        {Object.keys(c.reports).map((method) => (
          <div className="row flex-wrap" key={method}>
            <b>{method}</b>
            <label>
              Repair or retest fields
              <select
                multiple
                value={c.reports[method].additional || []}
                onChange={(e) =>
                  update({
                    reports: {
                      ...c.reports,
                      [method]: {
                        ...c.reports[method],
                        additional: Array.from(
                          e.target.selectedOptions,
                          (o) => o.value,
                        ),
                      },
                    },
                  })
                }
              >
                <Options
                  items={fields.filter((f) => f !== c.reports[method].field)}
                />
              </select>
            </label>
            {["field", "source", "year", "prefix"].map((k) => {
              const r = c.reports[method],
                change = (e) =>
                  update({
                    reports: {
                      ...c.reports,
                      [method]: { ...r, [k]: e.target.value },
                    },
                  });
              return (
                <label key={k}>
                  {k}
                  {k === "field" ? (
                    <select value={r[k]} onChange={change}>
                      <Options items={fields} />
                    </select>
                  ) : (
                    <input value={r[k]} onChange={change} />
                  )}
                </label>
              );
            })}
          </div>
        ))}
      </details>
    </article>
  );
}
