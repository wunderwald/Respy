# bioGame — Biofeedback Breath Game

A breath-controlled underwater game. The participant guides a puffer fish up and down by breathing, collecting starfish that drift across the screen along a target breath curve. Each starfish marks one moment on that curve: it sits at the curve's height for that moment and reaches the fish exactly then. When the scroll speed changes (after a collect or miss), the starfish already on screen shift sideways a little, never up or down, so the target rhythm is unchanged.

---

## Run

```bash
cd app && npm run bioGame
```

Two windows open:
- **Scene window** — shown on the participant's screen (fullscreen underwater world)
- **Experimenter window** — your control panel, can stay on the operator screen

---

## Experimenter controls

| Control | What it does |
|---|---|
| **Subject** | Type the subject code before pressing Start. Locked once calibration begins. Only letters, digits, `-` and `_` (empty = `TEST`); anything else shows a red hint under the field and disables Start. Use the same code for all of a participant's tasks, the code of their baseline recordings. Earlier sessions of this code show as a hint under the field: amber if the selected group was already run for it (usually a rerun or a mistyped code), muted otherwise. Start stays enabled — every session gets a folder of its own (see [Data output](#data-output)), so nothing is overwritten and a code can be reused. Re-checked when the group changes. |
| **Group** | *Target (slow)* and *Regulation (slow)* — identical logic, only the name differs (recorded as `slow` / `regulation` in `session_start`): fish follows a slow breath curve at the **Age** profile's slow rate (child 10 BPM, adult 6 BPM; the list shows it), starfish appear on that curve. *Control (natural)* — curve uses the participant's natural BPM (set the BPM field). |
| **Age** | **Child** (default) or **Adult** (`AGE_PROFILES` / `AGE_PROFILE` in `bioGame_config.js`). Sets the slow rate — **child 10 BPM, adult 6 BPM** — and the natural-BPM range and default: **child 12–16 BPM, default 14**; **adult 10–20 BPM, default 14**. Locked once the session starts; recorded (`bpm_profile`, `slow_bpm`). |
| **Natural BPM** | On a line of its own below the other controls, shown **only in the Control group**, where it sets the target curve's frequency and the depth factor (see [Breath depth](#breath-depth)). In Target / Regulation the game doesn't use it: the field is hidden and doesn't hold up Start, but the lookup below still runs and the value is recorded (`natural_bpm`, `natural_bpm_source`, `baseline_bpm`) for analysis — a lookup still running at Start, or an unusable value, is recorded as the profile's default (`natural_bpm_source` = `default`). The rest of this row describes the Control group. Filled in automatically from the subject's **latest Resting** baseline that has estimates (the average of the methods in `output_data/baseline/<subject>/<start time>/resting/estimates.csv` within 4–25 BPM; the message next to the field names the recording's date and time. Without one, the older flat files: `<subject>_baseline_resting_estimates.csv`, or `<subject>_baseline_estimates.csv` from before baselines had names), re-checked whenever the subject code changes. Other baselines (Post slow, …) are never used. The valid range and the default depend on the **Age** switch. If the average is outside the selected range, it is not used: the field is set to that profile's default and an amber ⚠ warning next to it shows the rejected average. Flipping the switch re-checks the subject's estimates against the new range (and switches to the new default if needed); a typed value is kept if it lies in the new range, otherwise replaced by the default. A typed value outside the range is allowed but flagged (amber). The field itself accepts **6–22 BPM** (`NATURAL_BPM_INPUT_RANGE`): outside that, or empty, Start stays disabled (red ⚠). **Start waits for the lookup:** after the subject code is typed, Start stays disabled (status: "looking up Resting baseline…") until that subject's baseline has been read, so a quick Start can't send the previous value; once the session has started, the field no longer changes. Without a Resting baseline, the field also starts at the profile's default; enter the value manually if needed (a typed value is kept when the subject code changes and no baseline is found). |
| **Show target curve** | Overlays the sinusoidal target curve on screen (for debugging / operator monitoring). |
| **Cal secs** | How many seconds to calibrate the breath signal (default 30 s, `CALIBRATION_SECS`). Calibration captures the participant's breathing range. |
| **Post-calibration** | Off by default. On: after the last game, a second calibration-like phase of the same length (**Cal secs**) — see [Post-calibration](#post-calibration-optional). Locked once the session starts; recorded (`post_calibration` setting). |
| **Retry calibration** | Appears only if calibration fails (no signal received, or the signal was flat). Restarts the calibration recording. |
| **Use default calibration** | Appears only if calibration fails. Skips to the ready state using `CONFIG.DEFAULT_CAL_RANGE` instead of a measured range. |
| **Data dir** | Folder where CSV files are saved. Click **…** to pick a different folder. Default: `bioGameData/` inside the app folder. |
| **Score** | Live count of starfish collected in the current game. |
| **Time left** | Countdown of the running game (m:ss), from the game's own clock; `—` between games. |
| **Start** | Begins calibration. Requires a connected resp stream. |
| **Start game 1** | Appears on the explanation screen after calibration. Starts the game (also triggered by Space). |
| **Abort game** | Shown throughout the game (both groups). Ends the game and saves its data (`block_abort` event / marker); with one game that ends the task (`task_end_biogame`). Also triggered by Escape. |

There is only one scene, the ocean: it's always used (`bioGame_scene.js`, shared with beltTrainingGame).

**On screen during a game:** the star counter (top left), in both groups. The time-left bar (top right) is hidden (`SHOW_TIMER: false` in `bioGame_config.js`); set it to `true` to show it again, in both groups.

**Keyboard shortcuts** (experimenter window focused):
- `Space` — advance (explanation screens → calibration / game)
- `Escape` — abort current game

**Ending a session early:** close the window. Buffered frame rows and a `session_closed` event are written synchronously before it goes away (see [Data output](#data-output)).

**Frame-drop warning:** if the display renders fewer than `FRAME_DROP_WARN_RATIO` (90%) of `SIM_FPS` frames for `FRAME_DROP_WARN_SECS` (3) seconds in a row, a warning appears next to the controls and `frame_drop_warning` is logged; it stays until the next game starts.

---

## Timing

Gameplay runs on a **fixed-step simulation** at `SIM_FPS` (60) steps per second: game time is `frame / SIM_FPS`, and item movement, the target curve, `trial_<N>` markers, curve cues and the block end all use that clock. Steps are caught up to the wall clock from both the render loop and a 100 ms timer, so the game stays in real time even if rendering stalls or drops frames, and a game is always exactly `BLOCK_DURATION_SECS × SIM_FPS` steps.

**Render interpolation:** each drawn frame shows the game blended between the last two steps, by how far that frame falls between them. Motion is smooth on any refresh rate (60, 120, 144 Hz …), and the data rate stays `SIM_FPS` on every machine. The picture runs at most one step (~17 ms) behind the newest state.

**If the display can't keep up**, only the picture suffers: the game, markers and data stay in real time, but fewer steps are shown. The frame CSV's `drawn` column records which steps were on screen, and the frame-drop warning (above) flags sustained drops.

---

## Breath depth

The Control task asks for the participant's natural breath depth; the slow tasks leave the depth to the participant: they may breathe as deep as they like, and aren't asked to breathe deeper than they choose.

- **Depth factor** = natural BPM ÷ the age profile's slow BPM, kept within 1 … `MAX_DEPTH_FACTOR` (2.5). Recorded as `depth_factor` (and `depth_factor_capped`).
- **Target / Regulation:** the curve has its full height (0.05–0.95 of the play area).
- **Control:** the curve has **1 / depth factor** of that height (`curve_height`), so at their steepest both curves are equally steep on screen.

| Profile | Slow / natural BPM | Depth factor | Control curve height |
|---|---|---|---|
| Child | 10 / 14 | 1.4 | 71 % |
| Adult | 6 / 12 | 2.0 | 50 % |
| Adult | 6 / 15 and faster | 2.5 (cap) | 40 % |

**Signal range.** The breath range mapped onto the play area differs between the tasks:

- **Target / Regulation — follows the participant.** It starts at the calibrated range and then follows the 5th / 95th percentiles of the last 60 s, eased with 10 s, never narrower than 0.3 × the calibrated span ([AdaptiveRange](calibration.md#adaptiverange); `RANGE_ADAPT`, `RANGE_WINDOW_SECS`, `RANGE_TIME_CONSTANT_SECS`, `RANGE_MIN_SPAN_FRACTION`). Whatever depth the participant breathes at fills the curve, so deeper breathing is never held back, and none is asked for.
- **Control — about the natural depth.** The span **starts at calibrated span × depth factor**, so the Control curve (1 / depth factor tall, 90 % of the play area at full height) asks for 0.9 × the calibrated span — the resting depth. The span then follows the participant's own depth slowly (same 60 s window and 10 s easing as the slow tasks), but **only within 0.5–1.3× that starting span** (`RANGE_CONTROL_SPAN_ADAPT`, `RANGE_CONTROL_SPAN_MIN`, `RANGE_CONTROL_SPAN_MAX`; [AdaptiveRange](calibration.md#adaptiverange) with `maxSpanFraction`). That corrects a calibration that came out too wide or too narrow (one person's 30 s calibrations varied 0.3–1.9× in the pilot), while breathing more than 1.3× the calibrated depth still overshoots the curve. Fully following the depth would bring back the ratchet: a curve that grows with deeper breaths asks for still deeper ones. The limits are tight upward and generous downward, because Control should keep the depth near resting. After a "use default" fallback, the limits are taken relative to the first depth measured from the participant's breathing. The range's **centre** follows slow drift (belt slip, posture): the midpoint of the 5th / 95th percentiles over the last 1.5 curve periods, eased with a quarter period ([CentreTracker](calibration.md#centretracker); `RANGE_FOLLOW_CENTRE`, `RANGE_CENTRE_WINDOW_PERIODS`, `RANGE_CENTRE_TIME_CONSTANT_PERIODS`).

The range the game starts from is recorded as `game_range` (next to `calibration_complete`); `normMin` / `normMax` in the frame data show it frame by frame.

**Collecting stars.** A star is collected when, as it reaches the fish, the fish is within **±0.7 × the curve's swing** of the star's height (`HIT_TOLERANCE`; the swing is 0.45 of the play area × `curve_height`). This is generous on purpose: following the curve roughly collects nearly every star. Because it is a fraction of the curve, it asks for the same accuracy in both tasks, though the Control curve is smaller. The tolerance is fixed for the session and recorded as `hit_tolerance` (play-area units). Collects still grow the fish and speed up the scroll, and misses shrink and slow them, but only as visual feedback: the tolerance used to grow with the fish, which let a fish that stayed mid-screen collect nearly every star. In a replay of the pilot sessions, a participant following the curve collected a median of about 95 % of stars in both tasks (weakest about 65–70 %, in sessions with a poor belt signal); a fish that doesn't move collects about half.

The curve formula is shared by the stars, the logged `targetY` and the dashed overlay ([targetCurve.js](../modules/bioGame/targetCurve.js)).

---

## Session flow

```
stream ready → [Start] → Explanation: "Let's get ready!"  → [Space / Next]
                              ↓
                         Calibration
                              ↓
                         Explanation: "Catch the stars!"  → [Space / Next]
                              ↓
                         Countdown (3-2-1-GO)
                              ↓
                         Game  (5 min)
                              ↓
               [Explanation: "Let's get ready!"  → [Space / Next]]   (post-calibration on)
                              ↓
               [Post-calibration (cal secs)]                        (post-calibration on)
                              ↓
                          Done screen
```

### Post-calibration (optional)

With **Post-calibration** ticked, the task doesn't end with the last game (finished or aborted): the calibration explanation is shown again (waits for **Space** / **Next** — button "Start post-calibration"), then a phase that looks like the calibration and lasts as long (**Cal secs**). Nothing is calibrated — the game is over — it only **records**: every breath sample goes to `postCalibration.csv` (see [Data output](#data-output)), the measured range (5th–95th percentile, like the calibration) is logged as `post_calibration_complete` for comparison with `calibration_complete`, and markers frame the phase. The experimenter's **time left** counts it down. The task ends (`task_end_biogame`, done screen) when it's over; closing the window during it saves the rows recorded so far.

The task is **one game** (`NUM_BLOCKS: 1` in `bioGame_config.js`). The code still supports more: with `NUM_BLOCKS` > 1, an intermission screen (score of the finished game, Space / Next to continue) comes between the games, and the end screen adds a per-game breakdown.

Explanation screens for the child (large text, simple words) come before the calibration and before the task. They always wait for the experimenter (**Space** / **Next**), so the text can be read aloud. All wording is German, in [instructionTexts.js](../modules/instructions/instructionTexts.js); the game's other screen texts are in [bioGame_texts.js](../modules/bioGame/bioGame_texts.js).

---

## Sound

- **Ambience** loop plus a **noise** layer whose volume follows the avatar's height — both fade in/out per block.
- **Curve cue**: a one-shot sound every time the target curve reaches a **peak or minimum** as it passes the avatar (every half breath period; the minima coincide with the `trial_<N>` markers). For now it plays a random pick from the scene's former item-collect sounds (`sounds.collect` in [bioGame_scene.js](../modules/bioGame/bioGame_scene.js)); volume is `CURVE_CUE_VOLUME` in [bioGame_sound_config.js](../modules/bioGame/bioGame_sound_config.js).
- Collecting an item is **silent**.

---

## Signal input

Any LSL stream that pushes normalized `[0, 1]` floats is supported. The bridge auto-discovers streams — select one in the **resp stream** selector before pressing Start.

For testing without real hardware:

```bash
# Synthetic sine-wave breath
cd resp && python simulate_lsl.py --bpm 14

# or (better): mouse Y as breath
cd resp && python mouse_y_to_lsl.py
```

---

## Data output

Saved to `output_data/bio_game/<SUBJECT_CODE>/<start time>/<group>/` — one folder per session, named after the time Start was pressed (local time, `YYYY-MM-DD_HH-MM-SS`), with the group (`slow`, `natural` or `regulation`, as recorded in `session_start`) as a sub-folder, e.g. `output_data/bio_game/a003/2026-12-18_14-30-05/slow/`. Nothing is ever overwritten, so use the **same subject code for every task** of a participant (and for their baselines, which the natural-BPM lookup reads), and reuse it freely. The layout is shared by all tasks ([sessionPaths.js](../modules/sessionPaths.js)). Sessions recorded before this layout are directly in `output_data/bio_game/<SUBJECT_CODE>/` (or `…/<SUBJECT_CODE>/<group>/`).

### Frame data — `frameData_block<N>.csv` (N = 1, 2, …)

One row per simulation frame (`SIM_FPS`, 60 per second) during game N.

| Column | Description |
|---|---|
| `timestamp` | ISO-8601 wall-clock time the frame was simulated (frames caught up after a stall share a timestamp) |
| `blockIndex` | Game number, 1-based — always `1` with one game |
| `frame` | Simulation frame number within the game (1, 2, …) |
| `blockTime` | Game time in seconds, `frame / SIM_FPS` |
| `drawn` | `1` if a rendered frame showed this step as its newest state, `0` if the display skipped it (slow rendering, a stall, or the game's last step). At display rate ≈ `SIM_FPS`, an occasional `0` from timing jitter is normal. |
| `breathRaw` | Raw LSL sample |
| `breathSmoothed` | Sample after the [breath filter](signal.md#breath-filter) (low-latency low-pass) |
| `breathNorm` | Normalized to the current signal range, `[0, 1]` |
| `normMin`, `normMax` | Signal range (native units) used for `breathNorm` at this frame — Target / Regulation: follows the participant's breathing; Control: starts at calibrated span × depth factor, span follows the participant within 0.5–1.3× of that, centre drift-tracked (see [Breath depth](#breath-depth)) |
| `avatarY` | Avatar vertical position `[0 = bottom, 1 = top]` |
| `targetY` | Target curve value at this frame (includes the curve height — see [Breath depth](#breath-depth)) |
| `itemCount` | Items currently on screen (not yet passed the avatar) |
| `breathFilter` | Breath filter used in this session, e.g. `butterworth2_1.5Hz_fs100` (type, cut-off, stream sample rate) — see [breath filter](signal.md#breath-filter) |

### Post-calibration — `postCalibration.csv`

Only with **Post-calibration** on. One row per breath sample (stream rate) during the post-calibration: `timestamp` (ISO wall-clock), `t` (seconds since the phase started), `breathRaw`, `breathSmoothed` (after the [breath filter](signal.md#breath-filter)).

### Events — `eventData.csv`

Session settings rows: `post_calibration` (`true` / `false` — the **Post-calibration** switch), `target_bpm` (the age profile's slow rate in the slow group, else the entered natural BPM), `slow_bpm` (the age profile's slow rate — child 10, adult 6 — recorded in every group), `natural_bpm_source` (where the natural-BPM field's value came from: `baseline` = Resting average, `fallback` = average outside the profile's range, so its default was used, `manual` = typed by the experimenter, `default` = no usable baseline found, so the profile's default was used), `natural_bpm` (the natural-BPM field's value, recorded in every group), `depth_factor` / `depth_factor_capped` / `curve_height` / `control_span_limits` (Control's span limits × the starting span, e.g. `0.5-1.3`; `fixed` = no adaptation) / `hit_tolerance` (see [Breath depth](#breath-depth)), `baseline_bpm` (the Resting average, empty if none was found; recorded even when out of range or overridden), `bpm_profile` (`child` / `adult` — the **Age** switch), `bpm_profile_range` (e.g. `12-16`), `show_curve`, `calibration_secs`, `breath_filter` (as the `breathFilter` column), `sample_rate_source` (where the filter's sample rate came from: `nominal` = the LSL stream's declared rate, `measured` = counted from incoming samples, `default` = neither known, 100 Hz assumed), `num_blocks`, `block_duration_secs`, `sim_fps`.

| Column | Description |
|---|---|
| `timestamp` | ISO-8601 wall-clock time |
| `blockIndex` | 1 / 2 / … (1-based); empty for session-level rows (`session_start`, `setting`, calibration) |
| `event` | `session_start`, `setting` (session settings, written right after `session_start`: value1 = name, value2 = value; a later `setting` row with the same name = changed mid-session), `calibration_complete` / `calibration_default_used` (value1 = range min, value2 = max), `game_range` (right after it: the range the game starts from — Target / Regulation: the calibrated range; Control: calibrated span × depth factor around the calibrated centre; value1 = min, value2 = max), `calibration_failed`, `post_calibration_complete` (post-calibration's range: value1 = min, value2 = max) / `post_calibration_no_range` (no samples or a flat signal), `item_collect`, `item_miss`, `block_end`, `block_abort`, `frame_drop_warning`, `frame_drop_recovered`, `session_closed` |
| `value1` | Score at collect / block end — group for `session_start` — render ratio (0–1) for `frame_drop_*` — state the window was closed in for `session_closed` |
| `value2` | Block time in seconds at the event — scene for `session_start` |

---

## LSL markers

Sent to the WebSocket marker bridge (`ws://localhost:8765` by default). Enable/disable in `bioGame_config.js`:

```js
SEND_MARKERS:      true,
MARKER_STREAM_URL: 'ws://localhost:8765',
```

| Marker | Event |
|---|---|
| `instructions_cal_start` / `instructions_task_start` | explanation screen before calibration / before game 1 shown |
| `calibration_start` / `calibration_end` | calibration phase (re-sent for each retry attempt) |
| `calibration_failed` | calibration recorded no samples — experimenter is prompted to retry or use defaults |
| `calibration_default_used` | experimenter chose to skip to `CONFIG.DEFAULT_CAL_RANGE` after a failed calibration |
| `countdown_start_block1` | countdown before the game (game numbers are 1-based) |
| `block_start_1` | game begins |
| `block_end_1` | game ends normally |
| `block_abort_1` | game aborted (ends the task) |
| `trial_<N>` | target curve minimum — inhale onset; N increments from 1 |
| `item_collect_b<N>_s<score>` | item collected |
| `item_miss_b<N>` | item missed |
| `task_start_biogame` | Start pressed — session begins (before the calibration explanation) |
| `instructions_postcal_start` | explanation before the post-calibration shown (post-calibration on) |
| `post_calibration_start` / `post_calibration_end` | post-calibration phase (post-calibration on) |
| `task_end_biogame` | session complete: last game finished (or aborted) — or, with post-calibration on, after it |
| `task_abort_biogame` | window closed before the session was done (best effort — the marker connection may already be gone) |
