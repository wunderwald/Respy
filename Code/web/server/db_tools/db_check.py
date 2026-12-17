"""Check every stored run for consistency and plausibility.

Read-only. For each run it reports OK, WARN (stored correctly, but something about the run is unusual and worth a
look, e.g. a forced calibration, or a run stopped early) or ERROR (the stored data is inconsistent). Exit code 1 if
any run has an ERROR. Checks game runs and calibration records (game micCalibration).

A run with status 'partial' was stopped early: it holds the data up to its last checkpoint (taken every 20 s and when
the page was left), so it has no run_end event and is shorter than the configured duration — reported as a warning.
"""
import argparse
import logging
import sys
from datetime import datetime, timezone

from db_common import add_filter_args, connect, load_doc, local_time, query, select_ids, setup_logging

"""
SETTINGS (defaults; the command line arguments override them)
"""
# Plausible sampling rates of the time series (Hz). Breath: one row per mic sample (~94 Hz at 48 kHz, ~115 Hz at
# 44.1 kHz). Tap: one row per animation frame (60 Hz on most tablets, 120 Hz on some).
RATE_RANGE_HZ = {"breath": (80, 130), "tap": (45, 125), "sun": (45, 125)}   # sun: calibration, per frame
MAX_GAP_MS = 500              # a longer pause between two time-series rows is reported (tab hidden, mic dropout…)
DURATION_TOLERANCE_S = 1.0    # allowed difference between the run length and the configured game duration
EVENT_TYPES = {
    "breath": {"run_start", "run_end", "sheep_picked_up", "sheep_delivered", "exhale_start", "exhale_end"},
    "tap": {"run_start", "run_end", "sheep_picked_up", "sheep_delivered", "push_start", "push_end", "tap"},
}
ON_OFF_EVENTS = {"breath": ("exhale_start", "exhale_end"), "tap": ("push_start", "push_end")}
CALIBRATION_EVENTS = {"calibration_start", "phase_start", "calibration_end"}
CALIBRATION_PHASES = {"countdown", "in", "out"}
CALIBRATION_OUTCOMES = {"passed", "warning", "aborted", "in_progress"}

log = logging.getLogger(__name__)


def iso_to_db(iso):
    """'2026-12-16T15:46:02.891Z' -> naive UTC datetime, as the database returns it."""
    return datetime.fromisoformat(iso.replace("Z", "+00:00")).astimezone(timezone.utc).replace(tzinfo=None)


def check_run(row, doc):
    """Returns (errors, warnings): lists of messages."""
    errors, warnings = [], []
    if doc is None:
        return ["run document (data column) missing or unreadable"], warnings

    # ── columns vs. document ─────────────────────────────────────────────────
    summary = doc.get("summary") or {}
    time = doc.get("time") or {}
    status = doc.get("status", "complete")   # documents from before checkpoints have no status: complete
    if row["status"] != status:
        errors.append(f"column status={row['status']!r} but document says {status!r}")
    partial = status == "partial"
    for column, value in [("run_id", doc.get("run_id")), ("session_id", doc.get("session_id")),
                          ("subject_id", doc.get("subject_id")),
                          ("game", doc.get("game")), ("variant", doc.get("variant")),
                          ("run_index", doc.get("run_index")), ("sheep_delivered", summary.get("sheep_delivered"))]:
        if row[column] != value:
            errors.append(f"column {column}={row[column]!r} but document says {value!r}")
    for column in ("started_at", "ended_at"):
        try:
            if abs((row[column] - iso_to_db(time[column])).total_seconds()) > 0.001:
                errors.append(f"column {column} {row[column]} differs from document {time[column]}")
        except (KeyError, TypeError, ValueError):
            errors.append(f"document time.{column} missing or not a valid time")
    if not doc.get("subject_id"):
        warnings.append("no subject ID (game opened without ?subject=…)")
    if doc.get("schema_version") != 1:
        warnings.append(f"schema_version {doc.get('schema_version')} (tools written for 1)")

    variant = doc.get("variant")
    if variant not in EVENT_TYPES and variant != "sun":
        errors.append(f"unknown variant {variant!r}")
        return errors, warnings

    # ── duration ─────────────────────────────────────────────────────────────
    duration = time.get("duration_s") or 0
    configured = (doc.get("config") or {}).get("GAME_DURATION_SECS")
    if partial:
        warnings.append(f"stopped early: stored up to its last checkpoint, {duration:.1f} s"
                        + (f" of {configured} s" if configured else ""))
    elif configured is not None and abs(duration - configured) > DURATION_TOLERANCE_S:
        warnings.append(f"run lasted {duration:.1f} s, game is configured for {configured} s")

    # ── time series ──────────────────────────────────────────────────────────
    ts = doc.get("timeseries") or {}
    columns = {k: v for k, v in ts.items() if isinstance(v, list)}
    n = ts.get("n_samples")
    lengths = {k: len(v) for k, v in columns.items()}
    if not columns or "t_ms" not in columns:
        errors.append("time series missing")
    else:
        if len(set(lengths.values())) != 1 or n != lengths["t_ms"]:
            errors.append(f"time-series columns differ in length: {lengths} (n_samples={n})")
        t = columns["t_ms"]
        if any(b < a for a, b in zip(t, t[1:])):
            errors.append("time-series t_ms goes backwards")
        if t:
            if t[0] < 0:
                errors.append(f"first time-series sample at t={t[0]} ms (before the run started)")
            if t[-1] > duration * 1000 + 100:
                errors.append(f"last time-series sample at t={t[-1]} ms, after the run ended ({duration} s)")
            gaps = [(a, b - a) for a, b in zip(t, t[1:]) if b - a > MAX_GAP_MS]
            if gaps:
                longest = max(gaps, key=lambda g: g[1])
                warnings.append(f"{len(gaps)} gap(s) > {MAX_GAP_MS} ms in the time series "
                                f"(longest {longest[1]:.0f} ms at t={longest[0]:.0f} ms)")
        rate = ts.get("effective_rate_hz")
        lo, hi = RATE_RANGE_HZ[variant]
        if rate is not None and not lo <= rate <= hi:
            warnings.append(f"sampling rate {rate} Hz outside the usual {lo}–{hi} Hz")
        for name in ("norm", "smoothed", "boat_pos"):
            values = [v for v in columns.get(name, []) if v is not None]
            if values and (min(values) < 0 or max(values) > 1):
                errors.append(f"{name} outside [0, 1] (min {min(values)}, max {max(values)})")
        for name in ("is_exhale", "prompt_exhale", "is_pushing", "used"):
            if name in columns and set(columns[name]) - {0, 1}:
                errors.append(f"{name} has values other than 0/1")

    if variant == "sun":
        check_calibration(doc, columns, partial, errors, warnings)
        return errors, warnings

    # ── events ───────────────────────────────────────────────────────────────
    events = doc.get("events") or []
    types = [e.get("type") for e in events]
    if not events:
        errors.append("no events")
    else:
        if types[0] != "run_start":
            errors.append(f"first event is {types[0]!r}, expected run_start")
        if types[-1] != "run_end" and not partial:
            errors.append(f"last event is {types[-1]!r}, expected run_end (run incomplete?)")
        if "run_end" in types and partial:
            errors.append("status partial, but the run has a run_end event")
        unknown = set(types) - EVENT_TYPES[variant]
        if unknown:
            errors.append(f"unknown event types {sorted(unknown)}")
        times = [e.get("t_ms") for e in events]
        if any(b < a for a, b in zip(times, times[1:])):
            errors.append("events are not in time order")

        on, off = ON_OFF_EVENTS[variant]
        seq = [x for x in types if x in (on, off)]
        if any(a == b for a, b in zip(seq, seq[1:])) or (seq and seq[0] != on):
            errors.append(f"{on}/{off} events don't alternate")
        sheep = [x for x in types if x in ("sheep_picked_up", "sheep_delivered")]
        if any(a == b for a, b in zip(sheep, sheep[1:])) or (sheep and sheep[0] != "sheep_picked_up"):
            errors.append("sheep_picked_up/sheep_delivered events don't alternate")
        delivered = types.count("sheep_delivered")
        if delivered != summary.get("sheep_delivered"):
            errors.append(f"{delivered} sheep_delivered events but summary says {summary.get('sheep_delivered')}")
        if on not in types:
            warnings.append(f"no {on} events: the player never {'exhaled' if variant == 'breath' else 'pushed'} "
                            "enough to move the boat")
        if variant == "tap" and "tap" not in types:
            warnings.append("no taps recorded")

    # ── breath: calibration ──────────────────────────────────────────────────
    if variant == "breath":
        cal = doc.get("calibration")
        if not cal:
            errors.append("calibration missing")
        else:
            rng = cal.get("range") or {}
            if rng.get("min") is not None and rng.get("max") is not None and rng["min"] >= rng["max"]:
                warnings.append(f"calibration range inverted (min {rng['min']} >= max {rng['max']}): "
                                "the game reacted the wrong way round")
            if cal.get("continued_anyway"):
                warnings.append(f"calibration continued despite warnings {cal.get('warnings')}")
        if not doc.get("audio"):
            warnings.append("audio (microphone) info missing")

    agent = (doc.get("device") or {}).get("user_agent") or ""
    if "TEST" in agent:
        warnings.append(f"test run (user agent {agent!r})")
    return errors, warnings


def check_calibration(doc, columns, partial, errors, warnings):
    """Checks for a calibration record (game micCalibration)."""
    summary = doc.get("summary") or {}
    outcome = summary.get("outcome")
    if outcome not in CALIBRATION_OUTCOMES:
        errors.append(f"summary.outcome {outcome!r}, expected one of {sorted(CALIBRATION_OUTCOMES)}")
    elif outcome in ("aborted", "in_progress"):
        warnings.append(f"calibration {outcome}: the child left before it ended")
    elif outcome == "warning":
        decision = summary.get("decision")
        warnings.append(f"calibration warning {summary.get('warnings')}; "
                        + (f"then: {decision}" if decision else "no decision (page left on the warning screen)"))
    if partial != (outcome in ("aborted", "in_progress") or (outcome == "warning" and not summary.get("decision"))):
        errors.append(f"status {'partial' if partial else 'complete'} doesn't fit outcome {outcome!r}")
    if set(columns.get("phase", [])) - CALIBRATION_PHASES:
        errors.append(f"unknown phases {sorted(set(columns['phase']) - CALIBRATION_PHASES)}")
    types = [e.get("type") for e in doc.get("events") or []]
    if not types or types[0] != "calibration_start":
        errors.append("first event is not calibration_start")
    if set(types) - CALIBRATION_EVENTS:
        errors.append(f"unknown event types {sorted(set(types) - CALIBRATION_EVENTS)}")
    if not partial and outcome in ("passed", "warning") and "calibration_end" not in types:
        errors.append("finished calibration without a calibration_end event")
    if not doc.get("audio"):
        warnings.append("audio (microphone) info missing")


def main():
    parser = argparse.ArgumentParser(description="Check the stored game runs for consistency and plausibility.")
    add_filter_args(parser)
    parser.add_argument("--quiet", action="store_true", help="only list runs with warnings or errors")
    args = parser.parse_args()
    setup_logging(args.verbose)

    conn = connect(args.db_local)
    ids = select_ids(conn, args.run_id, args.since, args.game, args.last, args.subject, args.status)
    print(f"\nChecking {len(ids)} run(s)\n")
    counts = {"OK": 0, "WARN": 0, "ERROR": 0}
    for row_id in ids:
        [row] = query(conn, """SELECT id, run_id, session_id, subject_id, run_index, game, variant, status, started_at,
                                      ended_at, duration_s, sheep_delivered FROM game_runs WHERE id = %s""", (row_id,))
        try:
            doc = load_doc(conn, row_id)
        except ValueError:
            doc = None
        errors, warnings = check_run(row, doc)
        status = "ERROR" if errors else "WARN" if warnings else "OK"
        counts[status] += 1
        if status == "OK" and args.quiet:
            continue
        print(f"{status:5}  id {row['id']:<5} {row['variant'] or '?':6} {row['status']:8} {local_time(row['started_at'])}  "
              f"subject {row['subject_id'] or '-':10} {row['run_id']}")
        for msg in errors:
            print(f"         ERROR  {msg}")
        for msg in warnings:
            print(f"         warn   {msg}")
    print(f"\n{counts['OK']} OK, {counts['WARN']} with warnings, {counts['ERROR']} with errors\n")
    return 1 if counts["ERROR"] else 0


if __name__ == "__main__":
    sys.exit(main())
