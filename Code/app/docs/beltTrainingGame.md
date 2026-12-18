# Belt Training Game

Gets children used to controlling the on-screen fish avatar with a respiration belt, before they play the main [BioGame](bioGame.md). Reuses BioGame's "ocean" visuals and its calibration/range-adaptation pipeline (see [`sceneRenderer.js`](../modules/bioGame/sceneRenderer.js) and [`calibration.js`](../modules/calibration/calibration.js)) so improvements to either apply to both frontends.

---

## Run

```bash
cd app && npm run beltTrainingGame
```

Or select **Belt Training Game** from the start screen (`npm start`).

---

## Trial structure

The game runs `NUM_TRIALS` trials (default **9**). Each trial has three phases — **two training phases, then one test phase** (`TRAINING_PASSES`, default 2) — all using the **same randomly chosen target y-position**:

1. **Training phases** (`training1`, `training2`) — identical; the target zone (red/yellow/green/yellow/red bands, see screenshot concept) is visible, and so is the fish. The player's goal is to hold their breath level inside the **green** band for the duration of the target crossing.
2. **Test phase** — the target zone is covered by a drifting bubble overlay, and the fish **fades out** as it enters that zone and fades back in as it leaves (`FISH_FADE_WIDTH_RATIO`, a smooth opacity ramp rather than an instant toggle), reproducing the same breath level as in the training phases, blind.

**Practice and real trials:** the first `PRACTICE_TRIALS` (default **2**) of the `NUM_TRIALS` are practice trials, where the child learns the mechanics; the remaining trials are the "real" ones. Practice trials run exactly like the others. Two extra explanation screens frame them: **"Wir beginnen mit zwei Probedurchläufen."** before trial 1, and **"Jetzt geht es richtig los."** after the last practice trial (after its photo, or after its abort), before the first real trial's READY. With `PRACTICE_TRIALS: 0` neither appears; if all trials are practice, only the first one does. The experimenter's status line marks practice trials, e.g. `trial 1 / 9 (practice)`.

Explanation screens for the child (large text, simple words) come before the calibration and before trial 1 (plus the two practice screens above). They always wait for the experimenter (**Space** / **Next**), so the text can be read aloud. All wording is German, in [instructionTexts.js](../modules/instructions/instructionTexts.js); the game's other screen texts are in [beltTrainingGame_texts.js](../modules/beltTrainingGame/beltTrainingGame_texts.js). They wait even with auto-proceed on.

Before each trial there is a **READY** screen: the fish is driven live by the participant's own breath (exactly like gameplay — `AVATAR_SIZE_MIN/MAX`-sized, tilt and all), with the caption "See how your breath moves the fish!", so the child sees the connection before the trial starts. The experimenter must press **Space** (or click **Next trial**) to continue — once per trial, not once per phase — unless **auto-proceed** is on (see below), in which case this screen is skipped entirely. A **3-2-1-GO countdown** (`COUNTDOWN_SECS`, default 3.75s) automatically precedes *each* phase — right after READY and again before every following phase (so three per trial) — showing the same "three fish bopping" animation iBreath shows before its trials (see [`animationDisplay.js`](../modules/ibreath/animationDisplay.js)) with the countdown number overlaid on top. The transitions between the phases of a trial are otherwise automatic (no extra Space press).

During each phase, a caption reminds the participant what to do: **"Hold your breath in the green area!"** in both training phases, **"Hold your breath just like before!"** in the test phase (where the target is hidden).

In every phase the fish travels left → right through three timed segments:

| Segment | Duration constant | Behaviour |
|---|---|---|
| Approach | `APPROACH_DURATION_MS` (4000ms) | fish travels from off-screen left to the target zone |
| Target crossing | `TARGET_AREA_DURATION_MS` (3000ms) | fish crosses the (narrow) target zone slowly |
| Exit | `EXIT_DURATION_MS` (1500ms) | fish exits quickly, off-screen right |

The target zone spans `TARGET_X_START`–`TARGET_X_END` (default 0.55–0.82 of canvas width, a wide band). Given the durations above, the fish's exit speed is always clearly faster than its target-crossing speed (≈1.9x with the defaults) — matching the "fast on exit" requirement; its approach speed is comparable to its target speed.

In **practice trials**, a **polaroid photo review** appears after the test phase (see below) — the only feedback shown during the session. Real trials have no photo: after their test phase the session goes straight on to the next trial's READY screen (or ends). Full data is recorded to CSV (see below).

---

## Target geometry

The target centre y-position is randomized per trial (uniformly within `[TARGET_Y_MIN, TARGET_Y_MAX]`, default `[0.25, 0.75]` of the play area) and reused for all three phases of that trial. Three nested bands are drawn around that centre, by half-height:

- `TARGET_HEIGHT` (green, default 0.090) — the "hold" zone
- `TARGET_HEIGHT_YELLOW` (default 0.135)
- `TARGET_HEIGHT_RED` (default 0.195)

Whether the breath signal was inside the green band is tracked continuously during the target-crossing segment of each phase and logged as a fraction (see CSV below) — there's no hard pass/fail cutoff.

---

## Photo review

**Practice trials only.** Right after the test phase ends, a **polaroid** appears over the scene with the caption „Das hast du super gemacht!". It shows a zoomed-in crop of the fish inside the full red/yellow/green target band (plus a little surrounding background). The fish is drawn in the middle of the stripe, at its **cleaned-average height** during the test phase's target crossing:

1. Take the fish height of every drawn frame while it crossed the target zone (the frame CSV's rows with `phase = test`, `segment = target`).
2. Leave out the `PHOTO_TRIM_FRACTION` (default **20 %**, rounded down) of those frames that are furthest from the target centre.
3. Average the heights of the rest.

If no frame was drawn in the target zone at all (display stall), the fish's last height is used. The result is logged as a `photo` event (see [Data output](#data-output)), and can be rebuilt from the frame CSV with the steps above.

The photo starts blank and "develops" in over `PHOTO_DEVELOP_MS` (default 2000ms), with a fading sepia-ish wash for a photo-booth feel.

- **Auto-proceed on**: the review auto-advances to the next trial once developed, after an additional `PHOTO_HOLD_MS` (default 2000ms).
- **Auto-proceed off**: it waits for **Space** / **Next trial**, same as the READY screen.

`PHOTO_ZOOM_MARGIN_X`/`PHOTO_ZOOM_MARGIN_Y` control how much surrounding background is included around the target band in the crop. The snapshot is rendered once per trial into an offscreen canvas (reusing the same scene/avatar/target-band drawing calls as live gameplay) and cached — not re-rendered every frame.

---

## Experimenter controls

| Control | Description |
|---|---|
| Subject code | Text field, locked once calibration starts. Only letters, digits, `-` and `_` (empty = `TEST`); anything else shows a red hint under the field and disables Start. If this code already has a session, an amber hint under the field says so (usually a rerun or a mistyped code). Start stays enabled — every session gets a folder of its own (see [Data output](#data-output)), so nothing is overwritten and a code can be reused. |
| Auto-proceed | Checkbox, toggleable any time (never locked). When on, READY screens are skipped and trials chain automatically — no Space/Next trial needed between them |
| Cal secs | Calibration duration in seconds (settings bar) |
| Start | Begins calibration (enabled once the resp stream is connected) |
| Retry calibration / Use default calibration | Shown only if calibration fails (flat/no signal) |
| Next trial | Shown during the READY screen and, if auto-proceed is off, the photo review; same action as pressing **Space** |
| Abort trial | Ends only the running trial (available during either countdown and either phase) — also bound to **Escape**. The aborted trial gets no photo; the session moves on to the next trial's READY screen (or the „Jetzt geht es richtig los." screen after the last practice trial) (always waits there, even with auto-proceed on), or ends if it was the last trial |
| **Press SPACE to continue** badge | Mirrors the **Next trial** button's visibility |

**Ending a session early:** close the window. Buffered frame rows and a `session_closed` event are written synchronously before it goes away.

The resp stream selector is never locked, even once other controls lock, so the experimenter can recover from a dropped stream mid-session (see [stream.md](stream.md)).

There is no scene or group selector — the scene is fixed to "ocean."

---

## Markers

Sent to `MARKER_STREAM_URL` (default `ws://localhost:9001`), one per trial number `N` (1-based):

- `instructions_cal_start` / `instructions_task_start` (explanation screens before calibration / before trial 1)
- `instructions_practice_start` ("we start with practice trials" screen, before trial 1) / `instructions_main_start` ("now for real" screen, after the last practice trial)
- `calibration_start` / `calibration_end` / `calibration_failed` / `calibration_default_used`
- `trial_start_tN` / `trial_end_tN`
- `training1_start_tN` / `training1_end_tN`, `training2_start_tN` / `training2_end_tN` (one pair per training pass)
- `test_start_tN` / `test_end_tN`
- `target_enter_tN` / `target_leave_tN` — fired once per phase (so three times per trial); which phase it belongs to is inferred from its position relative to the `training1_*`/`training2_*`/`test_*` markers around it
- `trial_abort_tN` (on Abort trial — the session continues with trial N+1)
- `task_start_belttraining` (Start pressed — session begins, before the calibration explanation)
- `task_end_belttraining` (last trial done — session complete)
- `task_abort_belttraining` (window closed mid-session — best effort — the marker connection may already be gone)

---

## Data output

Written to `output_data/belt_training_game/<subjectCode>/<start time>/` — one folder per session, named after the time Start was pressed (local time, `YYYY-MM-DD_HH-MM-SS`), so nothing is ever overwritten (layout shared by all tasks: [sessionPaths.js](../modules/sessionPaths.js)). Sessions recorded before this layout are directly in `output_data/belt_training_game/<subjectCode>/`:

- **`eventData.csv`** — `timestamp,trialIndex,phase,event,value1,value2`
  - `session_start` (value1 = scene id)
  - `setting` (session settings, written right after `session_start`: value1 = name, value2 = value; a later `setting` row with the same name = changed mid-session), `calibration_complete` / `calibration_default_used` (value1 = range min, value2 = max), `calibration_failed`. Settings rows: `calibration_secs`, `breath_filter` (e.g. `butterworth2_1.5Hz_fs100`, see [breath filter](signal.md#breath-filter)), `sample_rate_source` (`nominal` / `measured` / `default` — as in [bioGame](bioGame.md#events--eventdatacsv)), `auto_proceed` (repeated whenever it's toggled during the session), `num_trials`, `practice_trials` (trials 1 … `practice_trials` are practice), `training_passes`
  - `trialIndex` is 1-based; empty for session-level rows
  - `target_leave` (value1 = fraction of the target-crossing segment spent inside the green band, `0`–`1`; empty if no frame was drawn inside the target zone, e.g. after a display stall — the event and the `target_enter/leave` markers are still written)
  - `photo` (practice trials only; phase `test`): value1 = cleaned-average fish height shown in the photo (normalized, 4 decimals), value2 = number of target-crossing frames it was computed from (before leaving out the furthest `PHOTO_TRIM_FRACTION`)
  - `trial_end`; `trial_abort` (value1 = state it was aborted in: `countdown`, `training` or `test` — during the countdown before training 2 the `phase` column still says `training1`)
  - `session_closed` (value1 = state the window was closed in, e.g. `training`; the `phase` column says which pass)
- **`frameData_trial<N>.csv`** (N = 1, 2, …) — one file per trial, one row per drawn animation frame, `timestamp,trialIndex,phase,segment,breathRaw,breathSmoothed,breathNorm,normMin,normMax,fishX,fishY,targetY,breathFilter`
  - `breathFilter` is the breath filter used in this session, e.g. `butterworth2_1.5Hz_fs100` — see [breath filter](signal.md#breath-filter)
  - `phase` is `training1`, `training2` or `test` (also in `eventData.csv`'s `phase` column); `segment` is `approach`, `target`, or `exit`
  - `fishX`/`fishY` and `targetY` are normalized canvas fractions (`targetY` is the trial's fixed target centre, repeated on every row for convenience)

---

## Implementation notes

- Calibration (`RespCalibration`) is the same class BioGame uses; range adaptation uses `AdaptiveRange` (config fields `RANGE_ADAPT`, `RANGE_WINDOW_SECS`, etc.), as iBreath and BioGame's slow tasks do — BioGame's Control task instead uses `CentreTracker` (fixed span). See [calibration.md](calibration.md).
- Visuals (background texture, fish sprite) are drawn via the shared [`SceneRenderer`](../modules/bioGame/sceneRenderer.js), also used by BioGame's renderer — changes to the ocean scenery or fish sprite apply to both frontends automatically.
- Sound reuses BioGame's ocean soundscape as-is via [`BioGameSound`](../modules/bioGame/bioGame_sound.js): a steady ambience loop plus a noise layer whose volume tracks the live breath signal in real time (`setNoiseLevel`). It spans the whole trial — starting when the first training phase begins, fading out when the test phase ends (or on Abort) — so it keeps playing through the brief countdowns between the phases. Volumes/fades are in [`bioGame_sound_config.js`](../modules/bioGame/bioGame_sound_config.js); the curve-cue/collect sounds from BioGame aren't used here, since there are no items or a target curve.
- All config is in [`beltTrainingGame_config.js`](../modules/beltTrainingGame/beltTrainingGame_config.js).
