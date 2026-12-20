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
