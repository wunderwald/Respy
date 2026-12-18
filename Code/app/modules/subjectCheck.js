// Subject code checks for the experimenter window (all frontends).
//
// Wraps a subject input with a hint line underneath:
//   - invalid code (anything but letters, digits, - and _) → error, Start
//     disabled: the code goes into file names and CSV columns.
//   - earlier sessions of this code (describeExisting(code), e.g.
//     describeSessions in sessionPaths.js) → a hint, amber or muted; Start
//     stays enabled — every session gets a folder of its own, so nothing is
//     overwritten. Call refresh() when something the hint depends on changes
//     (e.g. the selected sub-task).
// An empty field means 'TEST', as in every Start handler.
// Returns { code, isValid, setStartEnabled, refresh, lock }: the frontend's
// state handler must call setStartEnabled() instead of setting
// startBtn.disabled itself, so an invalid code keeps Start disabled.

export const SUBJECT_RE = /^[A-Za-z0-9_-]+$/;

// describeExisting: async (code) => ({ text, kind: 'warning' | 'info' }) | null
export function attachSubjectCheck(inputEl, startBtn, describeExisting) {
  const wrap = document.createElement('span');
  wrap.className = 'subject-field';
  inputEl.replaceWith(wrap);
  const hint = document.createElement('span');
  hint.className = 'subject-hint';
  wrap.append(inputEl, hint);

  let startEnabled = !startBtn.disabled;
  let locked = false;
  let seq = 0;
  const code    = () => inputEl.value.trim() || 'TEST';
  const isValid = () => SUBJECT_RE.test(code());
  const apply   = () => { startBtn.disabled = !startEnabled || !isValid(); };
  const show    = (text, kind) => { hint.textContent = text; hint.dataset.kind = kind; };

  async function refresh() {
    const mySeq = ++seq;
    apply();
    if (locked) return show('', '');
    if (!isValid()) return show('⚠ only letters, digits, - and _', 'error');
    show('', '');
    const hint = await Promise.resolve(describeExisting?.(code())).catch(() => null);
    if (mySeq !== seq || locked) return;   // a newer check (or Start) superseded this one
    if (hint) show(hint.text, hint.kind);
  }

  inputEl.addEventListener('input', refresh);
  refresh();
  return {
    code, isValid, refresh,
    setStartEnabled(v) { startEnabled = v; apply(); },
    lock() { locked = true; seq++; show('', ''); },
  };
}
