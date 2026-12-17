# db_tools

Scripts to inspect and test the `game_runs` database. They log in with the
admin account from [`../db.local`](../db.local) (gitignored). The database is
only reachable from the university network or over the **VPN**.

```
pip install -r requirements.txt        # once: PyMySQL
python db_summary.py                   # what's in the database
python db_check.py                     # is every run complete and consistent?
python db_export.py                    # runs → CSV files
python db_roundtrip.py --url https://<site>/api/runs.php   # end-to-end test of the live endpoint
```

| Script | Writes to the database? | What it does |
|---|---|---|
| `db_summary.py` | no | Totals, runs per game and per day, and a table of the most recent runs (status, time, sheep, number of events and samples, sampling rate, size, forced calibration, device). Counts calibration attempts and runs stopped early separately. |
| `db_check.py` | no | Checks every run and prints OK / WARN / ERROR. Exit code 1 if any run has an ERROR. |
| `db_export.py` | no | Writes each run as CSV files into `game_runs_export/`, plus an index `runs.csv`. |
| `db_roundtrip.py` | adds one test row, then deletes it | Tests the whole path, tablet → endpoint → database. |

## Choosing runs

`db_summary.py`, `db_check.py` and `db_export.py` share these options:

| Option | |
|---|---|
| `--since 2026-12-17` | only runs started at or after this time (UTC; a date or `'2026-12-17 08:00'`) |
| `--game breath` | only one game: `breath`, `tap`, `trainingGame` or `trainingGameControl` |
| `--subject P01` | only runs of this subject ID |
| `--last 10` | only the 10 most recent runs |
| `--game micCalibration` | only calibration attempts (also: `trainingGame`, `trainingGameControl`, `breath`, `tap`, `sun`) |
| `--status partial` | only runs stopped early (`complete`: only finished ones) |
| `--run_id <id> [<id> …]` | only these runs |
| `-v` | more output |

## What db_check.py checks

**ERROR**: the stored data is inconsistent or incomplete:
- The columns (run_id, game, start/end time, sheep, …) differ from the stored document.
- Time-series columns have different lengths, time runs backwards, or samples fall outside the run.
- Values are out of range (`norm`, `smoothed`, `boat_pos` outside 0–1; `is_exhale`/`prompt_exhale`/`is_pushing` not 0/1).
- The events don't start with `run_start` or (for a complete run) don't end with `run_end`, are out of time order, or have unknown types.
- The `status` column differs from the document, or a calibration record's status doesn't fit its outcome.
- `exhale_start`/`exhale_end` (or `push_start`/`push_end`) don't alternate, nor do `sheep_picked_up`/`sheep_delivered`.
- The number of `sheep_delivered` events differs from the summary.
- A breath run has no calibration.

**WARN**: stored correctly, but worth a look:
- The run was stopped early (status `partial`: stored up to its last checkpoint).
- A calibration attempt was abandoned, or ended with a warning (and what the child chose then).
- The run length differs from the configured game duration.
- The sampling rate is unusual (breath outside 80–130 Hz, tap outside 45–125 Hz).
- There's a gap of more than 0.5 s in the time series (for example the tablet went to sleep, or the tab was hidden).
- No exhales or pushes at all, or no taps in a tap run.
- The calibration range is inverted, or the calibration was continued despite a warning ("Trotzdem weiter").
- There's no subject ID (the game was opened without `?subject=…`).
- It's a test run.

## Export layout

```
game_runs_export/
  runs.csv                                   one row per run: ids, game, start (Vienna time), summary values
  2026-12-16_17-07-38_breath_70d2f837/       <start, Vienna time>_<variant>_<first 8 chars of run_id>
    run.json                                 device, audio, calibration, config, detection, summary
    events.csv                               t_ms, type, + event details (duration_ms, sheep_delivered, …)
    timeseries.csv                           breath: t_ms, raw, norm, smoothed, is_exhale, prompt_exhale, boat_pos
                                             tap:    t_ms, taps_in_window, is_pushing, boat_pos
    calibration_samples.csv                  breath only: phase (inhale/exhale), index, raw
  2026-12-16_17-07-17_sun_5b5a5144/          a calibration attempt (game micCalibration)
    run.json                                 audio, config, summary (outcome, decision, range, …)
    events.csv                               calibration_start, phase_start (phase, cycle, n), calibration_end
    timeseries.csv                           t_ms, raw, phase (countdown/in/out), cycle, used
```

`runs.csv` has a `status` column: `partial` = stopped early. A run exported
while `partial` is exported again once it has grown (e.g. become complete).

`t_ms` is milliseconds since the run started, after the countdown. Runs that
already have a folder are skipped, so re-running exports only new runs. Use
`--overwrite` to redo them, and `--output DIR` for another folder.

## db_roundtrip.py

1. Checks that the endpoint answers a plain browser request with "POST only".
2. Checks that `api/config.php` doesn't reveal the password.
3. Uploads the first half of a test run as a checkpoint (`partial`), then the
   whole run (`complete`): by default a full-size 5-minute breath run (about
   1.3 MB), so upload size limits get tested too. Its subject ID is
   `DB-ROUNDTRIP-TEST`. The complete run must replace the checkpoint.
4. Reads the run back from the database and compares it with what was sent.
5. Uploads the old checkpoint again (as if it arrived late) and the complete
   run again (a retry): both must be recognised as duplicates, leaving one
   complete row.
6. Uploads a test calibration record and checks it's stored.
7. Deletes the test rows.

Use `--variant tap` for a tap run, `--seconds 10` for a small one, and
`--keep` to leave the row in place (for example to look at it in phpMyAdmin).
Kept test rows are marked `DB-ROUNDTRIP-TEST`, and `db_check.py` flags them.
