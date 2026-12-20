import { createRoot } from "react-dom/client";
import { useEffect, useState } from "react";
import {
  Layers3,
  LayoutDashboard,
  FolderKanban,
  Database,
  FileUp,
  Table2,
  Boxes,
  Columns3,
  Workflow,
  Braces,
  ShieldCheck,
  FileOutput,
  History,
  Users,
  Settings,
  PanelLeft,
  Search,
  Bell,
  Moon,
  Sun,
  LogOut,
  ArrowUpRight,
  CheckCircle2,
  AlertTriangle,
  Package,
  ArrowRight,
  RefreshCw,
  LockKeyhole,
  Activity,
  Plus,
  ChevronDown,
} from "lucide-react";
import "@fontsource-variable/inter";
import "./style.css";
import { api, B, badge, date, download, type Obj } from "./ui";
import { lazy, Suspense } from "react";
const Register = lazy(() => import("./Register"));
import Imports from "./Imports";
import Configure from "./Configure";
const pages = [
  "Dashboard",
  "Projects & Packages",
  "Overall Master",
  "Weekly Imports",
  "Weld Records",
  "Material Master",
  "Column Manager",
  "Mapping Manager",
  "Formula & Rule Builder",
  "Validation & Exceptions",
  "Export Manager",
  "Activity & Audit History",
  "User Management",
  "Settings",
];
const icons = [
  LayoutDashboard,
  FolderKanban,
  Database,
  FileUp,
  Table2,
  Boxes,
  Columns3,
  Workflow,
  Braces,
  ShieldCheck,
  FileOutput,
  History,
  Users,
  Settings,
];
const groups = {
  0: "Workspace",
  2: "Data management",
  6: "Configuration",
  9: "Quality & reporting",
  12: "Administration",
};
const logo = (
  <div className="logo">
    <span>
      <Layers3 size={23} />
    </span>
    <strong>WeldAuto</strong>
  </div>
);
function App() {
  const [me, M] = useState<Obj>({}),
    [db, D] = useState<Obj>(),
    [page, P] = useState(0),
    [pkg, K] = useState(0),
    [project, J] = useState(0),
    [q, Q] = useState(""),
    [busy, L] = useState(true),
    [error, E] = useState(""),
    [dark, H] = useState(localStorage.theme === "dark"),
    [compact, C] = useState(localStorage.compact === "true"),
    [mini, S] = useState(innerWidth < 1100);
  function leave() {
    return (
      !document.body.dataset.unsaved ||
      confirm("Leave and discard unsaved edits?")
    );
  }
  function go(i: number) {
    if (i !== page && !leave()) return;
    P(i);
    Q("");
    E("");
  }
  async function refresh() {
    const user = await api("session");
    M(user);
    D(user.name ? await api("state") : undefined);
  }
  async function run(fn: () => Promise<any>, reload = true) {
    L(true);
    E("");
    try {
      await fn();
      if (reload) await refresh();
    } catch (e) {
      E(String(e instanceof Error ? e.message : e));
    } finally {
      L(false);
    }
  }
  useEffect(() => {
    run(refresh, false);
    function keys(e: KeyboardEvent) {
      if (e.ctrlKey && e.key === "k") {
        e.preventDefault();
        document.getElementById("search")?.focus();
      }
    }
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, []);
  useEffect(() => {
    document.documentElement.className =
      (dark ? "dark " : "") + (compact ? "compact" : "");
    localStorage.theme = dark ? "dark" : "light";
    localStorage.compact = compact;
  }, [dark, compact]);
  const msg = error && (
    <div role="alert" className="error" onClick={() => E("")}>
      {error} ×
    </div>
  );
  if (!db)
    return (
      <main className="auth">
        <div className="authSide">
          {logo}
          <div>
            <div className="mark">
              <Layers3 size={82} />
            </div>
            <h1>
              Weld history
              <br />
              workspace
            </h1>
            <p>Trace materials, review revisions and manage exports.</p>
          </div>
          <small>LOCAL WORKSPACE</small>
        </div>
        <div className="center">
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              run(() =>
                api("login?first=" + !!me.setup + "&demo=" + f.has("demo"), {
                  name: f.get("name"),
                  password: f.get("password"),
                }),
              );
            }}
          >
            <LockKeyhole size={26} color="#2666ef" />
            <h1>
              {busy
                ? "Connecting…"
                : me.setup
                  ? "Create administrator"
                  : "Sign in to WeldAuto"}
            </h1>
            <p>
              {me.setup
                ? "Set up your private workspace on this computer."
                : "Enter your local account details."}
            </p>
            <label>
              Username
              <input required name="name" autoComplete="username" />
            </label>
            <label>
              Password
              <input
                type="password"
                required
                minLength={12}
                name="password"
                placeholder="At least 12 characters"
                autoComplete={me.setup ? "new-password" : "current-password"}
              />
            </label>
            {me.setup && (
              <label>
                <input type="checkbox" name="demo" /> Include synthetic training
                data
              </label>
            )}
            {msg}
            <B disabled={busy}>
              {me.setup ? "Create workspace" : "Sign in"}
              <ArrowRight />
            </B>
          </form>
        </div>
      </main>
    );
  const packs = db.packages.filter((x) => !project || project === x.project);
  const p = packs.find((x) => x.id === pkg) || packs[0];
  const scoped = [0, 1, 2, 11, 12, 13].includes(page) ? pkg : p?.id;
  const within = (x) =>
    scoped ? x.package === scoped : packs.some((y) => x.package === y.id);
  const rows = db.records.filter(within);
  const events = db.events.filter(
    (x) => within(x) || (!x.package && !scoped && !project),
  );
  const welds = rows.filter((x) => x.kind === "weld");
  const issues = welds.filter((x) => x.issues.some((y) => y[0] === "Error"));
  const props = {
    error,
    p,
    packs,
    db,
    me,
    rows,
    welds,
    issues,
    events,
    q,
    Q,
    go,
    page,
    run,
    E,
    compact,
    dark,
    scoped,
    K,
    J,
    busy,
  };
  const admin = me.permissions.includes("admin");
  return (
    <div className={"shell " + (mini ? "mini" : "")}>
      <aside>
        {logo}
        <nav>
          {pages.map((name, i) => {
            const Icon = icons[i];
            return (
              <div key={name}>
                {groups[i] && <small>{groups[i]}</small>}
                <button
                  className={i === page ? "active" : ""}
                  title={name}
                  onClick={() => go(i)}
                >
                  <Icon />
                  <span>{name}</span>
                </button>
              </div>
            );
          })}
        </nav>
        <div className="local">
          <i /> <span>Local workspace</span>
        </div>
      </aside>
      <section className="body">
        <header>
          <button aria-label="Toggle sidebar" onClick={() => S(!mini)}>
            <PanelLeft />
          </button>
          <div className="select">
            <FolderKanban />
            <select
              aria-label="Project"
              value={project}
              onChange={(e) => {
                if (leave()) {
                  J(+e.target.value);
                  K(0);
                }
              }}
            >
              <option value={0}>All projects</option>
              {Object.entries(db.projects).map(([k, v]) => (
                <option key={k} value={k}>
                  {String(v)}
                </option>
              ))}
            </select>
          </div>
          <div className="select">
            <Package />
            <select
              aria-label="Package"
              value={scoped || 0}
              onChange={(e) => {
                if (leave()) K(+e.target.value);
              }}
            >
              {[0, 1, 2, 11, 12, 13].includes(page) && (
                <option value={0}>All packages</option>
              )}
              {packs.map((x) => (
                <option key={x.id} value={x.id}>
                  {!project && Object.keys(db.projects).length > 1
                    ? db.projects[x.project] + " / "
                    : ""}
                  {x.name}
                </option>
              ))}
            </select>
          </div>
          <div className="grow" />
          <div className="search">
            <Search />
            <input
              id="search"
              placeholder="Search records…"
              value={q}
              onChange={(e) => {
                if (![2, 4, 5, 9, 10, 11].includes(page)) P(2);
                Q(e.target.value);
              }}
            />
            <kbd>Ctrl K</kbd>
          </div>
          <button title="Toggle theme" onClick={() => H(!dark)}>
            {dark ? <Sun /> : <Moon />}
          </button>
          <button
            className="relative"
            title={issues.length + " records with errors"}
            onClick={() => go(9)}
          >
            <Bell />
            {issues.length > 0 && <i />}
          </button>
          <button className="profile" onClick={() => go(13)}>
            <b>{me.name.slice(0, 2).toUpperCase()}</b>
            <span>
              {me.name}
              <p>{me.role}</p>
            </span>
            <ChevronDown />
          </button>
        </header>
        {busy && <div className="loading" />}
        <main>
          {msg}
          <div className="row between title">
            <div>
              <h1>{pages[page]}</h1>
              <p>
                {page === 0
                  ? "Weld history and processing overview"
                  : page === 2
                    ? "Historical and current welds across your workspace"
                    : p
                      ? db.projects[p.project] + " / " + p.name
                      : "Create a package to get started"}
              </p>
            </div>
            <div className="row">
              {packs.some((x) =>
                String(db.projects[x.project]).startsWith("Synthetic"),
              ) && <span className="badge amber">Synthetic data</span>}
              <B
                variant="outline"
                title="Refresh"
                disabled={!!document.body.dataset.unsaved}
                onClick={() => {
                  if (!document.body.dataset.unsaved) run(refresh, false);
                  else E("Finish editing before refreshing");
                }}
              >
                <RefreshCw />
              </B>
              {[0, 2, 4, 5].includes(page) && (
                <B onClick={() => go(3)}>
                  <FileUp />
                  Import Excel
                </B>
              )}
            </div>
          </div>
          {page === 0 ? (
            <Dashboard {...props} />
          ) : page === 13 ? (
            <article className="stack">
              <h2>
                {me.name} · {me.role}
              </h2>
              <label>
                <input
                  type="checkbox"
                  checked={dark}
                  onChange={() => H(!dark)}
                />{" "}
                Dark theme
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={compact}
                  onChange={() => C(!compact)}
                />{" "}
                Compact tables
              </label>
              <B
                onClick={() =>
                  run(async () => {
                    await api("logout", {});
                    go(0);
                    J(0);
                    K(0);
                  })
                }
              >
                <LogOut />
                Sign out
              </B>
            </article>
          ) : page === 11 ? (
            <HistoryList {...props} />
          ) : !p && page !== 1 && page !== 12 ? (
            <B onClick={() => go(1)}>Manage packages</B>
          ) : [2, 4, 5, 9, 10].includes(page) ? (
            <Suspense fallback={<article>Loading register...</article>}>
              <Register key={page + "-" + project + "-" + scoped} {...props} />
            </Suspense>
          ) : page === 3 ? (
            <Imports key={p.id} {...props} />
          ) : admin ? (
            <Configure key={page + "-" + p?.id + "-" + p?.version} {...props} />
          ) : (
            <article>Administrator access required.</article>
          )}
        </main>
      </section>
    </div>
  );
}
function Dashboard({ welds, events, packs, issues, go, K, scoped, db }: Obj) {
  const n = welds.length,
    done = welds.filter((x) => x.complete).length,
    pending = welds.filter((x) => x.complete === false).length,
    matched = welds.filter(
      (x) =>
        x.selected &&
        !x.issues.some((y) => y[1] === "Previous selection invalid"),
    ).length,
    ready = welds.filter(
      (x) => x.status === "Approved" && !issues.includes(x),
    ).length;
  const metrics = [
    ["Total welds", n, Database, "blue", 2],
    ["Completed", done, CheckCircle2, "green", 4],
    ["Material matched", matched, Boxes, "purple", 5],
    ["Needs correction", issues.length, AlertTriangle, "amber", 9],
    ["Approved & clear", ready, FileOutput, "blue", 10],
  ];
  const ratio = n ? Math.round((100 * done) / n) : 0;
  return (
    <div className="stack">
      {!n && (
        <article className="row between flex-wrap">
          <div>
            <h2>Set up your weld register</h2>
            <p>
              Choose a package, define its columns and key fields, then import
              historical or weekly records.
            </p>
          </div>
          <B variant="outline" onClick={() => go(6)}>
            Column Manager
          </B>
        </article>
      )}
      <div className="metrics">
        {metrics.map(([label, value, Icon, color, i]: any) => (
          <button key={label} onClick={() => go(i)}>
            <div className="row between">
              <span className={"tile " + color}>
                <Icon />
              </span>
              <ArrowUpRight />
            </div>
            <strong>{value.toLocaleString()}</strong>
            {label}
          </button>
        ))}
      </div>
      <div className="charts">
        <article>
          <h2>Weld completion</h2>
          <div className="row chart">
            <div
              className="ring"
              style={{
                background:
                  "conic-gradient(#326bf5 " +
                  ratio +
                  "%, #f2ab42 " +
                  ratio +
                  "% " +
                  (n ? (100 * (done + pending)) / n : 0) +
                  "%, var(--line) 0)",
              }}
            >
              <div>
                <strong>{ratio}%</strong>
                <p>Complete</p>
              </div>
            </div>
            <div className="grow stack">
              {[
                ["Completed", done, "#326bf5"],
                ["Pending", pending, "#f2ab42"],
                ["Unconfigured", n - done - pending, "#a3aec0"],
              ].map(([k, v, c]) => (
                <div key={k} className="row">
                  <i style={{ background: c }} />
                  {k}
                  <b className="ml-auto">{v}</b>
                </div>
              ))}
            </div>
          </div>
        </article>
        <article>
          <div className="row between">
            <h2>Package progress</h2>
            <button className="link" onClick={() => go(1)}>
              View packages <ArrowRight />
            </button>
          </div>
          <table>
            <thead>
              <tr>
                <th>Package</th>
                <th>Completed</th>
                <th>Progress</th>
                <th>Errors</th>
              </tr>
            </thead>
            <tbody>
              {packs
                .filter((x) => !scoped || scoped === x.id)
                .map((x) => {
                  const list = welds.filter((y) => x.id === y.package),
                    d = list.filter((y) => y.complete).length,
                    r = list.length ? Math.round((100 * d) / list.length) : 0;
                  return (
                    <tr key={x.id}>
                      <td>
                        <button
                          className="link"
                          onClick={() => {
                            K(x.id);
                            go(2);
                          }}
                        >
                          {x.name}
                        </button>
                      </td>
                      <td>
                        {d} / {list.length}
                      </td>
                      <td>
                        <div className="row">
                          <progress value={r} max={100} />
                          {r}%
                        </div>
                      </td>
                      <td>{issues.filter((y) => y.package === x.id).length}</td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </article>
      </div>
      <article>
        <div className="row between">
          <h2>Recent activity</h2>
          <button className="link" onClick={() => go(11)}>
            View history <ArrowRight />
          </button>
        </div>
        <table>
          <thead>
            <tr>
              <th>Activity</th>
              <th>Package</th>
              <th>User</th>
              <th>Date and time</th>
            </tr>
          </thead>
          <tbody>
            {events.slice(0, 6).map((x) => (
              <tr key={x.id}>
                <td>
                  <div className="row">
                    <Activity color="#4176e8" />
                    {x.action} {x.changes.name}
                  </div>
                </td>
                <td>{packs.find((y) => y.id === x.package)?.name || "—"}</td>
                <td>{x.actor}</td>
                <td>{date(x.time)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </article>
    </div>
  );
}
export function HistoryList({ events, q = "", db }: Obj) {
  return (
    <article>
      {events
        .filter((x) =>
          JSON.stringify(x).toLowerCase().includes(q.toLowerCase()),
        )
        .map((x) => (
          <details key={x.id}>
            <summary>
              {x.action} · {db.packages.find((y) => y.id === x.package)?.name} ·{" "}
              {x.actor} · {date(x.time)}
            </summary>
            {x.changes.export && (
              <B
                onClick={() =>
                  download(x.changes.export, x.changes.name || "export.xlsx")
                }
              >
                Download snapshot
              </B>
            )}
            <pre>{JSON.stringify(x.changes, null, 2)}</pre>
          </details>
        ))}
    </article>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
