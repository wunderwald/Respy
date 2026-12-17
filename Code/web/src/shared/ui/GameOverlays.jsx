// Overlays shared by both game page shells (GamePage, TapGamePage):
//  - RotatePrompt: covers the page while the screen is in portrait, asking to
//    turn the device. CSS-only (media query), so it reacts instantly to a
//    rotation; it also swallows taps, so a run can't be started in portrait.
//  - SubjectBadge: the subject ID from ?subject=… in a corner of the start
//    and game-over screens, in red when it's missing — so the experimenter
//    notices before a run is recorded without an ID.
import { getSubjectId, SUBJECT_PARAM } from '../subject.js';
import './gameOverlays.css';

export function RotatePrompt() {
  return (
    <div className="rotate-prompt" role="alert">
      <div className="rotate-prompt-device" aria-hidden="true" />
      <p className="rotate-prompt-title">Bitte dreh das Gerät</p>
      <p className="rotate-prompt-sub">Das Spiel funktioniert nur im Querformat.</p>
    </div>
  );
}

export function SubjectBadge({ visible }) {
  if (!visible) return null;
  const id = getSubjectId();
  return id
    ? <div className="subject-badge">Subject ID: {id}</div>
    : <div className="subject-badge subject-badge-missing">Keine Subject ID (?{SUBJECT_PARAM}=…)</div>;
}
