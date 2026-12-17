// MicCalibration — a child-facing "breathe with the sun" calibration flow
// used by every mic game before play. The River Crossing sun grows while the
// child breathes in through the nose and shrinks while they breathe out
// through the mouth, a few cycles in a row with no holds in between.
//
// Binary calibration (not a continuous-depth recording like the lab's
// RespCalibration): the games only care about loud-while-blowing vs.
// quiet-while-not. Nasal inhales are near-silent at the mic, so the inhale
// phases give the quiet level and the mouth exhales the blow level — then we
// warn (in either direction) if there isn't a clear enough gap between them.
//
// Every attempt is also stored as its own record (game 'micCalibration'):
// the raw mic level of every animation frame with the phase shown, see
// attemptRunData(). Saved when the attempt ends (with the child's choice
// after a warning), and as 'partial' if it's abandoned or the page is hidden.
import { useEffect, useRef, useState, useCallback } from 'react';
import { CALIBRATION_CONFIG as C } from './calibrationConfig.js';
import { drawSun } from '../riverCrossing/sun.js';
import { RunRecorder } from '../recording/RunRecorder.js';
import { createRunExport } from '../recording/runExport.js';
import './calibration.css';

const SEGMENTS = [
  // 3-2-1 before the first breath in (starts right away), one segment per number
  ...Array.from({ length: C.COUNTDOWN_S }, (_, i) => ({ type: 'countdown', n: C.COUNTDOWN_S - i, dur: 1000 })),
  ...Array.from({ length: C.CYCLES }, (_, cycle) => [
    { type: 'in',  cycle, dur: C.INHALE_MS },
    { type: 'out', cycle, dur: C.EXHALE_MS },
  ]).flat(),
];

const TEXT = {
  // the instructions, up during the whole countdown
  countdown: { title: 'Lass uns mit der Sonne atmen!',
               sub: 'Atme durch die Nase ein und durch den Mund aus' },
  in:    { title: 'Atme ein…',
           sub: 'langsam durch die Nase' },
  out:   { title: '…und puste kräftig aus',
           sub: 'durch den Mund, in Richtung Mikrofon' },
};

// Raw envelope → rough 0..1 level for the sun's rays. Uncalibrated by
// definition (we're calibrating), so just a fixed visual scale.
const LEVEL_FULL_SCALE = 0.05;

function mean(arr) { return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0; }
function max(arr) { return arr.length ? Math.max(...arr) : 0; }
function stddev(arr) {
  if (arr.length < 2) return 0;
  const m = mean(arr);
  return Math.sqrt(mean(arr.map((v) => (v - m) ** 2)));
}
function lerp(a, b, t) { return a + (b - a) * t; }
function easeInOut(t) { return 0.5 - 0.5 * Math.cos(Math.PI * t); }

// Checks both calibration failure directions and returns the reasons that
// triggered (empty array = all good). Self-relative to this session's own
// measurements throughout — no fixed absolute levels — since mic
// gain/distance varies per device.
function checkSeparation(blowSamples, quietSamples) {
  const reasons = [];
  const blowMean = mean(blowSamples);
  const quietMean = mean(quietSamples);
  const quietCeiling = max(quietSamples);
  const quietSpread = stddev(quietSamples);

  if (quietCeiling >= blowMean * C.MAX_QUIET_RATIO) {
    reasons.push('quietTooLoud');
  }
  if (blowMean < quietMean + C.MIN_BLOW_ABOVE_QUIET_STD * quietSpread) {
    reasons.push('blowTooQuiet');
  }
  return reasons;
}

function rangeFrom({ blow, quiet }) {
  return { min: max(quiet), max: mean(blow) };
}

function sig(x) { return x === 0 ? 0 : Number(x.toPrecision(5)); }

function stats(arr) {
  return {
    n: arr.length,
    mean: sig(mean(arr)),
    std: sig(stddev(arr)),
    min: arr.length ? sig(Math.min(...arr)) : null,
    max: sig(max(arr)),
  };
}

// Everything about this calibration, for the run data export. Samples are
// the raw mic envelope, taken once per animation frame after SETTLE_MS of
// each phase. calibration_run_id: the full record of this attempt.
function calibrationDetails(samples, { attempts, warnings, continuedAnyway, calibrationRunId }) {
  const range = rangeFrom(samples);
  return {
    calibration_run_id: calibrationRunId ?? null,
    completed_at: new Date().toISOString(),
    attempts,
    warnings,
    continued_anyway: continuedAnyway,
    range: { min: sig(range.min), max: sig(range.max) },
    range_rule: 'min = max(inhale samples), max = mean(exhale samples)',
    inhale: stats(samples.quiet),
    exhale: stats(samples.blow),
    config: C,
    samples: { inhale: samples.quiet.map(sig), exhale: samples.blow.map(sig) },
  };
}

/** Sun radius as a fraction of the canvas side, for segment `seg` at progress p∈[0,1]. */
function sunRadiusFrac(seg, p, now) {
  if (seg.type === 'in')  return lerp(C.SUN_MIN_R, C.SUN_MAX_R, easeInOut(p));
  if (seg.type === 'out') return lerp(C.SUN_MAX_R, C.SUN_MIN_R, easeInOut(p));
  // countdown: resting small, with a gentle "alive" pulse
  return C.SUN_MIN_R * (1 + 0.04 * Math.sin(now / 400));
}

function drawFrame(canvas, seg, p, level, now) {
  const size = canvas.clientWidth;
  if (!size) return;
  const dpr = window.devicePixelRatio || 1;
  const px = Math.round(size * dpr);
  if (canvas.width !== px) { canvas.width = px; canvas.height = px; }

  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, size, size);

  // Same soft bobbing as the River Crossing sun.
  const t = now / 1000;
  const r = sunRadiusFrac(seg, p, now) * size;
  const cx = size / 2 + Math.sin(t * 0.35) * r * 0.06;
  const cy = size / 2 + Math.sin(t * 0.5 + 1.3) * r * 0.08;

  drawSun(ctx, cx, cy, r, {
    lineScale: Math.max(1, r / 40), // keep strokes proportional on the big sun
    mouth: seg.type === 'out' ? 'blow' : 'smile',
    rayBoost: level,
  });
}

/**
 * @param {object} props
 * @param {ReturnType<import('../mic/useMicBreathSignal.js').useMicBreathSignal>} props.mic
 * @param {(range: {min: number, max: number}, details: object) => void} props.onDone
 *   `details` — see calibrationDetails(), included in the run data export
 */
export function MicCalibration({ mic, onDone }) {
  const [attempt, setAttempt] = useState(0);
  const [micError, setMicError] = useState(null);
  const [warning, setWarning] = useState(null);
  const [segIndex, setSegIndex] = useState(null); // null until the mic is running

  const canvasRef = useRef(null);
  const startRef = useRef(null);
  const samplesRef = useRef({ blow: [], quiet: [] });
  const levelRef = useRef(0);
  const rafRef = useRef(null);
  const recRef = useRef(null);  // this attempt's recording (RunRecorder)
  const expRef = useRef(null);  // its upload (createRunExport)

  /**
   * This attempt as a record for the database: per frame t_ms, raw mic level,
   * phase shown (countdown / in / out), breath cycle, and used = 1 if the
   * frame counted towards the range (after SETTLE_MS of a breath phase).
   * `now`: a snapshot of an attempt still running. `result`: outcome etc.
   */
  const attemptRunData = useCallback((now, result) => {
    const base = recRef.current?.data(now);
    if (!base) return null;
    const range = rangeFrom(samplesRef.current);
    return {
      game: 'micCalibration',
      variant: 'sun',
      ...base,
      config: C,
      detection: {
        method: 'raw mic envelope sampled once per animation frame; frames after SETTLE_MS of each breath phase count (used = 1)',
        range_rule: 'min = max(inhale samples), max = mean(exhale samples)',
      },
      summary: {
        attempt: attempt + 1,
        range: { min: sig(range.min), max: sig(range.max) },
        inhale: stats(samplesRef.current.quiet),
        exhale: stats(samplesRef.current.blow),
        // outcome: passed | warning | aborted | in_progress;
        // decision (after a warning): retry | continued_anyway
        ...result,
      },
    };
  }, [attempt]);

  const finish = useCallback(() => {
    const { blow, quiet } = samplesRef.current;
    const reasons = checkSeparation(blow, quiet);
    if (reasons.length) {
      // stored now, completed once the child chooses (retry / continue anyway)
      expRef.current?.checkpoint(attemptRunData(null, { outcome: 'warning', warnings: reasons, decision: null }));
      setWarning(reasons);
      return;
    }
    expRef.current?.finish(attemptRunData(null, { outcome: 'passed', warnings: [], decision: null }));
    onDone(rangeFrom(samplesRef.current), calibrationDetails(samplesRef.current, {
      attempts: attempt + 1, warnings: [], continuedAnyway: false, calibrationRunId: expRef.current?.runId,
    }));
  }, [onDone, attempt, attemptRunData]);

  useEffect(() => {
    let cancelled = false;
    let lastIndex = -1;
    recRef.current = null;

    const tick = () => {
      const now = performance.now();
      const elapsed = now - startRef.current;

      let acc = 0, index = -1;
      for (let i = 0; i < SEGMENTS.length; i++) {
        if (elapsed < acc + SEGMENTS[i].dur) { index = i; break; }
        acc += SEGMENTS[i].dur;
      }
      if (index < 0) {
        recRef.current.event(now, 'calibration_end');
        recRef.current.finish(now);
        finish();
        return;
      }

      const seg = SEGMENTS[index];
      const segElapsed = elapsed - acc;
      const raw = mic.getRaw();

      const used = segElapsed >= C.SETTLE_MS && (seg.type === 'in' || seg.type === 'out');
      if (used) {
        if (seg.type === 'in')  samplesRef.current.quiet.push(raw);
        if (seg.type === 'out') samplesRef.current.blow.push(raw);
      }
      if (index !== lastIndex) {
        recRef.current.event(now, 'phase_start', { phase: seg.type, cycle: seg.cycle ?? null, n: seg.n ?? null });
      }
      recRef.current.sample(now, { raw: sig(raw), phase: seg.type, cycle: seg.cycle ?? null, used: used ? 1 : 0 });

      const target = Math.max(0, Math.min(1, raw / LEVEL_FULL_SCALE));
      levelRef.current += (target - levelRef.current) * 0.25;

      if (index !== lastIndex) { lastIndex = index; setSegIndex(index); }
      if (canvasRef.current) {
        drawFrame(canvasRef.current, seg, segElapsed / seg.dur, levelRef.current, now);
      }
      rafRef.current = requestAnimationFrame(tick);
    };

    (async () => {
      try {
        await mic.start();
        if (cancelled) return;
        samplesRef.current = { blow: [], quiet: [] };
        levelRef.current = 0;
        startRef.current = performance.now();
        recRef.current = new RunRecorder(['raw', 'phase', 'cycle', 'used']);
        recRef.current.start(startRef.current);
        recRef.current.event(startRef.current, 'calibration_start', { attempt: attempt + 1 });
        expRef.current = createRunExport({ audio: mic.getInfo() });
        rafRef.current = requestAnimationFrame(tick);
      } catch (e) {
        if (!cancelled) setMicError(e?.message ?? 'Mikrofonzugriff fehlgeschlagen');
      }
    })();

    // Page hidden or left mid-attempt: store what there is so far.
    const saveSoFar = () => {
      if (recRef.current?.running) {
        expRef.current?.checkpoint(attemptRunData(performance.now(), { outcome: 'in_progress' }));
      }
    };
    const onVisibility = () => { if (document.visibilityState === 'hidden') saveSoFar(); };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', saveSoFar);

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafRef.current);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', saveSoFar);
      // abandoned before the end: store it as such
      if (recRef.current?.running) {
        expRef.current?.checkpoint(attemptRunData(performance.now(), { outcome: 'aborted' }));
      }
    };
  }, [attempt, mic, finish, attemptRunData]);

  const retry = () => {
    expRef.current?.finish(attemptRunData(null, { outcome: 'warning', warnings: warning, decision: 'retry' }));
    setWarning(null); setSegIndex(null); setAttempt((a) => a + 1);
  };
  const continueAnyway = () => {
    expRef.current?.finish(attemptRunData(null, { outcome: 'warning', warnings: warning, decision: 'continued_anyway' }));
    onDone(rangeFrom(samplesRef.current), calibrationDetails(samplesRef.current, {
      attempts: attempt + 1, warnings: warning, continuedAnyway: true, calibrationRunId: expRef.current?.runId,
    }));
  };

  if (micError) {
    return (
      <div className="calibration-screen">
        <p className="calibration-title">Kein Zugriff auf das Mikrofon</p>
        <p className="calibration-sub">{micError}</p>
        <button className="calibration-btn" onClick={() => { setMicError(null); setAttempt((a) => a + 1); }}>
          Nochmal versuchen
        </button>
      </div>
    );
  }

  if (warning) {
    return (
      <div className="calibration-screen">
        <p className="calibration-title">Lass es uns nochmal versuchen!</p>
        {warning.includes('blowTooQuiet') && (
          <p className="calibration-sub">
            Atme etwas kräftiger durch den Mund aus, nah am Mikrofon
          </p>
        )}
        {warning.includes('quietTooLoud') && (
          <p className="calibration-sub">
            Such dir einen leiseren Platz und atme sanft durch die Nase ein
          </p>
        )}
        <div className="calibration-buttons">
          <button className="calibration-btn" onClick={retry}>Nochmal versuchen</button>
          <button className="calibration-btn calibration-btn-secondary" onClick={continueAnyway}>
            Trotzdem weiter
          </button>
        </div>
      </div>
    );
  }

  if (segIndex == null) {
    return (
      <div className="calibration-screen">
        <p className="calibration-title">Das Mikrofon wird vorbereitet…</p>
      </div>
    );
  }

  const seg = SEGMENTS[segIndex];
  const text = TEXT[seg.type];

  return (
    <div className="calibration-screen">
      {/* key: re-mount on phase change so the fade-in animation replays —
          not between the countdown numbers, which show the same text */}
      <div className="calibration-text" key={seg.type === 'countdown' ? 0 : segIndex}>
        <p className="calibration-title">{text.title}</p>
        <p className="calibration-sub">{text.sub}</p>
      </div>
      <canvas className="calibration-sun" ref={canvasRef} />
      {/* fixed-height slot: the countdown number, later the breath dots */}
      <div className="calibration-footer">
        {seg.type === 'countdown' ? (
          // key: re-mount per number so the pop animation replays
          <span className="calibration-countdown" key={seg.n} aria-live="polite">{seg.n}</span>
        ) : (
          <div className="calibration-dots" aria-label={`Atemzug ${(seg.cycle ?? -1) + 1} von ${C.CYCLES}`}>
            {Array.from({ length: C.CYCLES }, (_, i) => {
              const cls = seg.cycle == null || i > seg.cycle ? ''
                : i < seg.cycle ? ' done' : ' active';
              return <span key={i} className={`calibration-dot${cls}`} />;
            })}
          </div>
        )}
      </div>
    </div>
  );
}

export default MicCalibration;
