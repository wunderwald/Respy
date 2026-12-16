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
default is `api/runs.php`, relative to the page, so it always points at the
endpoint next to the games, whatever the domain is.

## Deploying to the webspace

One-time setup:
1. Create the table: run `schema.sql` once, in phpMyAdmin or with a MySQL
   client over the VPN. (This is already done for the current database.)
2. Upload `config.php` to the webspace as `api/config.php`.

Each time the games change:
1. Run `npm run build`.
2. Upload the *contents* of `dist/` to the webspace. This includes
   `api/runs.php` and `api/.htaccess`.
3. Keep `api/config.php` on the webspace. If your upload tool can delete
   files on the server that aren't in `dist/` (a "sync" or "mirror" mode),
   exclude `api/config.php`, or upload it again afterwards.

Checking the endpoint: open `https://<site>/api/runs.php` in a browser.

| You see | Meaning |
|---|---|
| `{"status":"error","error":"POST only"}` | PHP runs, and the config was found. |
| `{"status":"error","error":"server not configured"}` | PHP runs, but `api/config.php` is missing. |
| The PHP source code, or a file download | The webspace doesn't run PHP. |
| An "Internal Server Error" page | Probably the webspace doesn't allow `.htaccess` rules. Delete `api/.htaccess` and try again. |

Then play one run to the end and check `game_runs` in phpMyAdmin.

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
