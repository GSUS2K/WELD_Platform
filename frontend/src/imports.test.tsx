// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import Imports from "./Imports";

it("suggests a populated weekly sheet and exact layout without applying a spec", async () => {
  const sheet = "Master Backup";
  const names = ["[A] ID", "[B] ID", "[C] Untitled"];
  const config = {
    policy: {},
    weld: [{ name: "Weld No." }, { name: "Spec." }],
    profiles: { weekly: { "Weld No.": names[1] } },
    formats: { weekly: { kind: "weld", header: "1", sheet, headers: names } },
  };
  const fetch = vi.fn(async (url) => ({
    ok: true,
    status: 200,
    json: async () =>
      url.includes("sheet=")
        ? { names, rows: [[2, { [names[1]]: "A01" }]] }
        : {
            sheets: ["Cover", sheet],
            hasData: { [sheet]: true },
            headers: { [sheet]: 1 },
          },
  }));
  vi.stubGlobal("fetch", fetch);
  const view = render(
    <Imports
      db={{ batches: [], datasets: [] }}
      p={{ id: 1, config }}
      run={(fn) => fn()}
      me={{ permissions: ["edit"] }}
    />,
  );
  try {
    fireEvent.change(view.container.querySelector("input[type=file]")!, {
      target: { files: [new File(["test"], "weekly.xlsm")] },
    });
    expect(
      ((await screen.findByLabelText("Worksheet")) as HTMLSelectElement).value,
    ).toBe(sheet);
    fireEvent.click(screen.getByText("Read headings"));
    expect(await screen.findByText("A01")).toBeTruthy();
    expect(
      (
        screen
          .getByText("Spec.")
          .closest("tr")!
          .querySelector("select") as HTMLSelectElement
      ).value,
    ).toBe("");
    expect(fetch).toHaveBeenCalledTimes(2);
  } finally {
    view.unmount();
    vi.unstubAllGlobals();
  }
});
