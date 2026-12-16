# Data server contract

The games can't write to MySQL directly: browsers have no MySQL driver, and
database credentials in the frontend would be readable by anyone. Instead,
each finished run is POSTed as JSON to a small PHP endpoint, which writes it
to MySQL.

| File | What |
|---|---|
| `../public/api/runs.php` | The endpoint. The build copies it to `dist/api/runs.php`. |
| `../public/api/.htaccess` | Refuses to serve `api/config.php`. |
| `config.example.php` | Template for the endpoint's config (database connection). |
| `config.php` | The filled-in config. **Gitignored**, because it holds the database password. Not part of the build: upload it separately. |
| `schema.sql` | The MySQL table (`game_runs`). |
| `db.local` | Database login for testing from your own computer (over the VPN). **Gitignored.** |

The games find the endpoint through `VITE_DATA_API_URL` in `../.env`. The
default is `api/runs.php`, relative to the site root, so both games
(`<site>/river/`, `<site>/river_tap/`) reach `<site>/api/runs.php`,
whatever the domain is.

## Deploying to the webspace

Placeholders below. Fill them in from what the university sent you:

| Placeholder | Meaning |
|---|---|
| `<sftp-user>` | Your SFTP username |
| `<sftp-host>` | The SFTP server name |
| `<webroot>` | The folder on the server whose contents appear at `https://<site>/` |
| `<site>` | The site's address, for example `respy.univie.ac.at` |

All commands are run from this project folder (`Code/web`). Inside an
`sftp>` session, paths without a leading `l` (`put`, `ls`, `rm`) are on the
server, and `lls`/`lcd` are on your computer.


### Every deployment

- [ ] **Build:**
  ```
  npm run build
  ```
- [ ] **Upload the contents of `dist/`.** Repeat after every change to the
  games:
  ```
  sftp <sftp-user>@<sftp-host>
  sftp> cd <webroot>
  sftp> put -r dist/* .
  sftp> ls -la api
  sftp> bye
  ```
  `put -r dist/*` uploads `index.html`, `favicon.svg`, `assets/`, `river/`,
  `river_tap/` and `api/` (`runs.php` and `.htaccess`). It overwrites
  existing files and leaves `api/config.php` alone. `ls -la api` must list
  `.htaccess`, `config.php` and `runs.php`. (`ls` shows only one folder at a
  time.)
- [ ] **Optional: delete leftovers on the server.**
  - Every build creates new file names in `assets/`, and old ones are never
    deleted. They do no harm, but to clean up, run `sftp> rm assets/*`
    before `put -r dist/* .`.
  - If an earlier build was ever uploaded, remove its pages:
    `sftp> rm trainingGame.html`, `rm trainingGameControl.html`,
    `rm chromeDinoGame.html`.

### Checks after deploying

Run these in a terminal on your computer:

- [ ] **The endpoint runs PHP and finds its config:**
  ```
  curl -s https://<site>/api/runs.php
  ```
  | Output | Meaning |
  |---|---|
  | `{"status":"error","error":"POST only"}` | Correct. |
  | `{"status":"error","error":"server not configured"}` | `api/config.php` is missing. Redo the one-time upload. |
  | The PHP source code | The webspace doesn't run PHP. Ask the university. |
  | `500 Internal Server Error` | Probably the webspace doesn't allow `.htaccess` rules. `sftp> rm api/.htaccess`, then retry. |
- [ ] **The password file isn't readable:**
  ```
  curl -s -o /dev/null -w "%{http_code}\n" https://<site>/api/config.php
  ```
  Expected: `403`, or `200` with empty output (PHP ran it, and it prints
  nothing). Anything showing `'password' =>` means it's exposed: delete it on
  the server and get in touch.
- [ ] **The sub-URLs work, with and without the trailing slash:**
  ```
  curl -s -o /dev/null -w "%{http_code} %{redirect_url}\n" https://<site>/river
  curl -s -o /dev/null -w "%{http_code}\n" https://<site>/river/
  curl -s -o /dev/null -w "%{http_code}\n" https://<site>/river_tap/
  ```
  Expected: `301 https://<site>/river/`, then `200`, `200`.
- [ ] **End to end:** open `https://<site>/` on a tablet. It should show
  "Mikrofon bereit". Play River Crossing and River Crossing (Tap) to the end
  each, open the menu again (no "noch nicht hochgeladen" message), and check
  that `game_runs` in phpMyAdmin has two new rows.

## Request

```
POST <VITE_DATA_API_URL>
Content-Type: application/json

{ "schema_version": 1, "run_id": "uuid", "session_id": "uuid", "run_index": 1,
  "game": "trainingGame", "variant": "breath",
  "time": { "started_at": "2026-11-19T10:03:27.120Z", "ended_at": "…", "duration_s": 180.004, … },
  "summary": { "sheep_delivered": 12, … },
  "device": {…}, "audio": {…}, "calibration": {…}, "config": {…}, "detection": {…},
  "events": [ … ], "timeseries": { … } }
```

`audio` and `calibration` are only present for the breath variant. The body
is about 0.3 MB for a tap run and up to about 1 MB for a 3-minute breath run,
so the endpoint's request size limit must allow at least 5 MB to be safe.

## What the endpoint must do

1. Parse the JSON body and check that `run_id`, `session_id`, `game`,
   `variant` and `time.started_at` are present. If not, respond with
   **400**.
2. After connecting, set two session options:
   - `SET time_zone = '+00:00'`: the times in `doc.time` are UTC, and the
     time columns need to know that.
   - `SET sql_mode = 'STRICT_ALL_TABLES'`: the university server (MariaDB
     11.4) is not in strict mode by default, so values that don't fit would
     be silently cut off instead of rejected.
3. Insert one row into `game_runs` with a plain `INSERT`, copying the key
   fields into their columns and storing the whole body in `data`. Convert
   `time.started_at`/`ended_at` from `2026-12-16T15:46:02.891Z` to
   `2026-12-16 15:46:02.891`.
4. Respond with **201** if the row was stored. If the insert fails with a
   duplicate-key error (MySQL error 1062, same `run_id`), the run was already
   stored by an earlier attempt: respond with **200**. This way the database
   account the endpoint uses only needs the `INSERT` privilege.

How the frontend treats responses:

| Response | Frontend behaviour |
|---|---|
| 2xx, 409 | Stored. The run is removed from the device's queue. |
| 5xx, 408, 429, network error, timeout (30 s) | The run stays queued. The device stops for now and retries later (on page load, when the device comes back online, every 60 s, after the next run). |
| Other 4xx | The run stays queued. The device moves on to the next queued run. |

## CORS

The games are served from a different origin than the endpoint, and a JSON
POST triggers a CORS preflight. The endpoint must answer `OPTIONS` requests
and send these headers on both the preflight and the POST response:

```
Access-Control-Allow-Origin: <origin the games are served from>
Access-Control-Allow-Methods: POST, OPTIONS
Access-Control-Allow-Headers: Content-Type
```

## Access control

Anything shipped in the frontend, an API key included, is public, so the
endpoint is effectively open to anyone who knows its URL. Possible
mitigations, depending on the deployment:

- Restrict the endpoint by IP or network, for example to the lab network or
  VPN.
- Validate the payload strictly and cap the request size.
- Rate-limit requests.
