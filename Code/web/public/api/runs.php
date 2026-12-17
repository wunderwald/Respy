<?php
// Respy data endpoint: receives one game run or calibration attempt (JSON,
// POST) and stores it as one row in the game_runs table. Contract:
// server/README.md.
//
// A run is sent several times while it grows: checkpoints with status
// 'partial', then the finished run with status 'complete', all with the same
// run_id. The row is created by the first one and replaced by each later,
// longer version; a complete row is never replaced, and an older checkpoint
// that arrives late never overwrites a newer one.
//
// Needs config.php next to this file (template: server/config.example.php).
// That file holds the database password: it is never committed, never part of
// the build, and .htaccess here refuses to serve it.

declare(strict_types=1);

// game => the only variant it may report
const GAMES = ['trainingGame' => 'breath', 'trainingGameControl' => 'tap', 'micCalibration' => 'sun'];
const STATUSES = ['partial', 'complete'];
// run_id / session_id: UUIDs from the browser (CHAR(36) columns)
const ID_PATTERN = '/^[A-Za-z0-9-]{8,36}$/';
const ISO_UTC_PATTERN = '/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$/';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

function respond(int $status, array $body): never
{
    http_response_code($status);
    echo json_encode($body);
    exit;
}

$configFile = __DIR__ . '/config.php';
if (!is_file($configFile)) {
    error_log('[respy] api/config.php is missing');
    respond(500, ['status' => 'error', 'error' => 'server not configured']);
}
$config = require $configFile;

// ── CORS: only for games served from another origin (e.g. the dev server) ──
$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
if ($origin !== '' && in_array($origin, $config['allowed_origins'] ?? [], true)) {
    header('Access-Control-Allow-Origin: ' . $origin);
    header('Access-Control-Allow-Methods: POST, OPTIONS');
    header('Access-Control-Allow-Headers: Content-Type');
    header('Access-Control-Max-Age: 86400');
    header('Vary: Origin');
}

$method = $_SERVER['REQUEST_METHOD'] ?? '';
if ($method === 'OPTIONS') {
    http_response_code(204);
    exit;
}
if ($method !== 'POST') {
    header('Allow: POST, OPTIONS');
    respond(405, ['status' => 'error', 'error' => 'POST only']);
}

// ── read + parse ─────────────────────────────────────────────────────────────
$maxBytes = (int)($config['max_body_bytes'] ?? 16 * 1024 * 1024);
if ((int)($_SERVER['CONTENT_LENGTH'] ?? 0) > $maxBytes) {
    respond(413, ['status' => 'error', 'error' => 'body too large']);
}
$raw = file_get_contents('php://input', false, null, 0, $maxBytes + 1);
if ($raw === false || $raw === '') {
    respond(400, ['status' => 'error', 'error' => 'empty body']);
}
if (strlen($raw) > $maxBytes) {
    respond(413, ['status' => 'error', 'error' => 'body too large']);
}
try {
    $doc = json_decode($raw, true, 64, JSON_THROW_ON_ERROR);
} catch (JsonException) {
    respond(400, ['status' => 'error', 'error' => 'invalid JSON']);
}
if (!is_array($doc)) {
    respond(400, ['status' => 'error', 'error' => 'expected a JSON object']);
}

// ── validate the fields that go into their own columns ──────────────────────
/** ISO-8601 UTC string from the browser → 'Y-m-d H:i:s.v' (UTC), or null. */
function utcTimestamp(mixed $iso): ?string
{
    if (!is_string($iso) || !preg_match(ISO_UTC_PATTERN, $iso)) {
        return null;
    }
    try {
        $d = new DateTimeImmutable($iso);
    } catch (Exception) {
        return null;
    }
    return $d->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d H:i:s.v');
}

$errors = [];
$runId = $doc['run_id'] ?? null;
$sessionId = $doc['session_id'] ?? null;
$subjectId = $doc['subject_id'] ?? null; // from ?subject=… in the game URL; may be missing
$game = $doc['game'] ?? null;
$variant = $doc['variant'] ?? null;
$runIndex = $doc['run_index'] ?? null;
$schemaVersion = $doc['schema_version'] ?? null;
$startedAt = utcTimestamp($doc['time']['started_at'] ?? null);
$endedAt = utcTimestamp($doc['time']['ended_at'] ?? null);
$duration = $doc['time']['duration_s'] ?? null;
$sheep = $doc['summary']['sheep_delivered'] ?? null;
$status = $doc['status'] ?? 'complete'; // documents from before checkpoints were introduced are complete

if (!is_string($runId) || !preg_match(ID_PATTERN, $runId)) $errors[] = 'run_id';
if (!is_string($sessionId) || !preg_match(ID_PATTERN, $sessionId)) $errors[] = 'session_id';
// 1–64 characters (= the column size; /u also rejects invalid UTF-8), no control characters
if ($subjectId !== null && (!is_string($subjectId) || !preg_match('/^.{1,64}$/us', $subjectId)
        || preg_match('/[\x00-\x1F\x7F]/', $subjectId))) $errors[] = 'subject_id';
if (!is_string($game) || !array_key_exists($game, GAMES)) $errors[] = 'game';
elseif ($variant !== GAMES[$game]) $errors[] = 'variant';
if (!is_int($runIndex) || $runIndex < 1) $errors[] = 'run_index';
if (!is_int($schemaVersion) || $schemaVersion < 1) $errors[] = 'schema_version';
if ($startedAt === null) $errors[] = 'time.started_at';
if ($endedAt === null) $errors[] = 'time.ended_at';
if (!(is_int($duration) || is_float($duration)) || $duration < 0 || $duration > 1e6) $errors[] = 'time.duration_s';
if ($sheep !== null && (!is_int($sheep) || $sheep < 0)) $errors[] = 'summary.sheep_delivered';
if (!in_array($status, STATUSES, true)) $errors[] = 'status';

if ($errors) {
    respond(400, ['status' => 'error', 'error' => 'invalid fields', 'fields' => $errors]);
}

// ── store ────────────────────────────────────────────────────────────────────
$db = $config['db'];
try {
    $pdo = new PDO(
        sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4', $db['host'], $db['port'] ?? 3306, $db['name']),
        $db['user'],
        $db['password'],
        [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_EMULATE_PREPARES => false,
            PDO::ATTR_TIMEOUT => 10,
        ],
    );
    // The times above are UTC; the server would otherwise read them as
    // Vienna time. Strict mode: refuse values that don't fit instead of
    // silently cutting them (the server's default mode is not strict).
    $pdo->exec("SET time_zone = '+00:00'");
    $pdo->exec("SET SESSION sql_mode = CONCAT_WS(',', @@sql_mode, 'STRICT_ALL_TABLES')");
} catch (PDOException $e) {
    error_log('[respy] database connection failed: ' . $e->getMessage());
    respond(503, ['status' => 'error', 'error' => 'database unavailable']);
}

$values = [$sessionId, $subjectId, $runIndex, $schemaVersion, $game, $variant, $status,
           $startedAt, $endedAt, $duration, $sheep,
           $raw]; // the document exactly as received

try {
    $pdo->beginTransaction();
    $find = $pdo->prepare('SELECT id, status, duration_s FROM game_runs WHERE run_id = ? FOR UPDATE');
    $find->execute([$runId]);
    $row = $find->fetch(PDO::FETCH_ASSOC);

    if ($row === false) {
        $stmt = $pdo->prepare(
            'INSERT INTO game_runs
               (session_id, subject_id, run_index, schema_version, game, variant, status,
                started_at, ended_at, duration_s, sheep_delivered, data, run_id, client_ip)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)'
        );
        $stmt->execute([...$values, $runId]);
        $id = (int)$pdo->lastInsertId();
        $pdo->commit();
        respond(201, ['status' => 'stored', 'id' => $id]);
    }

    // Already stored: replace only a checkpoint, and only with a newer
    // version (complete, or at least as long). Anything else is a retried or
    // late upload of something the row already covers.
    $newer = $row['status'] === 'partial'
        && ($status === 'complete' || (float)$duration >= (float)$row['duration_s']);
    if (!$newer) {
        $pdo->commit();
        respond(200, ['status' => 'duplicate', 'id' => (int)$row['id']]);
    }
    $stmt = $pdo->prepare(
        'UPDATE game_runs
            SET session_id = ?, subject_id = ?, run_index = ?, schema_version = ?, game = ?, variant = ?,
                status = ?, started_at = ?, ended_at = ?, duration_s = ?, sheep_delivered = ?, data = ?,
                updated_at = CURRENT_TIMESTAMP(3)
          WHERE id = ?'
    );
    $stmt->execute([...$values, $row['id']]);
    $pdo->commit();
    respond(200, ['status' => 'updated', 'id' => (int)$row['id']]);
} catch (PDOException $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    // 1062 = duplicate key on run_id: another upload of this run got in at
    // the same moment — the client retries later, then it's a normal update.
    if (($e->errorInfo[1] ?? null) === 1062) {
        respond(503, ['status' => 'error', 'error' => 'concurrent upload, retry']);
    }
    error_log('[respy] store failed: ' . $e->getMessage());
    respond(500, ['status' => 'error', 'error' => 'could not store run']);
}
