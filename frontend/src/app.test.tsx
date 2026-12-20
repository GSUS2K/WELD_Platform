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
    batches: [],
  };
  vi.stubGlobal("fetch", async (url) => ({
    ok: true,
    status: 200,
    json: async () =>
      url.endsWith("session")
        ? { name: "Test", permissions: ["admin"], statuses: ["Draft"] }
        : state,
  }));
  await import("./main");
  expect(await screen.findByText("Total welds")).toBeTruthy();
  fireEvent.click(screen.getByText("Overall Master"));
  expect(await screen.findByText("1 records")).toBeTruthy();
  expect(
    await screen.findByRole("treegrid").catch(() => screen.getByRole("grid")),
  ).toBeTruthy();
  fireEvent.click(screen.getByText("Weekly Imports"));
  expect(await screen.findByText("Import history")).toBeTruthy();
});
