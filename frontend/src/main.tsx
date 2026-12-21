import { createRoot } from "react-dom/client";
import { useEffect, useRef, useState, lazy, Suspense } from "react";
import {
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
  LogOut,
  RefreshCw,
  ChevronRight,
  X,
  Folder,
  Package,
  Grid2x2,
  ArrowRight,
  PanelLeftClose,
} from "lucide-react";
import "@fontsource-variable/inter";
import "./style.css";
import { api, B, Modal, type Obj } from "./ui";
import {
  Catalog,
  Reports,
  Reconcile,
  Navigation,
  DashboardWidgets,
} from "./Catalog";
import {
  BookOpen,
  Files,
  ChartColumn,
  GitCompare,
  SlidersHorizontal,
} from "lucide-react";
import Access, { Brand, FullName } from "./Access";
import { Explorer, Dashboard, ActivityList, labelFor } from "./Workspace";
import Imports from "./Imports";
import Dispatch from "./Dispatch";
import Configure from "./Configure";
const Register = lazy(() => import("./Register"));
const defaultPages = [
  "Dashboard",
  "Projects & Packages",
  "Overall Master",
  "Weekly Imports",
  "Weld Workspace",
  "Material Master",
  "Column Manager",
  "Mapping Manager",
  "Formula & Rule Builder",
  "Validation & Exceptions",
  "Export Manager",
  "Activity & Audit History",
  "User Management",
  "Settings",
  "ISO Master",
  "EIDA Records",
  "Reference registers",
  "Reports",
  "Reconciliation",
  "Module library",
];
const defaultIcons = [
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
  BookOpen,
  Files,
  Database,
  ChartColumn,
  GitCompare,
  SlidersHorizontal,
];
const registers = [2, 4, 5, 9, 10];
const cross = [0, 1, 2, 11, 12, 13, 15, 16, 17, 18, 19];
const adminPages = [1, 6, 7, 8, 12, 19];
function useLocal<T>(key: string, initial: T) {
  const [value, set] = useState<T>(() => {
    try {
      return JSON.parse(localStorage.getItem(key) || "null") ?? initial;
    } catch {
      return initial;
    }
  });
  function save(next: T) {
    set(next);
    localStorage.setItem(key, JSON.stringify(next));
  }
  return [value, save] as const;
}
function App() {
  const [me, M] = useState<Obj>({}),
    [db, D] = useState<Obj>(),
    [busy, L] = useState(true),
    [error, E] = useState("");
  const [dark, H] = useLocal("darkMode", false),
    [compact, C] = useLocal("compactMode", true);
  useEffect(() => {
    document.documentElement.className =
      (dark ? "dark " : "") + (compact ? "compact" : "");
  }, [dark, compact]);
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
      E(e instanceof Error ? e.message : String(e));
    } finally {
      L(false);
    }
  }
  useEffect(() => {
    run(refresh, false);
  }, []);
  const msg = error && (
    <div role="alert" className="error" onClick={() => E("")}>
      {error} ×
    </div>
  );
  return db ? (
    <Shell
      key={me.name}
      {...{ db, me, busy, error, msg, run, E, dark, H, compact, C, refresh }}
    />
  ) : (
    <Access {...{ me, busy, run, msg }} />
  );
}
function Shell({
  db,
  me,
  busy,
  error,
  msg,
  run,
  E,
  dark,
  H,
  compact,
  C,
  refresh,
}: Obj) {
  const [page, P] = useState(0),
    [project, J] = useState(0),
    [pkg, K] = useState(0),
    [queries, Q] = useState<Obj>({}),
    [tabs, tabsSet] = useState([0]),
    [drawer, show] = useState(""),
    [term, find] = useState(""),
    [focusId, focus] = useState(0),
    [restoreState, view] = useState<any>(null);
  const registerState = useRef<Record<string, any>>({});
  const readView = useRef<null | (() => Obj)>(null);
  useEffect(() => {
    document
      .querySelector(".worktabs .current")
      ?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [page]);
  if (!db.datasets || !db.designs) db = { datasets: [], designs: [], ...db };
  const defaults = [
    0, 4, 2, 5, 14, 15, 10, 1, 17, 18, 16, 13, 3, 9, 6, 7, 8, 11, 12, 19,
  ].map((id) => ({ id, icon: id, title: defaultPages[id] }));
  const custom =
    db.designs.find((d) => d.kind === "navigation")?.body.items || [];
  const menu = [
    ...custom,
    ...defaults.filter((m) => !custom.some((c) => c.id === m.id)),
  ];
  const pages = defaultPages.map(
    (title, id) => menu.find((m) => m.id === id)?.title || title,
  );
  const icons = defaultIcons.map(
    (icon, id) => defaultIcons[menu.find((m) => m.id === id)?.icon] || icon,
  );
  const prefix = "wa." + me.name + ".";
  const [tree, toggle] = useLocal(prefix + "tree", innerWidth >= 1120),
    [bookmarks, pin] = useLocal<number[]>(prefix + "favorites", []),
    [recent, remember] = useLocal<number[]>(prefix + "recent", []),
    [searches, save] = useLocal<Obj[]>(prefix + "searches", []);
  const [density, Density] = useLocal(
    prefix + "density",
    compact ? "Compact" : "Standard",
  );
  const [accent, Accent] = useLocal(prefix + "accent", "Teal");
  const admin = me.permissions.includes("admin");
  const q = queries[page] || "";
  function setQuery(value: string) {
    Q({ ...queries, [page]: value });
  }
  function visit(id: number) {
    remember([id, ...recent.filter((x) => x !== id)].slice(0, 8));
  }
  function star(id: number) {
    pin(
      bookmarks.includes(id)
        ? bookmarks.filter((x) => x !== id)
        : [...bookmarks, id],
    );
  }
  function leave() {
    return (
      !document.body.dataset.unsaved ||
      confirm("Leave and discard unsaved edits?")
    );
  }
  function go(i: number, force = false) {
    if ((force || i !== page) && !leave()) return false;
    if (innerWidth < 961) toggle(false);
    if (!tabs.includes(i)) tabsSet([...tabs, i]);
    if (i !== page || force) {
      if (registers.includes(page) && readView.current)
        registerState.current[page] = readView.current();
      const saved = !force && registerState.current[i];
      const matching = saved && saved.project === project && saved.pkg === pkg;
      focus(matching ? saved.inspected : 0);
      view(matching ? saved : null);
    }
    show("");
    P(i);
    E("");
    return true;
  }
  function scope(j: number, k: number, i = page) {
    if (!go(i, true)) return false;
    J(j);
    K(k);
    return true;
  }
  function openBatch(id: number) {
    const b = db.batches.find((b) => b.id === id);
    if (
      b &&
      scope(db.packages.find((p) => p.id === b.package).project, b.package, 3)
    )
      view({ batch: id, time: Date.now() });
  }
  function drill(facet: string) {
    if (go(2, true)) {
      Q({ ...queries, 2: "" });
      view({ facet, time: Date.now() });
    }
  }
  function jump(r) {
    const target = db.packages.find((p) => p.id === r.package),
      i = r.kind === "material" ? 5 : 2;
    if (scope(target.project, r.package, i)) {
      Q({ ...queries, [i]: "" });
      focus(r.id);
      visit(r.id);
      view({ time: Date.now() });
    }
  }
  function restore(s) {
    if (s.pkg && !db.packages.some((p) => p.id === s.pkg))
      return E("Saved package unavailable");
    if (!scope(s.project, s.pkg, s.page)) return;
    Q({ ...queries, [s.page]: s.q });
    view({ ...s, time: Date.now() });
  }
  function saveSearch(filters, status, facet) {
    const name = prompt("Name this search")?.trim();
    if (
      !name ||
      (searches.some((s) => s.name === name) &&
        !confirm("Replace this search?"))
    )
      return;
    save([
      { name, filters, status, facet, q, page, project, pkg: scoped },
      ...searches.filter((s) => s.name !== name),
    ]);
    toggle(true);
  }
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (document.querySelector("dialog[open]")) return;
      if (e.ctrlKey && e.key === "k") {
        e.preventDefault();
        find("");
        show("Search");
      }
      if (e.ctrlKey && e.key === "b") {
        e.preventDefault();
        toggle(!tree);
      }
      if (e.key === "Escape") show("");
    }
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, [tree]);
  const packs = db.packages.filter((x) => !project || project === x.project);
  const p = packs.find((x) => x.id === pkg) || packs[0];
  const scoped = cross.includes(page) ? pkg : p?.id;
  const visible = new Set(
    packs.filter((p) => !scoped || scoped === p.id).map((p) => p.id),
  );
  const rows = db.records.filter((x) => visible.has(x.package));
  const events = db.events.filter(
    (x) => visible.has(x.package) || (!x.package && !scoped && !project),
  );
  const welds = rows.filter((x) => x.kind === "weld"),
    issues = welds.filter((x) => x.issues.some((y) => y[0] === "Error"));
  const pending = db.batches.filter((b) => !b.closed && visible.has(b.package));
  const props = {
    db,
    p,
    me,
    packs,
    rows,
    events,
    welds,
    issues,
    page,
    go,
    scope,
    q,
    run,
    E,
    compact,
    density,
    dark,
    scoped,
    K,
    J,
    busy,
    error,
    jump,
    openBatch,
    drill,
    bookmarks,
    star,
    visit,
    focusId,
    readView,
    project,
    pkg,
    restoreState,
    saveSearch,
  };
  const matches =
    drawer === "Search"
      ? db.records
          .filter((r) =>
            [...Object.values(r.data), r.status, labelFor(r, db)]
              .join(" ")
              .toLowerCase()
              .includes(term.toLowerCase()),
          )
          .slice(0, 40)
      : [];
  const modules = menu
    .filter(
      (m) =>
        (!m.hidden || [0, 13].includes(m.id)) &&
        (admin || !adminPages.includes(m.id)),
    )
    .map((m) => ({
      title: m.title,
      i: m.id,
      Icon: icons[m.id],
      description: m.description,
    }));
  const primary = modules.filter(
    (m) => ![3, 6, 7, 8, 9, 11, 12, 19].includes(m.i),
  );
  const tools = modules.filter((m) => [6, 7, 8, 11, 12, 19].includes(m.i));
  function openReport(body) {
    if (go(17, true)) view({ report: body, time: Date.now() });
  }
  const Icon = icons[page];
  return (
    <div className={"shell accent" + accent}>
      <header>
        <button
          title="All applications"
          aria-label="All applications"
          onClick={() => show("Applications")}
        >
          <Grid2x2 />
        </button>
        <Brand />
        <span className="product">
          <FullName />
        </span>
        <button
          className="search"
          onClick={() => {
            find("");
            show("Search");
          }}
        >
          <Search />
          Search welds and materials<kbd>Ctrl K</kbd>
        </button>
        <button
          aria-label="Refresh"
          onClick={() =>
            document.body.dataset.unsaved
              ? E("Save or discard your edits before refreshing")
              : run(refresh, false)
          }
        >
          <RefreshCw />
        </button>
        <button
          aria-label="Notifications"
          className="relative"
          onClick={() => show("Notifications")}
        >
          <Bell />
          {!!(issues.length + pending.length) && <i />}
        </button>
        <button
          aria-label="My settings"
          onClick={() => go(13)}
          className="avatar"
        >
          {me.name.slice(0, 2).toUpperCase()}
        </button>
      </header>
      <div className="workarea">
        <nav>
          <button
            title="Toggle explorer (Ctrl+B)"
            aria-label="Toggle explorer"
            onClick={() => toggle(!tree)}
          >
            {tree ? <PanelLeftClose /> : <PanelLeft />}
          </button>
          {primary.map(({ title, i, Icon, description }) => (
            <button
              key={i}
              className={page === i ? "active" : ""}
              onClick={() => go(i)}
              title={description ? title + " · " + description : title}
              aria-label={title}
            >
              <Icon />
            </button>
          ))}
        </nav>
        {tree && (
          <Explorer
            {...{
              db,
              scope,
              project,
              pkg: scoped,
              bookmarks,
              recent,
              jump,
              searches,
              restore,
            }}
            forget={(i) => {
              if (confirm("Remove saved search?"))
                save(searches.filter((_, n) => n !== i));
            }}
          />
        )}
        <main className="content">
          <div className="tabs worktabs">
            {tabs.map((i) => {
              const Tab = icons[i];
              return (
                <div className={page === i ? "current" : ""} key={i}>
                  <button onClick={() => go(i)}>
                    <Tab />
                    {pages[i]}
                  </button>
                  {!!i && (
                    <button
                      aria-label={"Close " + pages[i]}
                      onClick={() => {
                        if (page === i && !go(0)) return;
                        delete registerState.current[i];
                        Q({ ...queries, [i]: "" });
                        tabsSet(tabs.filter((x) => x !== i));
                      }}
                    >
                      <X />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
          {busy && <div className="loading" />}
          <div className="context">
            <Folder />
            <select
              aria-label="Project"
              value={project}
              onChange={(e) => scope(+e.target.value, 0)}
            >
              <option value={0}>All projects</option>
              {Object.entries(db.projects).map(([k, v]) => (
                <option key={k} value={k}>
                  {String(v)}
                </option>
              ))}
            </select>
            <ChevronRight />
            <Package />
            <select
              aria-label="Package"
              value={scoped || 0}
              onChange={(e) => scope(project, +e.target.value)}
            >
              {cross.includes(page) && <option value={0}>All packages</option>}
              {packs.map((x) => (
                <option key={x.id} value={x.id}>
                  {!project && Object.keys(db.projects).length > 1
                    ? db.projects[x.project] + " / "
                    : ""}
                  {x.name}
                </option>
              ))}
            </select>
            {packs.some((x) =>
              String(db.projects[x.project]).startsWith("Synthetic"),
            ) && <span className="badge amber">Synthetic data</span>}
          </div>
          <div className="canvas">
            {msg}
            <div className="row heading">
              <Icon />
              <h1>{pages[page]}</h1>
              {page === 4 && (
                <>
                  <button className="link" onClick={() => go(3)}>
                    Weekly Imports
                  </button>
                  <button className="link" onClick={() => go(9)}>
                    Exceptions
                  </button>
                </>
              )}
              {rows.some((r) => r.context?.sample) && (
                <span className="badge amber">Workbook sample</span>
              )}
              <div className="grow" />
              {(registers.includes(page) || page === 11) && (
                <div className="filter">
                  <Search />
                  <input
                    type="search"
                    aria-label="Filter this view"
                    placeholder="Filter this view"
                    value={q}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </div>
              )}
              {[0, 2, 4].includes(page) && me.permissions.includes("edit") && (
                <B onClick={() => go(3)}>
                  <FileUp />
                  Import Excel
                </B>
              )}
            </div>
            {page === 0 ? (
              <div className="stack">
                <DashboardWidgets {...props} openReport={openReport} />
                <Dashboard {...props} />
              </div>
            ) : page === 10 && p && me.permissions.includes("export") ? (
              <Dispatch key={p.id} {...props} />
            ) : page === 19 && admin ? (
              <Navigation {...props} defaults={defaults} icons={defaultIcons} />
            ) : page === 17 ? (
              <Reports
                key={restoreState?.time}
                {...props}
                initialReport={restoreState?.report}
              />
            ) : page === 18 ? (
              <Reconcile {...props} />
            ) : [14, 15, 16].includes(page) ||
              (page === 5 &&
                (p?.config.policy ||
                  db.datasets.some((d) => d.kind === "material"))) ? (
              <Catalog key={[page, project, scoped].join("-")} {...props} />
            ) : page === 13 ? (
              <div className="settingsLayout">
                <article className="stack">
                  <h2>Configuration and administration</h2>
                  {tools.map(({ title, i, Icon }) => (
                    <button className="link" key={i} onClick={() => go(i)}>
                      <Icon />
                      {title}
                    </button>
                  ))}
                  {admin && (
                    <button
                      className="link"
                      onClick={() =>
                        run(
                          async () =>
                            alert(
                              "Backup saved at " + (await api("backup", {})),
                            ),
                          false,
                        )
                      }
                    >
                      Back up SQLite database
                    </button>
                  )}
                  <details>
                    <summary>Keyboard and workflow help</summary>
                    <p>
                      Choose a package. Use Weekly Imports to stage rows, then
                      compare and approve selected changes. In Weld Workspace
                      select a row and open Links to review separate material
                      and ISO references. Reports do not change submission
                      status.
                    </p>
                  </details>
                </article>
                <article className="stack preferences">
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
                    Grid density
                    <select
                      value={density}
                      onChange={(e) => {
                        Density(e.target.value);
                        C(e.target.value === "Compact");
                      }}
                    >
                      <option>Compact</option>
                      <option>Standard</option>
                      <option>Comfortable</option>
                    </select>
                  </label>
                  <label>
                    Accent
                    <select
                      value={accent}
                      onChange={(e) => Accent(e.target.value)}
                    >
                      <option>Teal</option>
                      <option>Blue</option>
                      <option>Indigo</option>
                    </select>
                  </label>
                  <p>
                    Ctrl+K opens global search. Ctrl+B toggles the explorer.
                  </p>
                  <B onClick={() => run(() => api("logout", {}))}>
                    <LogOut />
                    Sign out
                  </B>
                </article>
              </div>
            ) : page === 11 ? (
              <ActivityList {...props} />
            ) : !p && page !== 1 && page !== 12 ? (
              <B onClick={() => go(1)}>Manage packages</B>
            ) : registers.includes(page) ? (
              <Suspense fallback={<article>Loading register…</article>}>
                <Register
                  key={[page, project, scoped, restoreState?.time].join("-")}
                  {...props}
                />
              </Suspense>
            ) : page === 3 ? (
              <Imports key={p.id + "-" + restoreState?.time} {...props} />
            ) : admin ? (
              <Configure key={[page, p?.id, p?.version].join("-")} {...props} />
            ) : (
              <article>Administrator access required.</article>
            )}
          </div>
          <footer>
            <span>●　Local workspace</span>
            <span>
              {me.name} · {me.role}
            </span>
          </footer>
        </main>
      </div>
      {drawer && (
        <Modal title={drawer} close={() => show("")}>
          {drawer === "Applications" ? (
            <div className="apps">
              {modules.map(({ title, i, Icon }) => (
                <button key={i} onClick={() => go(i)}>
                  <Icon />
                  {title}
                </button>
              ))}
            </div>
          ) : drawer === "Search" ? (
            <div className="stack">
              <input
                autoFocus
                placeholder="Search all accessible projects"
                value={term}
                onChange={(e) => find(e.target.value)}
              />
              <div className="row flex-wrap">
                {modules
                  .filter((m) =>
                    m.title.toLowerCase().includes(term.toLowerCase()),
                  )
                  .map((m) => (
                    <button className="link" key={m.i} onClick={() => go(m.i)}>
                      {m.title}
                    </button>
                  ))}
              </div>
              <div className="row flex-wrap">
                {db.packages
                  .filter((x) =>
                    (db.projects[x.project] + x.name)
                      .toLowerCase()
                      .includes(term.toLowerCase()),
                  )
                  .map((x) => (
                    <button
                      key={x.id}
                      className="link"
                      onClick={() => scope(x.project, x.id, 4)}
                    >
                      {x.name}
                    </button>
                  ))}
              </div>
              <p>Up to 40 results · All projects</p>
              <div className="scrollList">
                {matches.map((r) => (
                  <button key={r.id} className="task" onClick={() => jump(r)}>
                    {r.kind === "weld" ? <Database /> : <Boxes />}
                    <b>{labelFor(r, db)}</b>
                    <span>
                      {db.packages.find((p) => p.id === r.package)?.name}
                    </span>
                    <span>{r.status}</span>
                    <ArrowRight />
                  </button>
                ))}
                {!matches.length && (
                  <div className="empty">No matching records</div>
                )}
              </div>
            </div>
          ) : (
            <div className="stack">
              {!pending.length && !issues.length && (
                <p>No outstanding notifications.</p>
              )}
              {pending.map((b) => (
                <button
                  key={b.id}
                  className="link"
                  onClick={() => openBatch(b.id)}
                >
                  Review import · {b.name}
                </button>
              ))}
              {issues.slice(0, 50).map((r) => (
                <button key={r.id} className="link" onClick={() => jump(r)}>
                  {labelFor(r, db)} ·{" "}
                  {r.issues.find((x) => x[0] === "Error")[1]}
                </button>
              ))}
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
