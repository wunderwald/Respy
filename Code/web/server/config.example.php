<?php
// Template for api/config.php on the webspace, next to api/runs.php.
// Copy to server/config.php (gitignored), fill in, upload as api/config.php.
// Never commit the filled-in file: it holds the database password.

return [
    'db' => [
        'host' => 'example.mysql.univie.ac.at',
        'port' => 3306,
        'name' => 'database_name',
        'user' => 'database_user',
        'password' => 'database_password',
    ],

    // Origins allowed to POST from another site (CORS). Leave empty when the
    // games and api/runs.php are on the same webspace, which is the normal
    // setup. Example for testing from the local dev server:
    //   'allowed_origins' => ['https://localhost:5173'],
    'allowed_origins' => [],

    // Largest accepted run document. A 3-minute breath run is about 1 MB.
    'max_body_bytes' => 16 * 1024 * 1024,
];
