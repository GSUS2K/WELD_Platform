import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
export { Button as B } from "./components/ui/button";
export type Obj = Record<string, any>;
export async function api(path: string, body?: any) {
  const form = body instanceof FormData;
  const r = await fetch("/api/" + path, {
    method: body === undefined ? "GET" : "POST",
    headers: form
      ? { "X-Weld": "local" }
      : { "X-Weld": "local", "Content-Type": "application/json" },
    body: form ? body : JSON.stringify(body),
  });
  if (r.status === 401 && path === "session") return {};
  const data = await r.json().catch(() => null);
  if (!r.ok)
    throw Error(
      Array.isArray(data?.detail)
        ? data.detail.map((x) => x.msg).join(", ")
        : data?.detail || "Service unavailable. Refresh and retry.",
    );
  return data;
}
export function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} onCancel={close}>
      <div className="row between mb-4">
        <h2>{title}</h2>
        <button aria-label="Close" onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function useUnsaved(active: boolean) {
  useEffect(() => {
    if (!active) return;
    function warn(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = true;
    }
    document.body.dataset.unsaved = "true";
    window.addEventListener("beforeunload", warn);
    return () => {
      delete document.body.dataset.unsaved;
      window.removeEventListener("beforeunload", warn);
    };
  }, [active]);
}
export const date = (v: string) => new Date(v).toLocaleString();
export function badge(s: string) {
  return (
    <span
      className={
        "badge " +
        (["Approved", "Accepted", "Validated", "Complete"].includes(s)
          ? "green"
          : ["Rejected", "Requires revision", "Error"].includes(s)
            ? "red"
            : ["Under review", "Pending"].includes(s)
              ? "amber"
              : s === "Draft"
                ? "gray"
                : "blue")
      }
    >
      {s}
    </span>
  );
}
export function download(id: number, name: string, kind = "export") {
  const a = document.createElement("a");
  a.href = "/api/download/" + kind + "/" + id;
  a.download = name;
  a.click();
}
export function Options({ items }: { items: string[] }) {
  return items.map((x) => <option key={x}>{x}</option>);
}
