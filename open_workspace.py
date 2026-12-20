"""Launch the local browser only when the workspace is reachable."""
import os
import re
from pathlib import Path
import sys
import threading
import time
import urllib.request
import webbrowser

URL = "http://127.0.0.1:8080/"


def ready():
    try:
        with urllib.request.urlopen(URL, timeout=1) as response:
            return re.search(rb"<title>\s*WELD\b", response.read(4096)) is not None
    except OSError:
        return False


def launch_browser():
    print(f"WELD is ready. If no browser opens, visit {URL}", flush=True)
    try:
        if webbrowser.open(URL):
            return
    except (OSError, webbrowser.Error):
        pass
    print(f"Could not open the default browser. Open {URL} manually.", flush=True)


def open_when_ready():
    for _ in range(120):
        if ready():
            launch_browser()
            return
        time.sleep(0.25)
    print(f"Still waiting for the server. Try {URL} after startup.", flush=True)


if __name__ == "__main__":
    if "--existing" in sys.argv:
        if not ready():
            sys.exit(1)
        launch_browser()
        sys.exit(0)

    import uvicorn

    os.chdir(Path(__file__).resolve().parent / "backend")
    sys.path.insert(0, os.getcwd())
    threading.Thread(target=open_when_ready, daemon=True).start()
    uvicorn.run("main:app", host="127.0.0.1", port=8080)
