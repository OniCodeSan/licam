# Laravel starter

Controller + blade view that mint an Aurora embed token from `.env` config and render the iframe.

## Files

- [`app/Http/Controllers/AuroraRoomController.php`](app/Http/Controllers/AuroraRoomController.php)
- [`resources/views/aurora-room.blade.php`](resources/views/aurora-room.blade.php)
- [`routes-snippet.php`](routes-snippet.php) — copy into `routes/web.php`

## Configure

Add to `.env`:

```
AURORA_API_BASE=https://api.your-aurora.io
AURORA_API_KEY=ak_live_…
AURORA_EMBED_ORIGIN=https://embed.your-aurora.io
```

Then add to `routes/web.php`:

```php
Route::get('/rooms/{id}', [App\Http\Controllers\AuroraRoomController::class, 'show'])
    ->middleware(['auth']); // or your real auth middleware
```

## What's not here

- Auth — wire your existing middleware. Production should require an authenticated user before mint.
- Caching — wrap `mintToken()` with `Cache::remember()` keyed on `(room, user)` for ~2 minutes.
- Per-role tokens — currently hardcoded to `viewer`. Pass the role from the controller as the user's role demands.
