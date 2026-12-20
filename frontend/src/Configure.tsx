import { useState } from "react";
import { useUnsaved, api, B, Options, date, type Obj } from "./ui";
export default function Configure({ p, page, run, db, K, J, events }: Obj) {
  const [cfg, G] = useState<Obj>(p?.config || {}),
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
                if (file && confirm("Replace current configuration from file?"))
                  run(async () =>
                    api(
                      "config/" + p.id + "?version=" + p.version,
                      JSON.parse(await file.text()),
                    ),
                  );
              }}
            />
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
        <B
          onClick={() => {
            if (
              confirm(
                "Save a new configuration revision? Active rules apply immediately.",
              )
            )
              save();
          }}
        >
          Save configuration
        </B>
      </div>
      {page === 6 && (
        <>
          <select value={kind} onChange={(e) => Kd(e.target.value)}>
            <option value="weld">Weld & Overall Master fields</option>
            <option value="material">Material fields</option>
          </select>
          <div className="overflow-auto">
            <table>
              <thead>
                <tr>
                  {[
                    "Name",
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
                        onChange={(e) =>
                          patch(kind, i, { name: e.target.value })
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
          {kind === "weld" && (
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
          <h2>EIDA export template</h2>
          <p>
            Paste exactly 49 heading and field pairs from Excel, tab separated
            in destination order. Leave empty until approved.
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
            arithmetic, UPPER and TRIM for text. Validation expressions must
            return true to pass.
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
            Sample record (JSON)
            <textarea value={sample} onChange={(e) => S(e.target.value)} />
          </label>
          <B
            variant="outline"
            onClick={() =>
              run(
                async () =>
                  O(
                    JSON.stringify(
                      await api("test", { c: cfg, data: JSON.parse(sample) }),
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
