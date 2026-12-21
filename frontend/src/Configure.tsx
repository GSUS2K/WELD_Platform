import { ProcessingSettings } from "./Processing";
import { useState } from "react";
import { useUnsaved, api, B, Options, date, type Obj } from "./ui";
export default function Configure({ p, page, run, db, K, J, events }: Obj) {
  const [incoming, Incoming] = useState<any>(null);
  const [preview, Preview] = useState<any>(null);
  const [cfg, setConfig] = useState<Obj>(p?.config || {}),
    [kind, Kd] = useState("weld"),
    [sample, S] = useState("{}"),
    [output, O] = useState(""),
    [field, F] = useState(""),
    [op, P] = useState("=="),
    [value, V] = useState(""),
    [project, U] = useState(p?.project || 0);
  useUnsaved(
    [6, 7, 8].includes(page) &&
      JSON.stringify(cfg) !== JSON.stringify(p?.config),
  );
  function G(next) {
    Preview(null);
    setConfig(next);
  }
  const save = (c = cfg) =>
    run(() => api("config/" + p.id + "?version=" + p.version, c));
  const fields = cfg.weld?.map((c) => c.name) || [];
  function patch(key, i, change) {
    G({
      ...cfg,
      [key]: cfg[key].map((c, j) => (j === i ? { ...c, ...change } : c)),
    });
  }
  function remove(key, i) {
    if (confirm("Remove from draft?"))
      G({ ...cfg, [key]: cfg[key].filter((_, j) => i !== j) });
  }
  const fld = "FIELD(" + JSON.stringify(field) + ")";
  const condition =
    op === "BLANK"
      ? "BLANK(" + fld + ")"
      : fld + " " + op + " " + JSON.stringify(value);
  if (page === 1)
    return (
      <div className="stack">
        <article className="stack">
          <h2>Projects and packages</h2>
          <div className="row">
            <select value={project} onChange={(e) => U(+e.target.value)}>
              {Object.entries(db.projects).map(([k, v]) => (
                <option key={k} value={k}>
                  {String(v)}
                </option>
              ))}
            </select>
            {["Project", "Package"].map((x) => (
              <B
                key={x}
                onClick={() => {
                  const name = prompt("New " + x + " name");
                  if (name)
                    run(() =>
                      api("create", {
                        name,
                        project: x === "Project" ? 0 : project,
                      }),
                    );
                }}
              >
                Add {x.toLowerCase()}
              </B>
            ))}
          </div>
          {db.packages
            .filter((x) => x.project === project)
            .map((x) => (
              <div key={x.id} className="row">
                <b>{x.name}</b> · v{x.version}
                <B
                  variant="outline"
                  onClick={() => {
                    J(project);
                    K(x.id);
                  }}
                >
                  {x.id === p?.id ? "Selected" : "Select"}
                </B>
                <button
                  className="link"
                  onClick={() => {
                    const name = prompt("Copy configuration into new package");
                    if (name)
                      run(() => api("create", { name, project, copy: x.id }));
                  }}
                >
                  Duplicate
                </button>
              </div>
            ))}
        </article>
        {p && (
          <article className="stack">
            <h2>
              {p.name} configuration · v{p.version}
            </h2>
            <a
              className="link"
              download={p.name + ".json"}
              href={
                "data:application/json;charset=utf-8," +
                encodeURIComponent(JSON.stringify(cfg, null, 2))
              }
            >
              Download configuration
            </a>
            <input
              type="file"
              accept=".json"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                Incoming(null);
                if (file)
                  run(async () => {
                    const c = JSON.parse(await file.text());
                    await api("test?package_id=" + p.id, { c, data: {} });
                    Incoming({
                      c,
                      id: p.id,
                      version: p.version,
                      name: file.name,
                    });
                  }, false);
              }}
            />
            {incoming?.id === p.id && incoming.version === p.version && (
              <section className="stack">
                <h3>Review {incoming.name}</h3>
                {Array.from(
                  new Set([
                    ...Object.keys(p.config),
                    ...Object.keys(incoming.c),
                  ]),
                )
                  .filter(
                    (k) =>
                      JSON.stringify(p.config[k]) !==
                      JSON.stringify(incoming.c[k]),
                  )
                  .map((k) => (
                    <details key={k}>
                      <summary>{k}</summary>
                      <pre>
                        {JSON.stringify(
                          { current: p.config[k], incoming: incoming.c[k] },
                          null,
                          2,
                        )}
                      </pre>
                    </details>
                  ))}
                <div className="row">
                  <B
                    onClick={() => {
                      if (
                        confirm(
                          "Publish this profile as a new version and revalidate affected records?",
                        )
                      )
                        save(incoming.c);
                    }}
                  >
                    Publish version
                  </B>
                  <B variant="outline" onClick={() => Incoming(null)}>
                    Cancel
                  </B>
                </div>
              </section>
            )}
            {events
              .filter(
                (x) =>
                  x.package === p.id &&
                  x.changes.after &&
                  ["Configuration saved", "Package created"].includes(x.action),
              )
              .map((x) => (
                <div key={x.id}>
                  v{x.changes.version} · {date(x.time)}{" "}
                  <button
                    className="link"
                    onClick={() => {
                      if (confirm("Restore as new version?"))
                        save(x.changes.after);
                    }}
                  >
                    Restore
                  </button>
                </div>
              ))}
          </article>
        )}
      </div>
    );
  if (page === 12)
    return (
      <article className="stack">
        <h2>Local accounts</h2>
        {db.users.map((u) => (
          <div key={u.name}>
            {u.name} · {u.role} · {u.scope.join(", ") || "All packages"}
          </div>
        ))}
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const f = new FormData(form);
            run(async () => {
              await api("users", {
                ...Object.fromEntries(f),
                scope: f.getAll("scope").map(Number),
              });
              form.reset();
            });
          }}
        >
          <input name="name" placeholder="Username" required />
          <input
            name="password"
            type="password"
            minLength={12}
            placeholder="Password · 12 characters minimum"
            required
          />
          <select name="role" defaultValue="Read only">
            <Options items={db.roles} />
          </select>
          <p>Limit to checked packages. Leave empty for global access.</p>
          {db.packages.map((x) => (
            <label key={x.id}>
              <input type="checkbox" name="scope" value={x.id} />{" "}
              {db.projects[x.project]} / {x.name}
            </label>
          ))}
          <B>Create user</B>
        </form>
      </article>
    );
  return (
    <article className="stack">
      <div className="row between">
        <h2>
          {p.name} · Configuration v{p.version}
        </h2>
        <div className="row flex-wrap">
          <select
            value=""
            onChange={(e) => {
              const item = db.designs.find((d) => d.id === +e.target.value);
              if (item && confirm("Replace current edits with this draft?"))
                G(item.body.config);
            }}
          >
            <option value="">Load draft</option>
            {(db?.designs || [])
              .filter((d) => d.kind === "draft" && d.body.package === p.id)
              .map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} · v{d.body.base}
                </option>
              ))}
          </select>
          <B
            variant="outline"
            onClick={() => {
              const name = prompt("Draft name");
              if (name)
                run(() =>
                  api("designs", {
                    kind: "draft",
                    name,
                    body: { package: p.id, base: p.version, config: cfg },
                  }),
                );
            }}
          >
            Save draft
          </B>
          <B
            onClick={() =>
              run(
                async () =>
                  Preview(
                    await api(
                      cfg.processing ? "test?package_id=" + p.id : "test",
                      { c: cfg, data: JSON.parse(sample) },
                    ),
                  ),
                false,
              )
            }
          >
            Preview & test
          </B>
        </div>
      </div>
      {preview && (
        <article className="stack">
          <h2>Review changes</h2>
          <div className="formGrid">
            {[p.config, cfg].map((v, i) => (
              <details key={i}>
                <summary>{i ? "Proposed" : "Current"}</summary>
                <pre>{JSON.stringify(v, null, 2)}</pre>
              </details>
            ))}
          </div>
          <pre>{JSON.stringify(preview, null, 2)}</pre>
          <div className="row">
            <B
              disabled={preview.issues.some((x) =>
                x[1].startsWith("Cannot evaluate"),
              )}
              onClick={() => {
                if (confirm("Publish this configuration for the package?")) {
                  Preview(null);
                  save();
                }
              }}
            >
              Publish configuration
            </B>
            <B variant="outline" onClick={() => Preview(null)}>
              Cancel
            </B>
          </div>
        </article>
      )}
      {page === 6 && (
        <>
          <select value={kind} onChange={(e) => Kd(e.target.value)}>
            <option value="weld">Weld & Overall Master fields</option>
            {!cfg.policy && (
              <option value="material">Package material fields</option>
            )}
          </select>
          <div className="overflow-auto">
            <table>
              <thead>
                <tr>
                  {[
                    "Permanent ID",
                    "Display name",
                    "Type",
                    "Key",
                    "Required",
                    "Editable",
                    "Visible",
                    "Export",
                    "Default",
                    "Choices (| separated)",
                    "Order",
                  ].map((k) => (
                    <th key={k}>{k}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {cfg[kind].map((c, i) => (
                  <tr key={i}>
                    <td>
                      <input
                        value={c.name}
                        disabled={p.config[kind].some((x) => x.name === c.name)}
                        onChange={(e) =>
                          patch(kind, i, { name: e.target.value })
                        }
                      />
                    </td>
                    <td>
                      <input
                        value={c.label ?? c.name}
                        placeholder={c.name}
                        onChange={(e) =>
                          patch(kind, i, { label: e.target.value })
                        }
                      />
                    </td>
                    <td>
                      <select
                        value={c.type || "Text"}
                        onChange={(e) =>
                          patch(kind, i, { type: e.target.value })
                        }
                      >
                        <Options items={["Text", "Number", "Date"]} />
                      </select>
                    </td>
                    {["key", "required", "editable", "visible", "export"].map(
                      (k) => (
                        <td key={k}>
                          <input
                            type="checkbox"
                            disabled={
                              !!cfg.policy && kind === "weld" && k === "key"
                            }
                            checked={c[k]}
                            onChange={(e) =>
                              patch(kind, i, { [k]: e.target.checked })
                            }
                          />
                        </td>
                      ),
                    )}
                    <td>
                      <input
                        value={c.default || ""}
                        onChange={(e) =>
                          patch(kind, i, { default: e.target.value })
                        }
                      />
                    </td>
                    <td>
                      <input
                        value={c.options.join("|")}
                        onChange={(e) =>
                          patch(kind, i, {
                            options: e.target.value
                              ? e.target.value.split("|")
                              : [],
                          })
                        }
                      />
                    </td>
                    <td>
                      <button
                        disabled={!i}
                        onClick={() => {
                          const a = [...cfg[kind]];
                          a.splice(i - 1, 0, ...a.splice(i, 1));
                          G({ ...cfg, [kind]: a });
                        }}
                      >
                        ↑
                      </button>{" "}
                      <button onClick={() => remove(kind, i)}>×</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <B
            variant="outline"
            onClick={() =>
              G({
                ...cfg,
                [kind]: [
                  ...cfg[kind],
                  {
                    name: "",
                    key: false,
                    required: false,
                    editable: true,
                    visible: true,
                    export: true,
                    options: [],
                  },
                ],
              })
            }
          >
            Add field
          </B>
          {kind === "weld" && !cfg.policy && (
            <div className="row">
              <label>
                Completion field
                <select
                  value={cfg.completion}
                  onChange={(e) => G({ ...cfg, completion: e.target.value })}
                >
                  <option value="">Unconfigured</option>
                  <Options items={fields} />
                </select>
              </label>
              <label>
                Exact value
                <input
                  placeholder="Any nonblank"
                  value={cfg.completeValue}
                  onChange={(e) => G({ ...cfg, completeValue: e.target.value })}
                />
              </label>
            </div>
          )}
          <p>
            Keys form a unique identifier within this package. Existing
            identities are locked after first import.
          </p>
        </>
      )}
      {page === 7 && (
        <>
          <h2>Saved import profiles</h2>
          <p>Save reusable source mappings in Weekly Imports.</p>
          {Object.entries(cfg.profiles).map(([name, o]) => (
            <details key={name}>
              <summary>{name}</summary>
              <pre>{JSON.stringify(o, null, 2)}</pre>
            </details>
          ))}
          {!cfg.policy && (
            <>
              <h2>Material match · all fields equal</h2>
              {cfg.match.map(([a, b], i) => (
                <div className="row" key={i}>
                  {[fields, cfg.material.map((c) => c.name)].map((opts, j) => (
                    <select
                      key={j}
                      value={j ? b : a}
                      onChange={(e) =>
                        G({
                          ...cfg,
                          match: cfg.match.map((pair, n) =>
                            n === i
                              ? j
                                ? [a, e.target.value]
                                : [e.target.value, b]
                              : pair,
                          ),
                        })
                      }
                    >
                      <option value="">Choose field</option>
                      <Options items={opts} />
                    </select>
                  ))}
                  <button onClick={() => remove("match", i)}>Remove</button>
                </div>
              ))}
              <B
                variant="outline"
                onClick={() => G({ ...cfg, match: [...cfg.match, ["", ""]] })}
              >
                Add weld / material pair
              </B>
            </>
          )}
          {cfg.processing ? (
            <ProcessingSettings
              db={db}
              p={p}
              cfg={cfg}
              set={G}
              fields={fields}
            />
          ) : (
            cfg.policy &&
            ["F02B03", "F02B04"].includes(p.name) && (
              <B
                onClick={() =>
                  run(async () => G(await api("processing/" + p.id)), false)
                }
              >
                Load processing defaults into draft
              </B>
            )
          )}
          {cfg.policy ? (
            <PolicyPanel
              cfg={cfg}
              fields={fields}
              set={G}
              designs={db?.designs || []}
              packageId={p.id}
            />
          ) : (
            <>
              <h2>EIDA export template</h2>
              <p>
                Paste exactly 49 heading and field pairs from Excel, tab
                separated in destination order. Leave empty until approved.
              </p>
              <textarea
                rows={8}
                value={cfg.eida.map((x) => x.join("\t")).join("\n")}
                onChange={(e) =>
                  G({
                    ...cfg,
                    eida: e.target.value
                      ? e.target.value.split("\n").map((x) => x.split("\t"))
                      : [],
                  })
                }
              />
            </>
          )}
        </>
      )}
      {page === 8 && (
        <>
          <div className="row flex-wrap">
            <select value={field} onChange={(e) => F(e.target.value)}>
              <option value="">Choose field</option>
              <Options items={fields} />
            </select>
            <select value={op} onChange={(e) => P(e.target.value)}>
              <Options items={["==", "!=", ">", "<", "BLANK"]} />
            </select>
            <input
              value={value}
              onChange={(e) => V(e.target.value)}
              placeholder="Compare text"
            />
            <B
              variant="outline"
              onClick={() =>
                G({
                  ...cfg,
                  rules: [
                    ...cfg.rules,
                    {
                      expression: field ? condition : "",
                      target: "",
                      active: false,
                      message: "",
                      severity: "Error",
                    },
                  ],
                })
              }
            >
              Add rule
            </B>
          </div>
          <p>
            FIELD("name") reads a value. IF(test, yes, no) chooses a result.
            Combine tests with AND, OR, NOT and BLANK. Use NUMBER for
            arithmetic, SIZE for inch fractions, UPPER and TRIM for text.
            Validation expressions must return true to pass.
          </p>
          {cfg.rules.map((r, i) => (
            <div className="stack border rounded-lg p-4" key={i}>
              <div className="row flex-wrap">
                <label>
                  <input
                    type="checkbox"
                    checked={r.active}
                    onChange={(e) =>
                      patch("rules", i, { active: e.target.checked })
                    }
                  />{" "}
                  Published on save
                </label>
                <select
                  value={r.target}
                  onChange={(e) =>
                    patch("rules", i, { target: e.target.value })
                  }
                >
                  <option value="">Validation</option>
                  <Options items={fields} />
                </select>
                {!r.target && (
                  <>
                    <select
                      value={r.severity}
                      onChange={(e) =>
                        patch("rules", i, { severity: e.target.value })
                      }
                    >
                      <Options items={["Error", "Warning", "Info"]} />
                    </select>
                    <input
                      value={r.message}
                      placeholder="Validation message"
                      onChange={(e) =>
                        patch("rules", i, { message: e.target.value })
                      }
                    />
                  </>
                )}
                <button onClick={() => remove("rules", i)}>Remove</button>
              </div>
              <input
                list="expressions"
                value={r.expression}
                onChange={(e) =>
                  patch("rules", i, { expression: e.target.value })
                }
              />
              <div className="row">
                {["AND", "OR", "NOT", "IF"].map((k) => (
                  <button
                    className="link"
                    key={k}
                    onClick={() =>
                      patch("rules", i, {
                        expression:
                          k +
                          "(" +
                          r.expression +
                          (k === "NOT"
                            ? ""
                            : k === "IF"
                              ? ', "yes", "no"'
                              : ", " + condition) +
                          ")",
                      })
                    }
                  >
                    {k}
                  </button>
                ))}
              </div>
            </div>
          ))}
          <datalist id="expressions">
            <Options
              items={fields.map((k) => "FIELD(" + JSON.stringify(k) + ")")}
            />
          </datalist>
          <label>
            Choose a test weld
            <select
              value=""
              onChange={(e) => {
                const r = db.records.find((x) => x.id === +e.target.value);
                if (r) {
                  Preview(null);
                  S(JSON.stringify(r.source, null, 2));
                }
              }}
            >
              <option value="">Select a record</option>
              {db.records
                .filter((x) => x.package === p.id && x.kind === "weld")
                .map((x) => (
                  <option key={x.id} value={x.id}>
                    #{x.id} · {x.data["Isometric No."]} {x.data["Weld No."]}
                  </option>
                ))}
            </select>
            Sample record (JSON)
            <textarea
              value={sample}
              onChange={(e) => {
                Preview(null);
                S(e.target.value);
              }}
            />
          </label>
          <B
            variant="outline"
            onClick={() =>
              run(
                async () =>
                  O(
                    JSON.stringify(
                      await api(
                        cfg.processing ? "test?package_id=" + p.id : "test",
                        { c: cfg, data: JSON.parse(sample) },
                      ),
                      null,
                      2,
                    ),
                  ),
                false,
              )
            }
          >
            Test enabled rules before saving
          </B>
          {output && <pre>{output}</pre>}
        </>
      )}
    </article>
  );
}

function PolicyPanel({ cfg, fields, set, designs, packageId }: Obj) {
  const a = cfg.policy;
  function update(patch) {
    set({ ...cfg, policy: { ...a, ...patch } });
  }
  const toggle = (list, x) =>
    list.includes(x) ? list.filter((y) => y !== x) : [...list, x];
  return (
    <>
      <h2>Weld identification · provisional</h2>
      <p>
        Project is included in every comparison. Choose the other fields.
        Possible matches require review. Weld IDs stay permanent.
      </p>
      <details>
        <summary>Project + {a.identity.join(" + ")}</summary>
        <div className="grid grid-cols-3 gap-2">
          {fields.map((k) => (
            <label key={k}>
              <input
                type="checkbox"
                checked={a.identity.includes(k)}
                onChange={() => update({ identity: toggle(a.identity, k) })}
              />
              {k}
            </label>
          ))}
        </div>
      </details>
      <h2>Welding information</h2>
      <div className="row flex-wrap">
        {Object.entries({
          original: "Original ISO",
          corrected: "Corrected ISO",
          root: "First welder",
          cap: "Second welder",
          date: "Welding date",
        }).map(([k, label]) => (
          <label key={k}>
            {label}
            <select
              value={a[k]}
              onChange={(e) => update({ [k]: e.target.value })}
            >
              <Options items={fields} />
            </select>
          </label>
        ))}
      </div>
      {Object.entries({
        normalizeSheet:
          "Use 1/3 for numeric sheet references like 1 of 3 when matching and exporting",
        fallback: "Copy first welder into a blank second field",
        reverseFallback: "Copy second welder into a blank first field",
        checkWelding: "Flag inconsistent welding information",
        visual: "Calculate Visual from the welding date",
      }).map(([k, label]) => (
        <label key={k}>
          <input
            type="checkbox"
            checked={a[k]}
            onChange={() => update({ [k]: !a[k] })}
          />
          {label}
        </label>
      ))}
      <h2>EIDA output · {a.applicable.length} applicable of 49</h2>
      <p>
        Blank excluded columns retain their positions. Output status is
        independent of client acceptance.
      </p>
      <div className="row flex-wrap">
        <label>
          Welded Visual
          <input
            value={a.visualValue}
            disabled={!a.visual}
            onChange={(e) => update({ visualValue: e.target.value })}
          />
        </label>
        <label>
          Output Status
          <input
            value={a.defaultStatus}
            onChange={(e) => update({ defaultStatus: e.target.value })}
          />
        </label>
        <label>
          Comments
          <select
            value={a.comments}
            onChange={(e) => update({ comments: e.target.value })}
          >
            <Options items={["Mapped", "Blank"]} />
          </select>
        </label>
      </div>
      <table>
        <thead>
          <tr>
            <th>Include</th>
            <th>Heading</th>
            <th>Working field</th>
            <th>Fixed override</th>
          </tr>
        </thead>
        <tbody>
          {cfg.eida.map(([h, f], i) => {
            const disabled = !a.applicable.includes(h);
            const automatic =
              (cfg.processing &&
                [
                  "Additional Weld",
                  "Type",
                  "Pipe Size",
                  "Material Desc (From)",
                  "Material Desc (To)",
                  "UT",
                  "MPi",
                  "DPi",
                  "X-Ray",
                  ...Object.keys(cfg.processing.inspection),
                ].includes(h)) ||
              h === "Status" ||
              (h === "Visual" && a.visual) ||
              (h === "Comments" && a.comments === "Blank");
            return (
              <tr key={h}>
                <td>
                  <input
                    type="checkbox"
                    aria-label={"Populate " + h}
                    checked={!disabled}
                    onChange={() =>
                      update({ applicable: toggle(a.applicable, h) })
                    }
                  />
                </td>
                <td>
                  {i + 1} · {h}
                </td>
                <td>
                  {automatic ? (
                    "Output policy"
                  ) : (
                    <select
                      disabled={disabled}
                      value={f}
                      onChange={(e) =>
                        set({
                          ...cfg,
                          eida: cfg.eida.map((pair, j) =>
                            i === j ? [h, e.target.value] : pair,
                          ),
                        })
                      }
                    >
                      <Options items={fields} />
                    </select>
                  )}
                </td>
                <td>
                  <input
                    aria-label={"Override " + h}
                    disabled={disabled || automatic}
                    value={a.constants[h] || ""}
                    onChange={(e) => {
                      const constants = { ...a.constants };
                      if (e.target.value) constants[h] = e.target.value;
                      else delete constants[h];
                      update({ constants });
                    }}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {designs
        .filter((d) => d.kind === "condition" && d.body.package === packageId)
        .map((d) => (
          <article key={d.id}>
            <b>
              {d.body.state} · {d.name}
            </b>
            <p>{d.body.description}</p>
          </article>
        ))}
    </>
  );
}
