import { Inspector } from "./Workspace";
import { BookmarkPlus, PanelRight } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { AgGridReact } from "ag-grid-react";
import {
  AllCommunityModule,
  ModuleRegistry,
  themeQuartz,
} from "ag-grid-community";
import { Columns3, Download, Undo, Redo } from "lucide-react";
import {
  useUnsaved,
  api,
  B,
  Modal,
  Options,
  badge,
  date,
  download,
  type Obj,
} from "./ui";
ModuleRegistry.registerModules([AllCommunityModule]);
const theme = themeQuartz.withParams({
  fontFamily: "Inter Variable",
  fontSize: 13,
  headerFontSize: 12,
  headerFontWeight: 600,
  wrapperBorderRadius: 0,
  wrapperBorder: false,
});
export default function Register({
  p,
  db,
  me,
  rows,
  page,
  events,
  q,
  run,
  compact,
  density,
  dark,
  go,
  E,
  scoped,
  busy,
  error,
  focusId,
  restoreState,
  readView,
  project,
  pkg,
  visit,
  saveSearch,
  bookmarks,
  star,
}: Obj) {
  const grid = useRef<any>(null);
  const anchor = useRef<any>(null),
    range = useRef<any>(null);
  function selectCells(e) {
    const api = e.api,
      cols = api.getAllDisplayedColumns(),
      index = cols.indexOf(e.column);
    if (!e.event?.shiftKey || !anchor.current)
      anchor.current = [e.rowIndex, index];
    const [row, col] = anchor.current;
    range.current = [
      Math.min(row, e.rowIndex),
      Math.max(row, e.rowIndex),
      Math.min(col, index),
      Math.max(col, index),
    ];
    api.refreshCells({ force: true });
  }
  function copyCells(e) {
    if (e.target instanceof HTMLInputElement || !range.current) return;
    const [start, end, left, right] = range.current,
      api = grid.current.api,
      cols = api.getAllDisplayedColumns().slice(left, right + 1),
      lines: string[] = [];
    for (let i = start; i <= end; i++) {
      const rowNode = api.getDisplayedRowAtIndex(i);
      if (rowNode)
        lines.push(
          cols
            .map((colKey) => api.getCellValue({ rowNode, colKey }) ?? "")
            .join("\t"),
        );
    }
    e.preventDefault();
    e.clipboardData.setData("text/plain", lines.join("\n"));
  }

  const [selected, S] = useState<any[]>([]),
    [modal, M] = useState(""),
    [detail, T] = useState<any>(),
    [status, U] = useState("Draft"),
    [filter, F] = useState(restoreState?.status || ""),
    [note, N] = useState(""),
    [field, A] = useState(""),
    [find, I] = useState(""),
    [replace, R] = useState(""),
    [edits, V] = useState<Obj>({}),
    [format, G] = useState("master"),
    [file, H] = useState("Overall Master"),
    [undo, W] = useState<Obj[]>([]),
    [redo, Y] = useState<Obj[]>([]);
  const kind = page === 5 ? "material" : "weld";
  const [facet, setFacet] = useState(restoreState?.facet || "");
  const [full, Full] = useState(false);
  function include(r) {
    const errors = r.issues.some((issue) => issue[0] === "Error");
    switch (facet) {
      case "Branched":
      case "Unbranched":
        return (r.classification || r.context?.category) === facet;
      case "ISO review":
        return r.drawing && !r.drawing.identifier;
      case "Historical":
        return r.context?.archived;
      case "Check EIDA material":
        return r.sides?.to?.createRequired;
      case "From issue":
        return r.sides && !r.sides.from.selected;
      case "To issue":
        return r.sides && !r.sides.to.selected;
      case "Completed":
        return r.complete === true;
      case "Pending completion":
        return r.complete === false;
      case "Requires revision":
        return r.status === facet;
      case "Approved & clear":
        return r.status === "Approved" && !errors;
      case "Needs correction":
        return errors;
      case "Multiple material candidates":
        return (
          r.materialStatus === "Selection Required" ||
          (r.candidates?.length > 1 && !r.choice)
        );
      default:
        return true;
    }
  }
  const list = rows.filter(
    (x) =>
      x.kind === kind &&
      include(x) &&
      (page !== 9 || x.issues.length) &&
      (page !== 10 || x.status === "Approved") &&
      (!filter || filter === x.status),
  );
  const editable = me.permissions.includes("edit");
  const configs = db.packages.filter(
    (x) => x.id === scoped || list.some((r) => r.package === x.id),
  );
  const fields = Array.from(
    new Set<string>(
      configs.flatMap((x) =>
        x.config[kind].filter((c) => c.visible).map((c) => c.name),
      ),
    ),
  );
  const key = "layout-" + me.name + "-" + scoped + "-" + kind;
  const pack = (r) => db.packages.find((y) => y.id === r.package);
  const can = (r, k) =>
    editable &&
    !r.context?.archived &&
    !(r.sides && ["Material Desc (From)", "Material Desc (To)"].includes(k)) &&
    pack(r).config[kind].some((c) => c.name === k && c.editable && !c.key) &&
    !(
      kind === "weld" &&
      pack(r).config.rules.some((x) => x.active && x.target === k)
    );
  const data = useMemo(
    () => list.map((r) => ({ ...r, data: { ...r.data, ...edits[r.id] } })),
    [rows, filter, edits, facet],
  );
  function stage(next) {
    if (
      new Set(rows.filter((r) => next[r.id]).map((r) => r.package)).size > 1
    ) {
      E("Review edits one package at a time");
      return;
    }
    W([...undo.slice(-30), edits]);
    Y([]);
    V(next);
  }
  function change(next, r, k, v) {
    if (!can(r, k)) throw Error("Selection contains a protected field");
    next[r.id] = { ...next[r.id], [k]: String(v ?? "") };
  }
  function multi(action) {
    try {
      const api = grid.current.api,
        focus = api.getFocusedCell();
      const next = { ...edits };
      if (action === "fill" && !focus) throw Error("Click a source cell first");
      if (action === "replace" && !find) throw Error("Enter search text");
      const col = focus?.column.getColId()?.slice(2);
      for (const r of selected) {
        if (action === "fill")
          change(
            next,
            r,
            col,
            api.getDisplayedRowAtIndex(focus.rowIndex).data.data[col],
          );
        else
          for (const k of fields)
            if (r.data[k]?.includes(find))
              change(next, r, k, r.data[k].replaceAll(find, replace));
      }
      if (!Object.keys(next).length) throw Error("No matching cells");
      stage(next);
      M("Changes");
    } catch (e) {
      E(String(e));
    }
  }
  const revisions =
    Object.keys(edits).length && modal === "Changes"
      ? rows.filter((r) => edits[r.id])
      : selected;
  const active = pack(revisions[0] || detail || {}) || p;
  function submit(action: string, items: any[], extra: Obj = {}) {
    run(async () => {
      const target = pack(items[0]);
      if (!target || items.some((r) => r.package !== target.id))
        throw Error("Select records in one package per operation");
      const id = await api("records/" + target.id, {
        action,
        revisions: Object.fromEntries(items.map((r) => [r.id, r.revision])),
        version: target.version,
        ...extra,
      });
      if (id) download(id, file + ".xlsx");
      M("");
      T(null);
      S([]);
      grid.current?.api.deselectAll();
      N("");
      if (action === "edit") {
        V({});
        W([]);
        Y([]);
      }
    });
  }
  const defs: any[] = useMemo(
    () => [
      {
        headerName: "Rev",
        width: 84,
        pinned: "left",
        field: "revision",
        cellRenderer: ({ data: r }) => (
          <button
            className="link"
            onClick={() => {
              T(r);
              visit(r.id);
            }}
          >
            r{r.revision} ↗
          </button>
        ),
      },
      ...(!scoped
        ? [
            {
              headerName: "Package",
              width: 130,
              valueGetter: ({ data: r }) => pack(r).name,
            },
          ]
        : []),
      ...fields.map((k) => ({
        headerName:
          configs.flatMap((p) => p.config[kind]).find((c) => c.name === k)
            ?.label || k,
        colId: "d:" + k,
        valueGetter: ({ data: r }) => r.data[k],
        editable: ({ data: r }) => can(r, k),
        ...(["Material Desc (From)", "Material Desc (To)"].includes(k)
          ? {
              width: 270,
              cellRenderer: ({ data: r, value }) => {
                const side = k.includes("From") ? "from" : "to",
                  x = r.sides?.[side];
                if (!x) return value;
                const field = "material_" + side,
                  active = r.context?.links?.[field];
                if (!x.items.length)
                  return (
                    <span title={x.explanation}>
                      {x.createRequired ? "Check EIDA entry" : x.message}
                    </span>
                  );
                return (
                  <select
                    style={{ width: "100%", height: "100%", padding: "0 4px" }}
                    title={x.explanation}
                    aria-label={k + " weld " + r.id}
                    disabled={!editable || !!Object.keys(edits).length}
                    value={active?.id || ""}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => {
                      const choice = x.items.find(
                        (i) => i.id === +e.target.value,
                      );
                      if (
                        !confirm(
                          "Confirm " +
                            (choice
                              ? choice.description + " · " + choice.issuer
                              : "automatic matching") +
                            " and return this weld to review?",
                        )
                      )
                        return;
                      const refs: Obj = {
                        ...r.context?.links,
                        [field]: choice || null,
                        ...(side === "from" && r.classification === "Branched"
                          ? { material_to: null }
                          : {}),
                      };
                      run(() =>
                        api("links/" + r.id, {
                          revision: r.revision,
                          category: r.context?.category || "",
                          versions: Object.fromEntries(
                            Object.entries(refs)
                              .filter(([, v]) => v)
                              .map(([key, v]) => [key, v.revision]),
                          ),
                          ...Object.fromEntries(
                            Object.entries(refs).map(([key, v]) => [
                              key,
                              v?.id ?? null,
                            ]),
                          ),
                        }),
                      );
                    }}
                  >
                    <option value="">
                      {x.selected && !active
                        ? x.selected.description
                        : "Automatic · " + x.items.length + " eligible"}
                    </option>
                    {active && !x.items.some((i) => i.id === active.id) && (
                      <option value={active.id}>
                        Invalid selection #{active.id}
                      </option>
                    )}
                    {x.items.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.issuer} · {i.size} · {i.description} · #{i.id}
                      </option>
                    ))}
                  </select>
                );
              },
            }
          : {}),
        cellEditorSelector: ({ data: r }) => {
          const values = pack(r).config[kind].find(
            (c) => c.name === k,
          )?.options;
          return values?.length
            ? { component: "agSelectCellEditor", params: { values } }
            : undefined;
        },
        cellClass: ({ data: r }) =>
          edits[r.id]?.[k] !== undefined
            ? "changed"
            : r.source[k] !== r.data[k]
              ? "calculated"
              : "",
      })),
      ...(kind === "weld"
        ? [
            {
              headerName: "Status",
              field: "status",
              width: 178,
              cellRenderer: ({ value }) => badge(value),
            },
          ]
        : []),
      ...(page === 9
        ? [
            {
              headerName: "Validation",
              width: 320,
              valueGetter: ({ data: r }) =>
                r.issues.map((x) => x.join(" • ")).join(", "),
            },
          ]
        : []),
    ],
    [db, edits],
  );
  const map =
    format === "eida"
      ? active.config.eida
      : active.config[kind]
          .filter((c) => c.export)
          .map((c) => [c.name, c.name]);
  const changes = Object.keys(edits).length;
  const [inspected, inspect] = useState<number>(focusId || 0);
  const currentRow = data.find((r) => r.id === inspected);
  const [shown, count] = useState<number>(data.length);
  function showRow(r) {
    if (r) {
      inspect(r.id);
      visit(r.id);
    }
  }

  useUnsaved(changes > 0);
  useEffect(() => {
    readView.current = () => ({
      project,
      pkg,
      inspected,
      filters: grid.current?.api?.getFilterModel(),
      status: filter,
      facet,
      columns: grid.current?.api?.getColumnState(),
    });
    return () => {
      readView.current = null;
    };
  }, [project, pkg, inspected, filter, facet]);
  return (
    <>
      <div
        className={
          "registerLayout " +
          (full ? "expanded " : "") +
          (currentRow ? "split" : "")
        }
      >
        <article
          className="gridbox"
          data-ag-theme-mode={dark ? "dark" : "light"}
        >
          <div className="row toolbar flex-wrap">
            {page === 4 && (
              <select
                aria-label="Processing view"
                value={facet}
                onChange={(e) => {
                  setFacet(e.target.value);
                  grid.current?.api.deselectAll();
                }}
              >
                <option value="">All records</option>
                <Options
                  items={[
                    "Unbranched",
                    "Branched",
                    "Needs correction",
                    "Multiple material candidates",
                    "From issue",
                    "To issue",
                    "Check EIDA material",
                    "ISO review",
                    "Historical",
                    "Completed",
                    "Approved & clear",
                  ]}
                />
              </select>
            )}
            <button className="link" onClick={() => Full(!full)}>
              {full ? "Exit full screen" : "Full screen"}
            </button>
            {facet && facet !== "Total welds" && (
              <button
                className="badge teal"
                title="Clear dashboard filter"
                onClick={() => setFacet("")}
              >
                {facet} ×
              </button>
            )}
            {kind === "material" && editable && (
              <B
                disabled={!!changes || !p.config.material.length}
                onClick={() => M("Add material")}
              >
                Add material
              </B>
            )}
            {kind === "weld" && (
              <select
                aria-label="Filter status"
                value={filter}
                onChange={(e) => {
                  F(e.target.value);
                  S([]);
                }}
              >
                <option value="">All statuses</option>
                <Options items={me.statuses} />
              </select>
            )}
            <B variant="outline" onClick={() => M("Columns")}>
              <Columns3 />
              Columns
            </B>
            {editable && (
              <>
                <B
                  variant="outline"
                  disabled={!selected.length}
                  onClick={() => M("Replace")}
                >
                  Replace
                </B>
                <B
                  variant="outline"
                  disabled={!selected.length}
                  onClick={() => multi("fill")}
                >
                  Fill down
                </B>
                <B
                  variant="ghost"
                  title="Undo"
                  disabled={!undo.length}
                  onClick={() => {
                    Y([...redo, edits]);
                    V(undo.at(-1)!);
                    W(undo.slice(0, -1));
                  }}
                >
                  <Undo />
                </B>
                <B
                  variant="ghost"
                  title="Redo"
                  disabled={!redo.length}
                  onClick={() => {
                    W([...undo, edits]);
                    V(redo.at(-1)!);
                    Y(redo.slice(0, -1));
                  }}
                >
                  <Redo />
                </B>
              </>
            )}
            <B
              variant="ghost"
              title="Save search"
              aria-label="Save search"
              onClick={() =>
                saveSearch(grid.current.api.getFilterModel(), filter, facet)
              }
            >
              <BookmarkPlus />
            </B>
            <B
              variant="ghost"
              title="Details"
              aria-label="Details"
              disabled={!data.length}
              onClick={() =>
                currentRow
                  ? inspect(0)
                  : showRow(
                      selected[0] ||
                        grid.current.api.getDisplayedRowAtIndex(0)?.data,
                    )
              }
            >
              <PanelRight />
            </B>
            <div className="grow" />
            {changes > 0 ? (
              <B onClick={() => M("Changes")}>Review edits ({changes})</B>
            ) : (
              <>
                {kind === "weld" && editable && (
                  <B
                    variant="outline"
                    disabled={!selected.length && !currentRow}
                    onClick={() => {
                      const items = selected.length ? selected : [currentRow];
                      const reason = prompt(
                        "Reprocess " +
                          items.length +
                          " weld(s) using current settings. Submitted and historical records will enter revision. Enter a reason.",
                      );
                      if (reason?.trim())
                        submit("reprocess", items, { reason });
                    }}
                  >
                    Reprocess
                  </B>
                )}
                {kind === "weld" && me.permissions.includes("approve") && (
                  <B
                    variant="outline"
                    disabled={!selected.length}
                    onClick={() => M("Update status")}
                  >
                    Update status
                  </B>
                )}
                {me.permissions.includes("export") && (
                  <B
                    disabled={!selected.length}
                    onClick={() => {
                      G(kind === "material" ? "material" : "master");
                      H(kind === "material" ? "Materials" : "Overall Master");
                      M("Export preview");
                    }}
                  >
                    <Download />
                    Export
                  </B>
                )}
              </>
            )}
          </div>
          <div
            className="dataArea"
            onCopy={copyCells}
            onPaste={(e) => {
              const api = grid.current.api,
                focus = api.getFocusedCell();
              if (!focus || e.target instanceof HTMLInputElement) return;
              e.preventDefault();
              try {
                const next = { ...edits },
                  cols = api.getAllDisplayedColumns(),
                  start = cols.indexOf(focus.column);
                e.clipboardData
                  .getData("text/plain")
                  .replace(/\r/g, "")
                  .replace(/\n$/, "")
                  .split("\n")
                  .forEach((line, i) =>
                    line.split("\t").forEach((v, j) => {
                      const r = api.getDisplayedRowAtIndex(
                          i + focus.rowIndex,
                        )?.data,
                        col = cols[start + j]?.getColId();
                      if (!r || !col?.startsWith("d:"))
                        throw Error("Paste exceeds editable range");
                      change(next, r, col.slice(2), v);
                    }),
                  );
                stage(next);
              } catch (err) {
                E(String(err));
              }
            }}
          >
            <AgGridReact
              ref={grid}
              theme={theme}
              rowHeight={density === "Comfortable" ? 49 : compact ? 31 : 39}
              headerHeight={39}
              rowData={data}
              getRowId={(x) => String(x.data.id)}
              columnDefs={defs}
              onCellClicked={(e: any) => {
                selectCells(e);
                if (
                  !e.event?.shiftKey &&
                  e.column.getColId() !== "revision" &&
                  e.column.getColId() !== "ag-Grid-SelectionColumn"
                )
                  showRow(e.data);
              }}
              onModelUpdated={(e) => count(e.api.getDisplayedRowCount())}
              onFirstDataRendered={(e) => {
                if (restoreState?.filters)
                  e.api.setFilterModel(restoreState.filters);
                if (focusId) {
                  const node = e.api.getRowNode(String(focusId));
                  if (node) e.api.ensureNodeVisible(node, "middle");
                }
              }}
              rowClassRules={{ inspected: (e) => e.data?.id === inspected }}
              onFilterChanged={() => {
                range.current = null;
                anchor.current = null;
                grid.current?.api?.deselectAll();
              }}
              defaultColDef={{
                cellClassRules: {
                  "range-cell": (e) => {
                    if (!range.current) return false;
                    const [a, b, c, d] = range.current,
                      i = e.api.getAllDisplayedColumns().indexOf(e.column!);
                    return (
                      e.node.rowIndex! >= a &&
                      e.node.rowIndex! <= b &&
                      i >= c &&
                      i <= d
                    );
                  },
                },
                sortable: true,
                filter: true,
                resizable: true,
                width: 158,
              }}
              quickFilterText={q}
              rowSelection={{ mode: "multiRow", selectAll: "filtered" }}
              onSelectionChanged={(e) => S(e.api.getSelectedRows())}
              readOnlyEdit
              onCellEditRequest={(e) => {
                const next = { ...edits };
                change(next, e.data, e.column.getColId().slice(2), e.newValue);
                stage(next);
              }}
              onGridReady={(e) => {
                if (restoreState?.columns || localStorage[key])
                  e.api.applyColumnState({
                    state:
                      restoreState?.columns || JSON.parse(localStorage[key]),
                    applyOrder: true,
                  });
              }}
            />
          </div>
          <div className="row toolbar">
            <b>
              {shown} {shown === 1 ? "record" : "records"}
            </b>{" "}
            · {selected.length} selected{" "}
            <p className="ml-auto">
              Shift-click for range / Ctrl+C to copy · Blue calculated · Amber
              unsaved
            </p>
          </div>
        </article>
        {currentRow && (
          <Inspector
            {...{ db, events, star, bookmarks, run, me, changes }}
            r={currentRow}
            close={() => inspect(0)}
            open={() => T(currentRow)}
          />
        )}
      </div>
      {page === 10 && (
        <article className="mt-4">
          <h2>Export history</h2>
          {events
            .filter((e) => e.action === "Workbook exported")
            .map((e) => (
              <button
                className="link block my-3"
                key={e.id}
                onClick={() => download(e.changes.export, e.changes.name)}
              >
                {e.changes.name} · {date(e.time)}
              </button>
            ))}
        </article>
      )}
      {modal && (
        <Modal title={modal} close={() => M("")}>
          {error && <div className="error">{error}</div>}
          <div className="stack">
            {modal === "Add material" && (
              <form
                className="stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  const values = Object.fromEntries(
                    new FormData(e.currentTarget),
                  );
                  run(async () => {
                    await api("materials/" + p.id, values);
                    M("");
                  });
                }}
              >
                {p.config.material.map((c) => (
                  <label key={c.name}>
                    {c.name}
                    <input
                      required={c.required || c.key}
                      defaultValue={c.default}
                      name={c.name}
                    />
                  </label>
                ))}
                <B disabled={busy}>Save material</B>
              </form>
            )}
            {modal === "Columns" && (
              <>
                {grid.current.api.getColumns().map((c) => (
                  <label key={c.getColId()}>
                    <input
                      type="checkbox"
                      defaultChecked={c.isVisible()}
                      onChange={(e) =>
                        grid.current.api.setColumnsVisible(
                          [c],
                          e.target.checked,
                        )
                      }
                    />{" "}
                    {c.getColDef().headerName}{" "}
                    <select
                      defaultValue={c.getPinned() || ""}
                      onChange={(e) =>
                        grid.current.api.setColumnsPinned(
                          [c],
                          e.target.value || null,
                        )
                      }
                    >
                      <option value="">Unpinned</option>
                      <option value="left">Pin left</option>
                      <option value="right">Pin right</option>
                    </select>
                  </label>
                ))}
                <B
                  onClick={() => {
                    localStorage[key] = JSON.stringify(
                      grid.current.api.getColumnState(),
                    );
                    M("");
                  }}
                >
                  Save layout
                </B>
              </>
            )}
            {modal === "Replace" && (
              <>
                <input
                  placeholder="Find"
                  value={find}
                  onChange={(e) => I(e.target.value)}
                />
                <input
                  placeholder="Replace with"
                  value={replace}
                  onChange={(e) => R(e.target.value)}
                />
                <B onClick={() => multi("replace")}>Preview selected rows</B>
              </>
            )}
            {modal === "Changes" && (
              <>
                {revisions.map((r) => (
                  <div key={r.id}>
                    #{r.id} · {r.status}
                    {Object.entries(edits[r.id]).map(([k, v]) => (
                      <p key={k}>
                        {k} · {r.source[k]} → {String(v)}
                      </p>
                    ))}
                  </div>
                ))}
                <p>
                  Edits reset status to Draft. Submitted or exported records
                  require revision.
                </p>
                <B
                  disabled={busy}
                  onClick={() => {
                    const reason = prompt("Reason for these changes", "");
                    if (reason !== null)
                      submit("edit", revisions, { changes: edits, reason });
                  }}
                >
                  Confirm edits
                </B>
              </>
            )}
            {modal === "Update status" && (
              <>
                <select value={status} onChange={(e) => U(e.target.value)}>
                  <Options
                    items={me.statuses.filter(
                      (x) =>
                        !active.config.processing ||
                        !["Uploaded to EIDA", "Exported"].includes(x),
                    )}
                  />
                </select>
                <p>
                  Confirm this status for {selected.length} selected records.
                  This makes no external submission.
                </p>
                <B
                  disabled={busy}
                  onClick={() => submit("status", selected, { value: status })}
                >
                  Confirm status
                </B>
              </>
            )}
            {modal === "Export preview" && (
              <>
                {kind === "weld" && (
                  <select
                    value={format}
                    onChange={(e) => {
                      G(e.target.value);
                      H(
                        e.target.value === "master" ? "Overall Master" : "EIDA",
                      );
                    }}
                  >
                    <option value="master">Overall Master</option>
                    <option value="eida" disabled={!active.config.eida.length}>
                      EIDA 49 {!active.config.eida.length && "· Unconfigured"}
                    </option>
                  </select>
                )}
                <input value={file} onChange={(e) => H(e.target.value)} />
                <div className="overflow-auto">
                  <table>
                    <thead>
                      <tr>
                        {map.map(([h]) => (
                          <th key={h}>{h}</th>
                        ))}
                        {format === "master" && (
                          <>
                            <th>Workflow status</th>
                            <th>Revision</th>
                          </>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {selected.slice(0, 30).map((r) => (
                        <tr key={r.id}>
                          {map.map(([h, k]) => (
                            <td key={h}>
                              {format === "eida" && r.upload
                                ? r.upload[h]
                                : r.data[k]}
                            </td>
                          ))}
                          {format === "master" && (
                            <>
                              <td>{r.status}</td>
                              <td>{r.revision}</td>
                            </>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p>
                  First 30 rows shown. Blocking errors prevent export. EIDA
                  exports mark Approved records as Exported only. Samples are
                  preview only for EIDA.
                </p>
                <B
                  disabled={
                    busy ||
                    (format === "eida" &&
                      selected.some((x) => x.context?.sample))
                  }
                  onClick={() => submit(format, selected, { filename: file })}
                >
                  Export {selected.length} records
                </B>
              </>
            )}
          </div>
        </Modal>
      )}
      {detail && (
        <Modal
          title={
            (detail.kind === "weld" ? "Weld ID #" : "Record #") +
            detail.id +
            " · Revision " +
            detail.revision
          }
          close={() => T(null)}
        >
          {error && <div className="error">{error}</div>}
          <div className="stack">
            {badge(detail.status)}
            {detail.upload && "Visual" in detail.upload && (
              <details open>
                <summary>
                  EIDA output ·{" "}
                  {detail.complete === true
                    ? "Welded"
                    : detail.complete === false
                      ? "Unwelded"
                      : "Completion unresolved"}
                </summary>
                <p>
                  Visual · {detail.upload.Visual || "(blank)"}　Status ·{" "}
                  {detail.upload.Status || "(blank)"}　Comments ·{" "}
                  {detail.upload.Comments || "(blank)"}
                </p>
                <small>
                  Output values do not confirm an upload or client acceptance.
                </small>
              </details>
            )}
            <table>
              <thead>
                <tr>
                  <th>Field</th>
                  <th>Stored</th>
                  <th>Processed</th>
                </tr>
              </thead>
              <tbody>
                {Object.keys(detail.data).map((k) => (
                  <tr key={k}>
                    <td>{k}</td>
                    <td>{detail.source[k]}</td>
                    <td>{detail.data[k]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {detail.issues.map(([level, msg], i) => (
              <div key={i}>
                {badge(level)} {msg}
              </div>
            ))}
            {detail.trace.map(([code, value]) => (
              <p key={code}>
                {code} → {value}
              </p>
            ))}
            {detail.candidates && (
              <label>
                Material selection
                <select
                  disabled={!editable || !!changes}
                  value={detail.selected || ""}
                  onChange={(e) => {
                    if (
                      e.target.value &&
                      confirm("Confirm material and revise this record?")
                    )
                      submit("select", [detail], { value: e.target.value });
                  }}
                >
                  <option value="">Select material</option>
                  {detail.candidates.map((id) => (
                    <option key={id} value={id}>
                      {Object.values(
                        db.records.find((r) => r.id === id).data,
                      ).join(" · ")}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {editable && (
              <div className="row">
                <select value={field} onChange={(e) => A(e.target.value)}>
                  <option value="">Whole row</option>
                  <Options items={fields} />
                </select>
                <input
                  placeholder="Add comment"
                  value={note}
                  onChange={(e) => N(e.target.value)}
                />
                <B
                  onClick={() =>
                    changes
                      ? E("Review pending edits first")
                      : submit("comment", [detail], { field, value: note })
                  }
                >
                  Add
                </B>
              </div>
            )}
            <h2>Record history</h2>
            {events
              .filter(
                (e) =>
                  e.record === detail.id || e.changes.ids?.includes(detail.id),
              )
              .map((e) => (
                <details key={e.id}>
                  <summary>
                    {e.action} · {e.actor} · {date(e.time)}
                  </summary>
                  <pre>{JSON.stringify(e.changes, null, 2)}</pre>
                </details>
              ))}
          </div>
        </Modal>
      )}
    </>
  );
}
