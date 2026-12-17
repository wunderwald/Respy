# web

Browser/React counterpart to `../app`'s breath-training games — built for tablets, with no lab stream infrastructure. Each game runs standalone at its own sub-URL (mic permission + calibration handled in the browser, or no input device at all for the tap game), and finished runs are uploaded to a MySQL database.

## Setup

```bash
npm install
```

## Run

```bash
npm run dev               # launcher — choose a game in the UI
npm run dev:river         # River Crossing (breath)   → /river/
npm run dev:river_tap     # River Crossing (Tap)      → /river_tap/
```

| URL | Page |
|---|---|
| `<url>/` | Menu: microphone check, game choice, upload status |
| `<url>/river/` | River Crossing (breath) |
| `<url>/river_tap/` | River Crossing (Tap) |
| `<url>/api/runs.php` | Data endpoint |

**Subject ID:** add `?subject=<ID>` to the URL, for example `<url>/river/?subject=P01`, or `<url>/?subject=P01` for the menu, which passes it on to both games. It's stored with every run (`subject_id`). The start screen shows it in the bottom-left corner, in red when it's missing.

**Day cycle:** one run is one day. The sun moves on an arc from low left (morning) through the top (noon, slightly bigger) to low right (sundown), and the sky and landscape tint follow, ending in early night. After the run the sun sets and stars come out. In the breath game the sun is also the breathing guide, so it stays fully visible and untinted for the whole run. Tune or switch off with `DAY_*` in `src/shared/riverCrossing/riverCrossingVisuals.js`; the colors are `DAY_KEYS` in `RiverCrossingRenderer.js`. Each run's data records it under `config.derived.day_cycle`.

**Landscape only:** in portrait, the games are covered by a "Bitte dreh das Gerät" prompt. Android also locks landscape once the game is fullscreen. iOS doesn't let websites lock the orientation, so there the prompt is what enforces it.

Each game is a folder with its own `index.html` (`river/index.html`, `river_tap/index.html`), so any web server serves it at that sub-URL. The usual Apache setup also redirects `<url>/river` (no trailing slash) to `<url>/river/`. The build uses relative paths, so the site works at a domain root or in a subfolder.

`dev` and `preview` serve over **HTTPS** (self-signed cert via `@vitejs/plugin-basic-ssl`) and listen on the local network. Browsers only allow microphone access in a secure context — `http://localhost` qualifies, `http://<lan-ip>` does not — so a tablet must open the `https://<lan-ip>:<port>/` URL Vite prints, and accept the certificate warning once. If you serve `dist/` with some other static server, it needs HTTPS too.

The launcher requests microphone permission on load; mic games stay locked until it's granted.

## Run data → MySQL

Each River Crossing run (breath and tap) is sent as one JSON document to a data endpoint that stores it in MySQL, one row per run.

- **Runs stopped early are stored too:** while a run is going, it's uploaded as a checkpoint every 20 s (`CHECKPOINT_INTERVAL_S` in [`runExport.js`](src/shared/recording/runExport.js)) and whenever the page is hidden or left (app switch, back to the menu, tab closed), with `status: 'partial'`; at the end the finished run replaces it with `status: 'complete'`. A run that's left early stays `partial`, with the data up to its last checkpoint.
- **Calibration:** every calibration attempt is stored as its own record (`game: 'micCalibration'`): the raw mic level of every frame with the phase shown, and the outcome (passed / warning, and then retry or "Trotzdem weiter" / abandoned). Breath runs link to it (`calibration.calibration_run_id`).

- **Endpoint:** a PHP script, [`public/api/runs.php`](public/api/runs.php), which the build copies to `dist/api/runs.php`. The games reach it at `api/runs.php` relative to the site root (from both game sub-URLs). To use a different address, set `VITE_DATA_API_URL` in `.env`, then restart `npm run dev` or rebuild. `npm run dev` has no PHP, so runs played on the dev server stay queued and never reach the real database.
- **Deploying:** see [`server/README.md`](server/README.md#deploying-to-the-webspace).
- **Never lost:** runs are queued on the device in IndexedDB and only removed once the server confirms them (a newer version of a run replaces its queued older one). The queue is retried on page load, when the device comes back online, every 60 s, and after each run. The launcher shows how many runs are still waiting, with an upload button.
- **Endpoint contract and table schema:** [`server/README.md`](server/README.md) and [`server/schema.sql`](server/schema.sql).

## Build

```bash
npm run build              # menu + both games, one combined dist/ — what goes on the webspace
npm run build:river        # just that game, dist/river/ — no menu, no other game's code
npm run build:river_tap
```

A per-game build has the same layout as the full build (`<game>/index.html`, `assets/`, `api/`), so it's served at the same sub-URL.

---

## Games

| Game | Input | Description |
|---|---|---|
| River Crossing | Mic (breath) | Blow into the mic to push a boat across a river against the current; sustained slow exhales entrain slow breathing. The prompt ("Puste in das Segel!" / "Atme ein") and the sun always agree: the sun shrinks while the prompt says breathe out, grows while it says breathe in. The boat is timed to `TARGET_BPM` (3 s out / 3 s in), and at the banks the prompt keeps that rhythm, so following the prompts delivers one sheep per breath; after an interrupted crossing the game is back in step within one breath. Each sample records the prompt (`prompt_exhale`) next to the detected breath (`is_exhale`). |
| River Crossing (Tap) | Touch/tap | Same boat/river/sheep scene and physics, but tapping fast enough (instead of blowing) pushes the boat — a mic-free control condition. |

Both share the same scene rendering and boat-physics model (see `src/shared/riverCrossing/`). Their code lives in `src/trainingGame/` (breath) and `src/trainingGameControl/` (tap). Those names are also the `game` values in the uploaded data, so they stay as they are.

---

## Structure

```
src/
  launcher/          the menu page (root index.html)
  shared/
    signal/          GaussianSmoother, RollingMean
    mic/              useMicBreathSignal hook + the AudioWorklet envelope processor
    calibration/      MicCalibration — the "breathe with the sun" calibration flow (3-2-1 with instructions, then breaths)
    riverCrossing/    shared scene renderer + visual config (river/bank/sheep/boat/trees)
    ui/               GamePage (mic games) / TapGamePage (tap games) — shared page shells
    recording/        run recording, upload queue, upload to api/runs.php
  trainingGame/       River Crossing (breath) — game logic + config   (page: river/index.html)
  trainingGameControl/  River Crossing (Tap) — game logic + config    (page: river_tap/index.html)
public/api/           the PHP data endpoint (copied into the build)
server/               database schema, endpoint config, deployment notes
```

## Add a game

1. Create `src/<name>/<name>.js` exporting a class with:
   - `constructor({ sceneContainer, onStateChange })`
   - `start()` — called when the player taps while idle/game-over
   - either `pushSample(value)` (mic games — fed a normalized `[0,1]` breath signal) or `registerTap()` (tap games)
2. Create `src/<name>/<name>_config.js` and, if it's a new kind of game, its own renderer; if it's another River Crossing variant, reuse `shared/riverCrossing/RiverCrossingRenderer.js`.
3. Create `src/<name>/entry.jsx` mounting `GamePage` (mic) or `TapGamePage` (tap) with your class.
4. Create `<url-name>/index.html` at the project root, modeled on `river/index.html`. The folder name is the sub-URL.
5. Add `<url-name>` to `GAMES` in `vite.config.js`.
6. Add `dev:<url-name>` / `build:<url-name>` scripts to `package.json`.
7. Add a card to `src/launcher/Launcher.jsx`'s `GAMES` list (`href: '<url-name>/'`, `needsMic: true` for mic games).
8. If it uploads data: add its `game`/`variant` pair to `GAMES` in `public/api/runs.php`, or the endpoint rejects its runs.
