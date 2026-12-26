"""Open a SQLite file that several processes may create at the same moment (#1618, #1619)."""
import sqlite3
import time


def connect(path: str, timeout: float = 30) -> sqlite3.Connection:
    """An autocommit connection in WAL mode.

    The switch to WAL takes an exclusive lock and fails at once instead of waiting, so it is retried until `timeout`.
    """
    deadline = time.monotonic() + timeout
    while True:
        db = sqlite3.connect(path, timeout=timeout, isolation_level=None)
        try:
            db.execute("PRAGMA journal_mode=WAL")
            return db
        except sqlite3.OperationalError as error:
            db.close()
            if "locked" not in str(error) or time.monotonic() >= deadline:
                raise
            time.sleep(0.02)
        except BaseException:
            db.close()
            raise
