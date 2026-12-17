"""Export stored runs as CSV files, to look at them in a spreadsheet or load them for analysis.

Read-only on the database. Writes into OUTPUT_DIR:
  runs.csv                       one row per exported run (columns + summary values)
  <started>_<variant>_<run_id8>/
      run.json                   everything except events and time series (device, calibration, config, …)
      events.csv                 one row per event
      timeseries.csv             one row per sample
      calibration_samples.csv    breath runs only: the raw calibration samples used for the range
Calibration attempts (game micCalibration, variant sun) are exported the same way: their timeseries.csv has the raw
mic level of every frame with the phase shown (countdown / in / out) and whether it counted (used).
Runs that already have a folder are skipped unless --overwrite is given — except a folder of a run that was 'partial'
when exported and has grown since (e.g. now complete): that one is exported again.
"""
import argparse
import csv
import json
import logging
import shutil
import sys
from pathlib import Path

from db_common import add_filter_args, connect, load_doc, local_time, query, select_ids, setup_logging

"""
SETTINGS (defaults; the command line arguments override them)
"""
OUTPUT_DIR = Path("game_runs_export")
OVERWRITE = False

log = logging.getLogger(__name__)


def write_csv(path, rows, fieldnames):
    with path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(rows)


def export_run(doc, folder):
    folder.mkdir(parents=True)

    events = doc.get("events") or []
    extra = sorted({k for e in events for k in e} - {"t_ms", "type"})
    write_csv(folder / "events.csv", events, ["t_ms", "type", *extra])

    ts = doc.get("timeseries") or {}
    columns = [k for k, v in ts.items() if isinstance(v, list)]
    with (folder / "timeseries.csv").open("w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(columns)
        writer.writerows(zip(*(ts[c] for c in columns)))

    cal = doc.get("calibration")
    if cal and cal.get("samples"):
        rows = [{"phase": phase, "index": i, "raw": v}
                for phase in ("inhale", "exhale") for i, v in enumerate(cal["samples"].get(phase, []))]
        write_csv(folder / "calibration_samples.csv", rows, ["phase", "index", "raw"])

    meta = {k: v for k, v in doc.items() if k not in ("events", "timeseries")}
    if meta.get("calibration"):
        meta["calibration"] = {k: v for k, v in meta["calibration"].items() if k != "samples"}
    meta["timeseries_info"] = {k: v for k, v in ts.items() if not isinstance(v, list)}
    (folder / "run.json").write_text(json.dumps(meta, indent=2, ensure_ascii=False), encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description="Export stored game runs as CSV files.")
    add_filter_args(parser)
    parser.add_argument("--output", type=Path, default=OUTPUT_DIR, help=f"output directory (default: {OUTPUT_DIR})")
    parser.add_argument("--overwrite", action="store_true", default=OVERWRITE,
                        help="re-export runs that already have a folder")
    args = parser.parse_args()
    setup_logging(args.verbose)

    conn = connect(args.db_local)
    ids = select_ids(conn, args.run_id, args.since, args.game, args.last, args.subject, args.status)
    args.output.mkdir(parents=True, exist_ok=True)
    log.info("Exporting %d run(s) to %s", len(ids), args.output.resolve())

    index, exported, skipped = [], 0, 0
    for row_id in ids:
        [row] = query(conn, "SELECT id, run_id, started_at FROM game_runs WHERE id = %s", (row_id,))
        started = local_time(row["started_at"]).replace(" ", "_").replace(":", "-")
        doc = load_doc(conn, row_id)
        subject = "".join(c if c.isalnum() or c in "-_" else "_" for c in (doc.get("subject_id") or "nosubject"))
        folder = args.output / f"{subject}_{started}_{doc.get('variant')}_{row['run_id'][:8]}"
        summary = doc.get("summary") or {}
        status = doc.get("status", "complete")
        duration = (doc.get("time") or {}).get("duration_s")
        index.append({"folder": folder.name, "id": row["id"], "run_id": row["run_id"],
                      "subject_id": doc.get("subject_id"),
                      "session_id": doc.get("session_id"), "run_index": doc.get("run_index"),
                      "game": doc.get("game"), "variant": doc.get("variant"), "status": status,
                      "started_vienna": local_time(row["started_at"]), "duration_s": duration,
                      # scalar summary values only (calibration summaries also hold nested stats)
                      **{k: v for k, v in summary.items() if not isinstance(v, (dict, list))}})
        if folder.exists():
            try:
                before = json.loads((folder / "run.json").read_text(encoding="utf-8"))
            except (OSError, ValueError):
                before = {}
            grown = (before.get("status", "complete"), (before.get("time") or {}).get("duration_s")) != (status, duration)
            if not args.overwrite and not grown:
                skipped += 1
                log.debug("skip %s (exists)", folder.name)
                continue
            shutil.rmtree(folder)
        export_run(doc, folder)
        exported += 1
        log.info("  %s", folder.name)

    fields = list(dict.fromkeys(k for r in index for k in r))
    write_csv(args.output / "runs.csv", index, fields)
    log.info("Done: %d exported, %d skipped (already there), index: %s", exported, skipped, args.output / "runs.csv")
    return 0


if __name__ == "__main__":
    sys.exit(main())
