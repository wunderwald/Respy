"""End-to-end test of the live data endpoint: send a test run, find it in the database, then delete it.

Steps:
  1. GET the endpoint             -> must answer 405 "POST only" (PHP runs, config found)
  2. GET api/config.php           -> must not reveal the database password
  3. POST the first half of a test run as a checkpoint (status partial) -> 201 "stored"
  4. POST the whole run (status complete) -> 200 "updated", replaces the checkpoint
  5. read it back from the database and compare it with what was sent
  6. POST the old checkpoint again (arriving late) -> 200 "duplicate", the complete run stays
  7. POST the complete run again  -> 200 "duplicate" (retries aren't stored twice)
  8. POST a test calibration record -> 201 "stored"
  9. delete the test rows (skip with --keep)

The test run is marked as such (device.user_agent = "DB-ROUNDTRIP-TEST"), so db_check.py flags it if it's kept.
Exit code 1 if any step fails.
"""
import argparse
import json
import logging
import math
import random
import sys
import urllib.error
import urllib.request
import uuid
from datetime import datetime, timedelta, timezone

from db_common import DB_LOCAL, connect, query, setup_logging

"""
SETTINGS (defaults; the command line arguments override them)
"""
ENDPOINT_URL = "https://<site>/api/runs.php"     # placeholder: pass --url
TEST_AGENT = "DB-ROUNDTRIP-TEST"
TIMEOUT_SECS = 30

log = logging.getLogger(__name__)


def iso(dt):
    return dt.strftime("%Y-%m-%dT%H:%M:%S.") + f"{dt.microsecond // 1000:03d}Z"


def make_test_run(variant, seconds):
    """A run document shaped like the games' (same keys and sizes), with synthetic values."""
    start = datetime.now(timezone.utc).replace(microsecond=0) - timedelta(seconds=seconds)
    end = start + timedelta(seconds=seconds)
    rate = 110 if variant == "breath" else 60
    n = seconds * rate
    t = [round(i * 1000 / rate, 1) for i in range(n)]
    phase = [math.sin(2 * math.pi * ti / 6000) for ti in t]        # 10 breaths/min
    boat = [round((math.sin(ti / 2000) + 1) / 2, 4) for ti in t]
    events = [{"t_ms": 0, "type": "run_start"}, {"t_ms": 0, "type": "sheep_picked_up", "initial": True},
              {"t_ms": 3500, "type": "sheep_delivered", "sheep_delivered": 1}]
    on, off = ("exhale_start", "exhale_end") if variant == "breath" else ("push_start", "push_end")
    for k in range(seconds // 6):
        events += [{"t_ms": k * 6000 + 300, "type": on}, {"t_ms": k * 6000 + 3300, "type": off, "duration_ms": 3000}]
        if variant == "tap":
            events += [{"t_ms": k * 6000 + 150 + j * 140, "type": "tap"} for j in range(22)]
    events.sort(key=lambda e: e["t_ms"])          # stable: run_start stays before sheep_picked_up
    events.append({"t_ms": seconds * 1000, "type": "run_end", "reason": "time_up", "sheep_delivered": 1})
    if variant == "breath":
        ts = {"raw": [round(0.01 + 0.03 * max(0, p) + random.random() * 0.002, 6) for p in phase],
              "norm": [round(max(0, p), 4) for p in phase], "smoothed": [round(max(0, p), 4) for p in phase],
              "is_exhale": [int(p > 0.4) for p in phase], "boat_pos": boat}
    else:
        ts = {"taps_in_window": [3 if p > 0 else 0 for p in phase], "is_pushing": [int(p > 0) for p in phase],
              "boat_pos": boat}
    doc = {
        "schema_version": 1, "run_id": str(uuid.uuid4()),
        "game": "trainingGame" if variant == "breath" else "trainingGameControl", "variant": variant,
        "subject_id": TEST_AGENT, "session_id": str(uuid.uuid4()), "run_index": 1, "exported_at": iso(end),
        "time": {"started_at": iso(start), "ended_at": iso(end), "started_at_epoch_ms": start.timestamp() * 1000,
                 "duration_s": seconds, "timezone": "Europe/Vienna", "utc_offset_min": 60},
        "device": {"user_agent": TEST_AGENT},
        "config": {"GAME_DURATION_SECS": seconds},
        "summary": {"sheep_delivered": 1},
        "events": events,
        "timeseries": {"n_samples": n, "effective_rate_hz": rate, "t_ms": t, **ts},
    }
    if variant == "breath":
        doc["calibration"] = {"range": {"min": 0.011, "max": 0.04}, "warnings": [], "continued_anyway": False}
        doc["audio"] = {"device_label": TEST_AGENT}
    return doc


def checkpoint_of(doc, fraction):
    """The same run as a checkpoint taken after `fraction` of it (status partial, no run_end yet)."""
    cut_ms = doc["time"]["duration_s"] * 1000 * fraction
    ts = doc["timeseries"]
    keep = sum(1 for t in ts["t_ms"] if t <= cut_ms)
    start = datetime.fromisoformat(doc["time"]["started_at"].replace("Z", "+00:00"))
    part = json.loads(json.dumps(doc))
    part["status"] = "partial"
    part["time"]["duration_s"] = round(cut_ms / 1000, 3)
    part["time"]["ended_at"] = iso(start + timedelta(milliseconds=cut_ms))
    part["events"] = [e for e in doc["events"] if e["t_ms"] <= cut_ms and e["type"] != "run_end"]
    part["timeseries"] = {k: (v[:keep] if isinstance(v, list) else v) for k, v in ts.items()}
    part["timeseries"]["n_samples"] = keep
    return part


def make_test_calibration():
    """A calibration record shaped like MicCalibration's (game micCalibration), synthetic values."""
    end = datetime.now(timezone.utc).replace(microsecond=0)
    start = end - timedelta(seconds=21)
    t, phase, cycle, raw, used = [], [], [], [], []
    for i in range(21 * 60):
        ms = i * 1000 / 60
        k = ms - 3000
        ph = "countdown" if k < 0 else ("in" if (k % 6000) < 3000 else "out")
        t.append(round(ms, 1)); phase.append(ph); cycle.append(None if k < 0 else int(k // 6000))
        raw.append(round((0.03 if ph == "out" else 0.004) + random.random() * 0.002, 6))
        used.append(int(ph != "countdown" and (k % 3000) >= 700))
    return {
        "schema_version": 1, "run_id": str(uuid.uuid4()), "status": "complete",
        "game": "micCalibration", "variant": "sun",
        "subject_id": TEST_AGENT, "session_id": str(uuid.uuid4()), "run_index": 1, "exported_at": iso(end),
        "time": {"started_at": iso(start), "ended_at": iso(end), "started_at_epoch_ms": start.timestamp() * 1000,
                 "duration_s": 21, "timezone": "Europe/Vienna", "utc_offset_min": 60},
        "device": {"user_agent": TEST_AGENT}, "audio": {"device_label": TEST_AGENT},
        "config": {"COUNTDOWN_S": 3, "CYCLES": 3},
        "summary": {"attempt": 1, "outcome": "passed", "warnings": [], "decision": None},
        "events": [{"t_ms": 0, "type": "calibration_start", "attempt": 1},
                   {"t_ms": 21000, "type": "calibration_end"}],
        "timeseries": {"n_samples": len(t), "effective_rate_hz": 60, "t_ms": t, "raw": raw, "phase": phase,
                       "cycle": cycle, "used": used},
    }


def http(url, body=None):
    """(status, text) of a GET (body None) or JSON POST."""
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(url, data=data, method="GET" if body is None else "POST",
                                 headers={"Content-Type": "application/json", "User-Agent": TEST_AGENT})
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT_SECS) as res:
            return res.status, res.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode("utf-8", "replace")


def main():
    parser = argparse.ArgumentParser(description="End-to-end test of the live data endpoint and the database.")
    parser.add_argument("--url", default=ENDPOINT_URL, help="endpoint URL, e.g. https://<site>/api/runs.php")
    parser.add_argument("--variant", choices=["breath", "tap"], default="breath", help="kind of test run (default: breath)")
    parser.add_argument("--seconds", type=int, default=300, help="length of the test run; 300 = full size, ~1.3 MB (default)")
    parser.add_argument("--keep", action="store_true", help="don't delete the test row at the end")
    parser.add_argument("--db_local", "--db-local", default=DB_LOCAL, help=f"login file (default: {DB_LOCAL})")
    parser.add_argument("-v", "--verbose", action="store_true")
    args = parser.parse_args()
    setup_logging(args.verbose)
    if "<site>" in args.url:
        parser.error("pass the endpoint with --url https://<your site>/api/runs.php")

    failures = []

    def step(ok, text):
        log.info("%s  %s", "PASS" if ok else "FAIL", text)
        if not ok:
            failures.append(text)
        return ok

    status, text = http(args.url)
    step(status == 405 and '"POST only"' in text, f"GET endpoint -> {status} {text[:80]}")

    config_url = args.url.rsplit("/", 1)[0] + "/config.php"
    status, text = http(config_url)
    step("password" not in text, f"GET config.php -> {status}, {'password VISIBLE!' if 'password' in text else 'nothing revealed'}")

    doc = make_test_run(args.variant, args.seconds)
    doc["status"] = "complete"
    part = checkpoint_of(doc, 0.5)
    body_mb = len(json.dumps(doc)) / 1048576
    status, text = http(args.url, part)
    if not step(status == 201 and '"stored"' in text,
                f"POST checkpoint (half the run, partial, run_id {doc['run_id']}) -> {status} {text[:80]}"):
        return 1
    status, text = http(args.url, doc)
    step(status == 200 and '"updated"' in text, f"POST complete run ({body_mb:.2f} MB) -> {status} {text[:80]}")
    cal = make_test_calibration()

    conn = connect(args.db_local)
    try:
        rows = query(conn, """SELECT id, subject_id, game, variant, status, started_at, duration_s, sheep_delivered,
                                     updated_at, data
                              FROM game_runs WHERE run_id = %s""", (doc["run_id"],))
        if step(len(rows) == 1, f"database has {len(rows)} row(s) for the run"):
            row = rows[0]
            step(json.loads(row["data"]) == doc, "stored document is the complete run, identical to the one sent")
            step(row["status"] == "complete" and row["updated_at"] is not None and float(row["duration_s"]) == args.seconds,
                 f"status/duration/updated_at = {row['status']}/{row['duration_s']}/{row['updated_at']}")
            expected = datetime.fromisoformat(doc["time"]["started_at"].replace("Z", "+00:00")).replace(tzinfo=None)
            step(row["started_at"] == expected, f"started_at column {row['started_at']} = sent time (UTC)")
            step((row["subject_id"], row["game"], row["variant"], row["sheep_delivered"])
                 == (doc["subject_id"], doc["game"], doc["variant"], 1),
                 f"columns subject_id/game/variant/sheep_delivered = "
                 f"{row['subject_id']}/{row['game']}/{row['variant']}/{row['sheep_delivered']}")

        status, text = http(args.url, part)
        step(status == 200 and '"duplicate"' in text, f"POST the old checkpoint again (late) -> {status} {text[:80]}")
        status, text = http(args.url, doc)
        step(status == 200 and '"duplicate"' in text, f"POST complete run again -> {status} {text[:80]}")
        [row] = query(conn, "SELECT COUNT(*) AS n, MAX(status) AS status, MAX(duration_s) AS d FROM game_runs WHERE run_id = %s",
                      (doc["run_id"],))
        step(row["n"] == 1 and row["status"] == "complete" and float(row["d"]) == args.seconds,
             f"still {row['n']} row, {row['status']}, {row['d']} s after the late checkpoint and the retry")

        status, text = http(args.url, cal)
        step(status == 201 and '"stored"' in text, f"POST calibration record -> {status} {text[:80]}")
        rows = query(conn, "SELECT game, variant, status, data FROM game_runs WHERE run_id = %s", (cal["run_id"],))
        step(len(rows) == 1 and json.loads(rows[0]["data"]) == cal and rows[0]["game"] == "micCalibration",
             "calibration record stored identically")
    finally:
        if args.keep:
            log.info("Kept the test rows (run_id %s, %s). Delete later in phpMyAdmin or with --keep left out.",
                     doc["run_id"], cal["run_id"])
        else:
            with conn.cursor() as cur:
                deleted = cur.execute("DELETE FROM game_runs WHERE run_id IN (%s, %s) "
                                      "AND JSON_VALUE(data, '$.device.user_agent') = %s",
                                      (doc["run_id"], cal["run_id"], TEST_AGENT))
            log.info("Deleted %d test row(s).", deleted)
        conn.close()

    log.info("%s", "All steps passed." if not failures else f"{len(failures)} step(s) failed.")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
