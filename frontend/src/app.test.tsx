// @vitest-environment jsdom
import { it, expect, vi } from "vitest";
import { screen, fireEvent } from "@testing-library/react";
it("displays live counts, renders the register and opens imports", async () => {
  document.body.innerHTML = '<div id="root"></div>';
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  const cfg = {
    rules: [],
    weld: [{ name: "ID", key: true, visible: true }],
    material: [],
    eida: [],
  };
  const state = {
    projects: { 1: "Test" },
    packages: [{ project: 1, name: "P1", id: 1, config: cfg }],
    records: [
      {
        id: 1,
        revision: 1,
        kind: "weld",
        package: 1,
        source: { ID: "A" },
        data: { ID: "A" },
        issues: [],
        status: "Draft",
      },
    ],
    events: [],
    batches: [
      {
        id: 12,
        name: "Weekly.xlsx",
        package: 1,
        closed: false,
        settings: { sheet: "Line 1" },
      },
    ],
  };
  vi.stubGlobal("fetch", async (url) => ({
    ok: true,
    status: 200,
    json: async () =>
      url.endsWith("batch/12")
        ? {
            id: 12,
            rows: [
              {
                line: 2,
                before: { ID: "A" },
                after: { ID: "A" },
                action: "Changed",
                previous: "Draft",
                status: "Under review",
                issues: [],
              },
            ],
          }
        : url.endsWith("session")
          ? { name: "Test", permissions: ["admin"], statuses: ["Draft"] }
          : state,
  }));
  await import("./main");
  expect(
    await screen.findByText("Total welds", {}, { timeout: 8000 }),
  ).toBeTruthy();
  fireEvent.click(screen.getByText("Overall Master"));
  expect(await screen.findByText("1 record")).toBeTruthy();
  expect(
    await screen.findByRole("treegrid").catch(() => screen.getByRole("grid")),
  ).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Details" }));
  expect(await screen.findByText("Properties")).toBeTruthy();
  fireEvent.click(screen.getByLabelText("Add favorite"));
  expect(JSON.parse(localStorage.getItem("wa.Test.favorites")!)).toEqual([1]);
  fireEvent.click(screen.getByLabelText("Close details"));
  vi.spyOn(window, "prompt").mockReturnValue("My register");
  fireEvent.click(screen.getByLabelText("Save search"));
  expect(await screen.findByText("My register")).toBeTruthy();
  fireEvent.click(screen.getByLabelText("Weld Workspace"));
  fireEvent.click(screen.getByText("Weekly Imports"));
  expect(await screen.findByText("Import history")).toBeTruthy();
  fireEvent.click(screen.getByLabelText("Dashboard"));
  fireEvent.click(await screen.findByText("Weekly.xlsx"));
  expect(await screen.findByText("Field comparison")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Review filter"), {
    target: { value: "Blocked" },
  });
  expect(screen.getByText("0 / 1 rows")).toBeTruthy();
  fireEvent.click(screen.getByText("My register"));
  expect(await screen.findByText("1 record")).toBeTruthy();
}, 20000);
