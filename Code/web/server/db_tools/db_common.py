"""Shared helpers for the game_runs database tools: login from server/db.local, connection, row loading."""
import json
import logging
import ssl
from pathlib import Path

import pymysql
import pymysql.cursors

"""
SETTINGS
"""
DB_LOCAL = Path(__file__).resolve().parents[1] / "db.local"   # server/db.local (gitignored)
CONNECT_TIMEOUT_SECS = 15
LOCAL_TZ = "Europe/Vienna"                                     # for displaying times

log = logging.getLogger(__name__)


def setup_logging(verbose=False):
    logging.basicConfig(level=logging.DEBUG if verbose else logging.INFO, format="%(levelname)-7s %(message)s")


def read_db_local(path=DB_LOCAL):
    """KEY=value lines of db.local as a dict (comments and empty lines skipped)."""
    if not path.is_file():
        raise SystemExit(f"Login file not found: {path} (fill in server/db.local first)")
    values = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            key, value = line.split("=", 1)
            values[key.strip()] = value.strip()
    return values


def connect(path=DB_LOCAL):
    """Connection with the admin account from db.local. Times are read and written as UTC."""
    cfg = read_db_local(path)
    tls = None
    if cfg.get("DB_SSL", "false").lower() == "true":
        tls = ssl.create_default_context()
        tls.check_hostname = False          # the university server uses a self-signed certificate
        tls.verify_mode = ssl.CERT_NONE
    try:
        conn = pymysql.connect(
            host=cfg["DB_HOST"], port=int(cfg.get("DB_PORT") or 3306),
            user=cfg["DB_ADMIN_USER"], password=cfg["DB_ADMIN_PASSWORD"], database=cfg["DB_NAME"],
            charset="utf8mb4", cursorclass=pymysql.cursors.DictCursor,
            connect_timeout=CONNECT_TIMEOUT_SECS, ssl=tls, autocommit=True,
        )
    except pymysql.err.OperationalError as e:
        raise SystemExit(f"Could not connect to {cfg.get('DB_HOST')} ({e.args[-1]}). "
                         "Off campus? The database is only reachable over the university VPN.")
    with conn.cursor() as cur:
        cur.execute("SET time_zone = '+00:00'")
    return conn


def query(conn, sql, params=None):
    with conn.cursor() as cur:
        cur.execute(sql, params)
        return cur.fetchall()


def load_doc(conn, row_id):
    """The full run document (the `data` column) of one row, parsed."""
    rows = query(conn, "SELECT data FROM game_runs WHERE id = %s", (row_id,))
    return json.loads(rows[0]["data"]) if rows else None


def select_ids(conn, run_ids=None, since=None, game=None, last=None, subject=None, status=None):
    """Row ids (oldest first) matching the common filters of the tools."""
    where, params = [], []
    if run_ids:
        where.append("run_id IN (" + ",".join(["%s"] * len(run_ids)) + ")")
        params += run_ids
    if since:
        where.append("started_at >= %s")
        params.append(since)
    if game:
        where.append("(game = %s OR variant = %s)")
        params += [game, game]
    if subject:
        where.append("subject_id = %s")
        params.append(subject)
    if status:
        where.append("status = %s")
        params.append(status)
    sql = "SELECT id FROM game_runs" + (" WHERE " + " AND ".join(where) if where else "") + " ORDER BY started_at, id"
    ids = [r["id"] for r in query(conn, sql, params)]
    return ids[-last:] if last else ids


def add_filter_args(parser):
    parser.add_argument("--run_id", "--run-id", nargs="+", help="only these runs (run_id values)")
    parser.add_argument("--since", help="only runs started at or after this UTC time, e.g. 2026-12-17 or '2026-12-17 08:00'")
    parser.add_argument("--game", help="only this game or variant: trainingGame, trainingGameControl, micCalibration "
                                       "(calibration attempts), breath, tap or sun (= micCalibration)")
    parser.add_argument("--status", choices=["complete", "partial"],
                        help="only finished runs (complete) or runs stopped early (partial)")
    parser.add_argument("--subject", help="only runs of this subject ID")
    parser.add_argument("--last", type=int, help="only the N most recent runs (after the other filters)")
    parser.add_argument("--db_local", "--db-local", type=Path, default=DB_LOCAL,
                        help=f"login file (default: {DB_LOCAL})")
    parser.add_argument("-v", "--verbose", action="store_true", help="more output")


def local_time(dt):
    """A UTC datetime from the database as 'YYYY-MM-DD HH:MM:SS' Vienna time."""
    from datetime import timezone
    from zoneinfo import ZoneInfo
    if dt is None:
        return ""
    return dt.replace(tzinfo=timezone.utc).astimezone(ZoneInfo(LOCAL_TZ)).strftime("%Y-%m-%d %H:%M:%S")
