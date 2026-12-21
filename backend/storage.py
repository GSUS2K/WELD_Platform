"""Offline database location and verified SQLite backups."""

import os
import sqlite3
import sys
from datetime import datetime
from pathlib import Path

from sqlalchemy.engine import URL


def data_root():
    base = Path(os.getenv("LOCALAPPDATA", Path.home() / ".local/share")) / "WELD"
    folder = Path(os.getenv("WELD_DATA_DIR", base)).expanduser().resolve()
    folder.mkdir(parents=True, exist_ok=True, mode=0o700)
    return folder


def copy_verified(src, dest):
    if dest.exists():
        raise FileExistsError(dest)
    temp = dest.with_suffix(".partial")
    if temp.exists():
        raise FileExistsError(temp)
    a = sqlite3.connect(src.as_uri() + "?mode=ro", uri=True)
    b = sqlite3.connect(temp)
    try:
        a.backup(b)
        if (
            b.execute("pragma integrity_check").fetchall() != [("ok",)]
            or b.execute("pragma foreign_key_check").fetchone()
        ):
            raise ValueError("Failed database verification")
    finally:
        a.close()
        b.close()
    temp.rename(dest)


def location():
    if os.getenv("DATABASE_URL"):
        return os.environ["DATABASE_URL"]
    target = data_root() / "weld.db"
    old = Path(__file__).resolve().with_name("weldauto.db")
    if not target.exists() and old.exists() and not os.getenv("WELD_DATA_DIR"):
        copy_verified(old, target)
    return URL.create("sqlite", database=str(target))


def backup():
    if os.getenv("DATABASE_URL"):
        raise ValueError("External database. Use native database backup tools.")
    source = data_root() / "weld.db"
    target = (
        source.parent / "backups" / datetime.now().strftime("weld-%Y%m%d-%H%M%S-%f.db")
    )
    target.parent.mkdir(exist_ok=True)
    copy_verified(source, target)
    return target


if __name__ == "__main__":
    if os.getenv("DATABASE_URL"):
        sys.exit("Use native backup tools for DATABASE_URL.")
    location()
    if len(sys.argv) == 3 and sys.argv[1] == "restore":
        src = Path(sys.argv[2]).resolve()
        dest = data_root() / "weld.db"
        if (
            input(
                "Stop WELD first. Type RESTORE to replace the local database after backup: "
            )
            != "RESTORE"
        ):
            sys.exit(1)
        print("Previous database", backup())
        staged = dest.with_suffix(".restore")
        copy_verified(src, staged)
        from contextlib import closing
        with closing(sqlite3.connect(staged)) as db, db:
            db.execute("delete from sessions")
        staged.replace(dest)
    else:
        print(backup())
