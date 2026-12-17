"""Overview of the game_runs table: totals, runs per game and per day, and the most recent runs.

Read-only. Works on the extracted columns and on JSON values computed in the database, so it doesn't download the
(up to ~1 MB) run documents.
"""
import argparse
import logging
import sys

from db_common import add_filter_args, connect, local_time, query, select_ids, setup_logging

"""
SETTINGS (defaults; the command line arguments override them)
"""
RECENT_RUNS = 15      # how many of the most recent runs to list

log = logging.getLogger(__name__)


def print_table(rows, columns):
    """rows: list of dicts; columns: list of (key, header)."""
    if not rows:
        print("  (none)")
        return
    cells = [[("" if r.get(k) is None else str(r[k])) for k, _ in columns] for r in rows]
    widths = [max(len(h), *(len(c[i]) for c in cells)) for i, (_, h) in enumerate(columns)]
    print("  " + "  ".join(h.ljust(w) for (_, h), w in zip(columns, widths)))
    print("  " + "  ".join("-" * w for w in widths))
    for c in cells:
        print("  " + "  ".join(v.ljust(w) for v, w in zip(c, widths)))


def main():
    parser = argparse.ArgumentParser(description="Overview of the game_runs table.")
    add_filter_args(parser)
    parser.add_argument("--recent", type=int, default=RECENT_RUNS, help=f"recent runs to list (default: {RECENT_RUNS})")
    args = parser.parse_args()
    setup_logging(args.verbose)

    conn = connect(args.db_local)
    ids = select_ids(conn, args.run_id, args.since, args.game, args.last, args.subject)
    print(f"\nDatabase {conn.db.decode()} on {conn.host}: {len(ids)} run(s) selected")
    if not ids:
        return 0
    id_list = ",".join(str(i) for i in ids)

    [totals] = query(conn, f"""
        SELECT COUNT(*) AS runs, COUNT(DISTINCT session_id) AS sessions,
               COUNT(DISTINCT subject_id) AS subjects, SUM(subject_id IS NULL) AS no_subject,
               MIN(started_at) AS first, MAX(started_at) AS last,
               ROUND(SUM(LENGTH(data)) / 1048576, 1) AS mb
        FROM game_runs WHERE id IN ({id_list})""")
    print(f"  {totals['runs']} runs in {totals['sessions']} sessions from {totals['subjects']} subjects, "
          f"{totals['mb']} MB of run data")
    if totals["no_subject"]:
        print(f"  {totals['no_subject']} run(s) without a subject ID (game opened without ?subject=…)")
    print(f"  first run started {local_time(totals['first'])}, last {local_time(totals['last'])} (Vienna time)")

    print("\nPer game")
    print_table(query(conn, f"""
        SELECT game, variant, COUNT(*) AS runs, ROUND(AVG(duration_s), 1) AS avg_duration_s,
               ROUND(AVG(sheep_delivered), 1) AS avg_sheep, MAX(sheep_delivered) AS max_sheep
        FROM game_runs WHERE id IN ({id_list}) GROUP BY game, variant ORDER BY game"""),
        [("game", "game"), ("variant", "variant"), ("runs", "runs"), ("avg_duration_s", "avg s"),
         ("avg_sheep", "avg sheep"), ("max_sheep", "max sheep")])

    print("\nPer subject")
    print_table(query(conn, f"""
        SELECT COALESCE(subject_id, '(none)') AS subject, SUM(variant = 'breath') AS breath,
               SUM(variant = 'tap') AS tap, MIN(started_at) AS first, MAX(started_at) AS last
        FROM game_runs WHERE id IN ({id_list}) GROUP BY subject_id ORDER BY MIN(started_at)"""),
        [("subject", "subject"), ("breath", "breath runs"), ("tap", "tap runs"), ("first", "first run (UTC)"),
         ("last", "last run (UTC)")])

    print("\nPer day (UTC)")
    print_table(query(conn, f"""
        SELECT DATE(started_at) AS day, SUM(variant = 'breath') AS breath, SUM(variant = 'tap') AS tap,
               COUNT(DISTINCT session_id) AS sessions
        FROM game_runs WHERE id IN ({id_list}) GROUP BY DATE(started_at) ORDER BY day"""),
        [("day", "day"), ("breath", "breath runs"), ("tap", "tap runs"), ("sessions", "sessions")])

    recent = query(conn, f"""
        SELECT id, run_id, subject_id, variant, started_at, duration_s, sheep_delivered,
               JSON_LENGTH(data, '$.events') AS events,
               JSON_VALUE(data, '$.timeseries.n_samples') AS samples,
               JSON_VALUE(data, '$.timeseries.effective_rate_hz') AS rate_hz,
               ROUND(LENGTH(data) / 1024) AS kb,
               JSON_VALUE(data, '$.calibration.continued_anyway') AS cal_forced,
               LEFT(JSON_VALUE(data, '$.device.user_agent'), 60) AS device
        FROM game_runs WHERE id IN ({id_list}) ORDER BY started_at DESC, id DESC LIMIT %s""", (args.recent,))
    for r in recent:
        r["started"] = local_time(r["started_at"])
        r["run_id"] = r["run_id"][:8] + "…"
        r["cal_forced"] = "YES" if str(r["cal_forced"]).lower() in ("1", "true") else ""
    print(f"\nMost recent {len(recent)} run(s) (Vienna time; 'forced' = calibration continued despite a warning)")
    print_table(recent, [("id", "id"), ("run_id", "run_id"), ("subject_id", "subject"), ("variant", "variant"), ("started", "started"),
                         ("duration_s", "s"), ("sheep_delivered", "sheep"), ("events", "events"),
                         ("samples", "samples"), ("rate_hz", "Hz"), ("kb", "KB"), ("cal_forced", "forced"),
                         ("device", "device")])
    print()
    return 0


if __name__ == "__main__":
    sys.exit(main())
