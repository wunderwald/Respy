# calibration — Respiration Signal Calibration

One module:

| Module | Purpose |
|---|---|
| [calibration.js](../modules/calibration/calibration.js) | Records the breath signal for a fixed duration, returns the scaling range |

---

## calibration.js

### RespCalibration

Records samples for a fixed duration, then derives a `[min, max]` range used to
normalize live incoming signal values. The range comes from **percentiles** of
the recording (5th / 95th by default), not its absolute min/max, so a single
artefact (cough, swallow, movement) doesn't stretch it. It works on the
signal's native scale — the input does **not** need to be in `[0, 1]`. Used by
[bioGame](bioGame.md) and [iBreath](ibreath.md) to turn a raw calibration
recording into a scaling range for the rest of the session.

```js
import { RespCalibration } from './modules/calibration/calibration.js';

const cal = new RespCalibration({
  durationSecs: 10,
  lowerPercentile: 5,    // default 5
  upperPercentile: 95,   // default 95
  gain: 1,               // default 1 (range width unchanged)
});
cal.start();

// push a sample each time one arrives during the calibration phase
cal.push(sample);

// each tick / frame:
if (cal.isDone) {
  const result = cal.finish();   // { min, max, sampleCount } | null
  if (!result) {
    // no samples recorded (e.g. stream hiccup), or a flat signal with no usable
    // range — caller decides what to do next
  } else {
    const [min, max] = [result.min, result.max];
  }
}

cal.progress;       // 0..1, elapsed fraction of durationSecs
cal.remainingSecs;   // seconds left
```

"Flat" includes a range of a millionth of the values' size or less — e.g. a
disconnected belt streaming a constant, whose smoothed values differ only by
floating-point rounding. Such a range would blow rounding noise up to the full
0–1 scale, so it's rejected (`AdaptiveRange` ignores such windows the same way).

`RespCalibration` itself has no opinion on what to do when `finish()` returns
`null` — that choice (retry vs. fall back to a default range) is up to the
caller. [bioGame](bioGame.md) and [iBreath](ibreath.md) both surface it to the
experimenter as a **Retry calibration** / **Use default calibration** choice
in the HUD, falling back to each frontend's `CONFIG.DEFAULT_CAL_RANGE` when
"use default" is chosen.

`gain` scales the width of the percentile range **around its centre**: `< 1`
narrows it (more sensitive, saturates sooner), `> 1` widens it (headroom for
deeper breaths than during calibration). The default `1` leaves it unchanged.

`RespCalibration` only records samples and computes the range — it does not
smooth the signal (use the [breath filter](signal.md#breath-filter) beforehand if needed)
or apply the scaling itself (use [`mapRange`](signal.md) with the returned
`[min, max]`).

---

### AdaptiveRange

Follows **drift** in the signal's range after calibration — baseline wander,
belt slipping, breath depth changing over a long session. Keeps a rolling
window of recent samples (default 60 s, decimated to one sample every 20 ms
so cost is independent of the stream's sample rate), recomputes the same
5th / 95th percentile range over it once per second, and moves the current
range toward that target exponentially (default time constant 10 s) — so the
mapping follows slow changes without jumping.

```js
import { AdaptiveRange } from './modules/calibration/calibration.js';

const tracker = new AdaptiveRange({
  windowSecs: 60,          // rolling window (default 60)
  timeConstantSecs: 10,    // how fast the range follows the window (default 10)
  minSpanFraction: 0.3,    // floor on range width, relative to the calibrated span (default 0.3)
  maxSpanFraction: 1.3,    // optional cap, likewise (default Infinity = none)
});

tracker.push(performance.now(), value);    // every sample, from calibration start on
tracker.seed([cal.min, cal.max]);          // once calibration is done
tracker.seed(DEFAULT_RANGE, { fromData: false });  // …or after a "use default" fallback
tracker.range;                             // current [min, max] (a copy), or null before seed()
```

- **Min-span floor**: the range never narrows below `minSpanFraction` × the
  calibrated span, so a breath hold or a stretch of very shallow breathing
  doesn't blow noise up to full scale. After a `fromData: false` seed, the
  reference span is taken from the first span measured from data instead.
- **Max-span cap** (optional, `maxSpanFraction`): the same, upward — for tasks
  that let the depth adapt only within limits.
- **Default-range fallback**: since the tracker adapts from real data, a
  placeholder `DEFAULT_CAL_RANGE` on the wrong scale converges to the real
  signal range within about a minute.
- Pushing from calibration start on means the window is already full when
  `seed()` is called.

Used by [iBreath](ibreath.md) (range snapshotted at each trial start, fixed
for the trial) and the [belt-training game](beltTrainingGame.md). Both expose
`RANGE_ADAPT` / `RANGE_WINDOW_SECS` / `RANGE_TIME_CONSTANT_SECS` /
`RANGE_MIN_SPAN_FRACTION` in their config; `RANGE_ADAPT: false` keeps the
calibrated range for the whole session.

Because it follows the span too, the breath depth that fills the range
follows the participant: breathing deeper widens the range, which then asks
for deeper breaths. That suits tasks that leave the depth to the participant
(bioGame's slow tasks); tasks that ask for a set breath depth use
[CentreTracker](#centretracker) instead. bioGame's Control task combines both:
a CentreTracker for the centre, and an AdaptiveRange with `gain` = depth
factor and limits 0.5–1.3× (`minSpanFraction` / `maxSpanFraction`) for the
span, so the asked depth adapts only a little.

---

### CentreTracker

A range of **fixed span** whose **centre** follows slow drift (baseline
wander, belt slipping). Keeps a short rolling window (decimated to one sample
every 20 ms), takes the midpoint of its 5th / 95th percentiles every 0.1 s,
and eases the centre toward it. The span never changes.

```js
import { CentreTracker } from './modules/calibration/calibration.js';

const tracker = new CentreTracker({
  windowSecs: 9,           // rolling window — at least one breath
  timeConstantSecs: 1.5,   // easing (default 0 = follow at once)
});

tracker.push(performance.now(), value);    // every sample, from calibration start on
tracker.seed(centre, span);                // once calibration is done
tracker.range;                             // [centre − span/2, centre + span/2] (a copy), or null before seed()
```

- With a window of at least one breath, the midpoint doesn't depend on where
  in the breath the window starts, and an asymmetric breath (a long pause at
  the bottom) doesn't pull it the way a plain average would.
- Only a full window moves the centre; pushing from calibration start on
  means it's full long before the game starts.

Used by [bioGame](bioGame.md#breath-depth)'s Control task, for the centre (its span
comes from a limited AdaptiveRange — see above; starting span = calibrated span × depth
factor), window 1.5 and easing 0.25 curve periods (`RANGE_FOLLOW_CENTRE`,
`RANGE_CENTRE_WINDOW_PERIODS`, `RANGE_CENTRE_TIME_CONSTANT_PERIODS`).
