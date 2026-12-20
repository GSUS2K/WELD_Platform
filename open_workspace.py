"""Launch the local browser only when the workspace is reachable."""
import os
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
            return b"<title>WeldAuto" in response.read(4096)
    except OSError:
        return False


def open_when_ready():
    for _ in range(120):
        if ready():
            webbrowser.open(URL)
            return
        time.sleep(0.25)


if __name__ == "__main__":
    if "--existing" in sys.argv:
        if not ready():
            sys.exit(1)
        webbrowser.open(URL)
        sys.exit(0)

    import uvicorn

    os.chdir(Path(__file__).resolve().parent / "backend")
    sys.path.insert(0, os.getcwd())
    threading.Thread(target=open_when_ready, daemon=True).start()
    uvicorn.run("main:app", host="127.0.0.1", port=8080)
