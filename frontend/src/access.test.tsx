// @vitest-environment jsdom
import { render, fireEvent, screen, cleanup } from "@testing-library/react";
import { it, expect, vi, afterEach } from "vitest";
import Access from "./Access";
import Configure from "./Configure";
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
it("signs in to a local account without triggering setup", async () => {
  const fetcher = vi.fn(async () => ({ ok: true, json: async () => null }));
  vi.stubGlobal("fetch", fetcher);
  render(<Access me={{}} run={(fn) => fn()} busy={false} />);
  expect(screen.getByRole("heading").textContent).toBe("Sign in to WELD");
  expect(document.querySelector(".fullName")?.textContent).toBe(
    "Weld Evaluation, Logging & Documentation",
  );
  expect(screen.queryByText(/synthetic training/i)).toBeNull();
  fireEvent.change(screen.getByPlaceholderText("Enter username"), {
    target: { value: "fixture" },
  });
  const password = screen.getByPlaceholderText(
    "Enter password",
  ) as HTMLInputElement;
  fireEvent.change(password, { target: { value: crypto.randomUUID() } });
  fireEvent.click(screen.getByLabelText("Show password"));
  expect(password.type).toBe("text");
  fireEvent.click(screen.getByText("Sign in"));
  expect(fetcher).toHaveBeenCalledWith(
    "/api/login?first=false&demo=false",
    expect.objectContaining({ method: "POST" }),
  );
});
it("marks changed column definitions as unsaved until the screen is closed", () => {
  const p = { name: "P", version: 1, config: { weld: [], material: [] } };
  const { unmount } = render(<Configure p={p} page={6} />);
  expect(document.body.dataset.unsaved).toBeUndefined();
  fireEvent.click(screen.getByText("Add field"));
  expect(document.body.dataset.unsaved).toBe("true");
  unmount();
  expect(document.body.dataset.unsaved).toBeUndefined();
});

it("keeps welder and output changes in the draft until publication", async () => {
  const policy = {
    identity: ["ISO"],
    original: "Original",
    corrected: "ISO",
    root: "First",
    cap: "Second",
    date: "When",
    fallback: true,
    reverseFallback: true,
    checkWelding: true,
    visual: true,
    visualValue: "Y",
    comments: "Blank",
    defaultStatus: "Accepted",
    applicable: ["Visual", "Status"],
    constants: {},
  };
  const config = {
    profiles: {},
    policy,
    weld: [
      "ISO",
      "Original",
      "First",
      "Second",
      "When",
      "Visual",
      "Status",
    ].map((name) => ({ name })),
    eida: [
      ["Visual", "Visual"],
      ["Status", "Status"],
    ],
  };
  const fetcher = vi.fn(async () => ({
    ok: true,
    json: async () => ({ issues: [], upload: { Visual: "Y" } }),
  }));
  vi.stubGlobal("fetch", fetcher);
  render(
    <Configure
      p={{ name: "Demo", version: 1, id: 1, config }}
      page={7}
      db={{ designs: [] }}
      run={(fn) => fn()}
    />,
  );
  fireEvent.click(
    screen.getByLabelText("Copy second welder into a blank first field"),
  );
  fireEvent.click(screen.getByLabelText("Populate Visual"));
  expect(policy.reverseFallback).toBe(true);
  expect(fetcher).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Preview & test"));
  await screen.findByText("Publish configuration");
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher).toHaveBeenCalledWith(
    "/api/test",
    expect.objectContaining({
      body: expect.stringContaining('"reverseFallback":false'),
    }),
  );
});

it("previews one package by default and includes both only when requested", async () => {
  const Dispatch = (await import("./Dispatch")).default;
  const p = { id: 1, name: "Scope A", project: 1, version: 2 };
  const db = {
    packages: [p, { ...p, id: 2, name: "Scope B" }],
    events: [],
    batches: [],
    records: [1, 2].map((id) => ({
      id,
      revision: 1,
      kind: "weld",
      package: id,
      status: "Draft",
      upload: {},
      context: {},
      data: {},
    })),
  };
  const fetcher = vi.fn(async () => ({
    ok: true,
    json: async () =>
      [1, 2].map((id) => ({
        id,
        values: { Status: "Accepted" },
        warnings: [],
        errors: ["Approval required"],
      })),
  }));
  vi.stubGlobal("fetch", fetcher);
  render(
    <Dispatch
      db={db}
      p={p}
      me={{ permissions: ["export"] }}
      run={(fn) => fn()}
      q=""
    />,
  );
  expect(screen.getByText("Preview filtered (1)")).toBeTruthy();
  fireEvent.click(screen.getByLabelText("Combine packages"));
  fireEvent.click(screen.getByText("Preview filtered (2)"));
  await screen.findByText("0 included · 2 excluded");
  expect(
    (screen.getByText("Generate Excel") as HTMLButtonElement).disabled,
  ).toBe(true);
  expect(fetcher).toHaveBeenCalledTimes(1);
});
