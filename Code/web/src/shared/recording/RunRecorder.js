// RunRecorder — collects one game run's events and time series, with all
// timestamps as ms since the run started (performance.now() based, so
// monotonic and sub-ms precise). Wall-clock start/end come from
// performance.timeOrigin, so both are on the same clock.
//
// Time series are stored column-wise ({t_ms: [...], colA: [...], ...}) —
// compact JSON and loads directly as a table (e.g. pandas.DataFrame(ts)).

export function round(x, decimals) {
  if (x == null || !Number.isFinite(x)) return null;
  const f = 10 ** decimals;
  return Math.round(x * f) / f;
}

/** Round to `digits` significant digits — for small raw signal values. */
export function sig(x, digits = 5) {
  if (x == null || !Number.isFinite(x)) return null;
  return x === 0 ? 0 : Number(x.toPrecision(digits));
}

export class RunRecorder {
  #columns;
  #t0 = null;
  #endedAt = null;
  #events = [];
  #series = null;

  /** @param {string[]} columns  time-series columns besides t_ms */
  constructor(columns) {
    this.#columns = columns;
  }

  start(now) {
    this.#t0 = now;
    this.#endedAt = null;
    this.#events = [];
    this.#series = { t_ms: [] };
    for (const c of this.#columns) this.#series[c] = [];
  }

  get running() { return this.#t0 != null && this.#endedAt == null; }

  /** ms since run start, 0.1 ms resolution */
  t(now) { return round(now - this.#t0, 1); }

  event(now, type, data = {}) {
    if (!this.running) return;
    this.#events.push({ t_ms: this.t(now), type, ...data });
  }

  sample(now, row) {
    if (!this.running) return;
    this.#series.t_ms.push(this.t(now));
    for (const c of this.#columns) this.#series[c].push(row[c] ?? null);
  }

  finish(now) {
    if (this.running) this.#endedAt = now;
  }

  get events() { return this.#events; }

  /** Durations (s) between each `startType` event and the next `endType` event. */
  intervals(startType, endType) {
    const out = [];
    let start = null;
    for (const e of this.#events) {
      if (e.type === startType) start = e.t_ms;
      else if (e.type === endType && start != null) {
        out.push((e.t_ms - start) / 1000);
        start = null;
      }
    }
    return out;
  }

  /**
   * The run's data: when it has finished, all of it. While it's still
   * running, pass `now` for a snapshot up to that moment (a checkpoint):
   * ended_at = now, and copies of the events and series, so later samples
   * can't change the snapshot. null if no run has started (or, without
   * `now`, none has finished).
   */
  data(now = null) {
    if (this.#t0 == null) return null;
    const snapshot = this.#endedAt == null;
    if (snapshot && now == null) return null;
    const end = snapshot ? now : this.#endedAt;
    const startEpoch = performance.timeOrigin + this.#t0;
    const endEpoch = performance.timeOrigin + end;
    const series = snapshot
      ? Object.fromEntries(Object.entries(this.#series).map(([k, v]) => [k, v.slice()]))
      : this.#series;
    const n = series.t_ms.length;
    const durationS = (end - this.#t0) / 1000;
    return {
      time: {
        started_at: new Date(startEpoch).toISOString(),
        ended_at: new Date(endEpoch).toISOString(),
        started_at_epoch_ms: round(startEpoch, 1),
        duration_s: round(durationS, 3),
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone ?? null,
        utc_offset_min: -new Date(startEpoch).getTimezoneOffset(),
      },
      events: snapshot ? this.#events.map((e) => ({ ...e })) : this.#events,
      timeseries: {
        n_samples: n,
        effective_rate_hz: durationS > 0 ? round(n / durationS, 2) : null,
        ...series,
      },
    };
  }
}

export function mean(arr) {
  return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null;
}

export function sum(arr) {
  return arr.reduce((a, b) => a + b, 0);
}
