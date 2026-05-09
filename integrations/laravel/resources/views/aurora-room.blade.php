<!doctype html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
    <title>Aurora room — {{ $roomId }}</title>
    <style>
        body { font: 15px system-ui; margin: 0; padding: 24px; }
        .frame { width: 100%; aspect-ratio: 16 / 9; border: 0; border-radius: 8px; }
    </style>
</head>
<body>
    <iframe
        class="frame"
        src="{{ $embedOrigin }}/?apiBase={{ urlencode($apiBase) }}&roomId={{ $roomId }}&embedToken={{ urlencode($embedToken) }}&expiresAtMs={{ $expiresAtMs }}&livekitUrl={{ urlencode($livekitUrl) }}&livekitToken={{ urlencode($livekitToken) }}"
        allow="autoplay; clipboard-read"
    ></iframe>
</body>
</html>
