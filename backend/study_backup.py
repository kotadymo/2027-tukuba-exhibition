"""Offline SQLite backup. Restores are always written to a new file."""

import argparse
import sqlite3
from contextlib import closing
from pathlib import Path


def copy_database(source, destination):
    source = Path(source).resolve(strict=True)
    destination = Path(destination)
    with closing(sqlite3.connect(source.as_uri() + "?mode=ro", uri=True)) as src:
        if not src.execute(
            "SELECT 1 FROM sqlite_master WHERE name='study_work'"
        ).fetchone():
            raise ValueError("安全学習DBを指定してください")
        destination.touch(exist_ok=False)
        try:
            with closing(sqlite3.connect(destination)) as dst:
                src.backup(dst)
                if dst.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
                    raise ValueError("整合性チェックに失敗しました")
        except Exception:
            destination.unlink(missing_ok=True)
            raise


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["backup", "restore"])
    parser.add_argument("source")
    parser.add_argument("destination")
    args = parser.parse_args()
    copy_database(args.source, args.destination)
