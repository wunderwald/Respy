import react from '@vitejs/plugin-react'
import basicSsl from '@vitejs/plugin-basic-ssl'
import { defineConfig } from 'vite'

// Games this project bundles. Each one is a folder with its own index.html,
// so it's served at a sub-URL of the site: <url>/river/, <url>/river_tap/.
// The launcher (menu) is the root index.html.
export const GAMES = ['river', 'river_tap']

// The Vite --mode flag selects what `vite build`/`vite dev` targets:
//   (default mode, 'development'/'production') -> everything (launcher + every
//                                                  game), one combined dist/
//   --mode launcher     -> just the launcher, dist/launcher/
//   --mode <gameName>   -> just that one game, dist/<gameName>/ — no launcher,
//                          no other game's code. Same folder layout as the
//                          full build (<gameName>/index.html, assets/, api/).
// A --mode flag (not an env var) so this works identically in cmd.exe on
// Windows tablets, matching the convention already used in ../app.
// See package.json's build:<game> / dev:<game> scripts.
function inputsFor(mode) {
  if (mode === 'development' || mode === 'production') {
    return Object.fromEntries([
      ['main', 'index.html'],
      ...GAMES.map((g) => [g, `${g}/index.html`]),
    ])
  }
  if (mode === 'launcher') return { main: 'index.html' }
  if (!GAMES.includes(mode)) throw new Error(`Unknown --mode: ${mode}`)
  return { [mode]: `${mode}/index.html` }
}

export default defineConfig(({ mode }) => ({
  // getUserMedia (the mic) only exists in a secure context. http://localhost
  // counts as secure, but http://<lan-ip> does not — so a tablet on the local
  // network would get no navigator.mediaDevices at all. Serve dev/preview over
  // HTTPS with a self-signed cert (the tablet has to accept the certificate
  // warning once per origin) and listen on all interfaces so the LAN can
  // reach it.
  plugins: [react(), basicSsl()],
  // Relative asset paths, so a build works wherever it's uploaded: at the
  // webspace root or in a subfolder. (Also makes the default data endpoint,
  // api/runs.php, resolve next to the games.)
  base: './',
  server: { host: true },
  preview: { host: true },
  build: {
    outDir: mode === 'development' || mode === 'production' ? 'dist' : `dist/${mode}`,
    rollupOptions: { input: inputsFor(mode) },
    // The AudioWorklet processor module (shared/mic/breathEnvelopeProcessor.js)
    // is small enough to otherwise get base64-inlined as a data: URL — but
    // Safari (the realistic iPad target) has known issues loading worklet
    // modules from data: URLs, so disable inlining to guarantee it's always
    // served as a real, fetchable .js file.
    assetsInlineLimit: 0,
  },
}))
