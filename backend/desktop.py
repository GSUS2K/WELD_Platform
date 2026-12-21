"""Standalone Windows entry point. Serve only loopback, with per-user storage."""

import os
import queue
import socket
import sys
import tempfile
import threading
import time
import traceback
import webbrowser
from pathlib import Path
from urllib.request import build_opener, ProxyHandler

ROOT = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent.parent))
URL = "http://127.0.0.1:8080/"
events = queue.Queue()
stop = threading.Event()


def open_url(url):
    return build_opener(ProxyHandler({})).open(url, timeout=3)


def run(check=False):
    import uvicorn
    from alembic import command
    from alembic.config import Config
    from alembic.runtime.migration import MigrationContext
    from alembic.script import ScriptDirectory
    from db import engine
    from storage import backup

    cfg = Config()
    cfg.set_main_option(
        "script_location", str(ROOT / "backend" / "migrations").replace("%", "%%")
    )
    with engine.connect() as conn:
        current = MigrationContext.configure(conn).get_current_revision()
    if current != ScriptDirectory.from_config(cfg).get_current_head():
        if current:
            backup()
        command.upgrade(cfg, "head")
    from main import app

    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0 if check else 8080))
        local = f"http://127.0.0.1:{sock.getsockname()[1]}/"
        server = uvicorn.Server(
            uvicorn.Config(
                app,
                log_config=None,
                access_log=False,
                host="127.0.0.1",
                http="h11",
                loop="asyncio",
                ws="none",
                lifespan="on",
            )
        )
        worker = threading.Thread(target=server.run, kwargs={"sockets": [sock]})
        worker.start()
        try:
            until = time.monotonic() + 60
            while not server.started:
                if not worker.is_alive() or time.monotonic() > until:
                    raise RuntimeError("The local service could not start.")
                time.sleep(0.1)
            with open_url(local) as response:
                html = response.read().decode()
                if "WELD" not in html:
                    raise RuntimeError("Interface unavailable")
            if check:
                import re
                import json
                from workbooks import read, write
                from auth import hasher
                from secrets import token_hex
                from seed import setup
                from db import Session, User, Dataset

                for asset in re.findall(r'(?:src|href)="(/assets/[^"]+)"', html):
                    with open_url(local + asset[1:]) as response:
                        assert response.read()
                with open_url(local + "api/session") as response:
                    assert json.load(response)["setup"]
                secret = token_hex(24)
                hashed = hasher.hash(secret)
                assert hasher.verify(hashed, secret)
                with Session.begin() as s:
                    user = User(
                        name="check", password=hashed, scope=[], role="Administrator"
                    )
                    s.add(user)
                    s.flush()
                    setup(s, user, False, True)
                    assert s.query(Dataset).count() == 9
                assert read(write(["Code"], [["001"]]))["rows"][0][1]["Code"] == "001"
                backup()
                return
            events.put("ready")
            while not stop.wait(0.2):
                if not worker.is_alive():
                    raise RuntimeError("The local service stopped unexpectedly.")
        finally:
            server.should_exit = True
            worker.join()
            engine.dispose()


def start():
    try:
        run()
    except Exception:
        events.put(traceback.format_exc())
    finally:
        events.put("ended")


def desktop():
    import tkinter as tk
    from tkinter import messagebox

    root = tk.Tk()
    root.title("WELD")
    root.resizable(False, False)
    root.configure(bg="#092838", padx=26, pady=22)
    if (ROOT / "weld.ico").exists():
        root.iconbitmap(str(ROOT / "weld.ico"))
    tk.Label(
        root, text="WELD", font=("Segoe UI", 22, "bold"), fg="#30d6c1", bg="#092838"
    ).pack(anchor="w")
    tk.Label(
        root,
        text="Weld Evaluation, Logging & Documentation",
        font=("Segoe UI", 10),
        fg="white",
        bg="#092838",
    ).pack(anchor="w")
    status = tk.StringVar(value="Starting your local workspace…")
    tk.Label(
        root,
        textvariable=status,
        font=("Segoe UI", 10),
        fg="white",
        bg="#092838",
        justify="left",
        anchor="w",
        width=47,
        height=3,
    ).pack(pady=8)
    bar = tk.Frame(root, bg="#092838")
    bar.pack(fill="x")
    launch = tk.Button(
        bar,
        text="Open WELD",
        width=17,
        relief="flat",
        bg="#30d6c1",
        state="disabled",
        command=lambda: webbrowser.open(URL),
    )
    launch.pack(side="left")

    def close():
        stop.set()
        status.set("Stopping WELD…")
        launch.configure(state="disabled")

    tk.Button(bar, text="Stop and exit", width=16, relief="flat", command=close).pack(
        side="right"
    )
    root.protocol("WM_DELETE_WINDOW", close)

    def poll():
        while not events.empty():
            item = events.get()
            if item == "ended":
                root.destroy()
                return
            if item == "ready" and not stop.is_set():
                launch.configure(state="normal")
                status.set(
                    "Running at " + URL + "\nKeep this window open while using WELD."
                )
                webbrowser.open(URL)
            elif item != "ready":
                messagebox.showerror("WELD startup failed", item)
        root.after(150, poll)

    try:
        with open_url(URL) as r:
            if "WELD" in r.read(4096).decode(errors="ignore"):
                webbrowser.open(URL)
                root.destroy()
                return
    except OSError:
        pass
    threading.Thread(target=start).start()
    root.after(100, poll)
    root.mainloop()


if __name__ == "__main__":
    import multiprocessing

    multiprocessing.freeze_support()
    os.environ.pop("DATABASE_URL", None)
    if "--check" in sys.argv:
        try:
            if getattr(sys, "frozen", False):
                import tkinter as tk

                root = tk.Tk()
                root.withdraw()
                root.iconbitmap(str(ROOT / "weld.ico"))
                root.update_idletasks()
                root.destroy()
            with tempfile.TemporaryDirectory() as tmp:
                os.environ["WELD_DATA_DIR"] = tmp
                run(True)
        except Exception:
            Path(tempfile.gettempdir(), "WELD-check-error.log").write_text(
                traceback.format_exc(), encoding="utf8"
            )
            sys.exit(1)
    else:
        desktop()
