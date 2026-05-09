# WordPress starter

A drop-in mu-plugin (must-use plugin) that:

1. Adds a `[aurora_room id="UUID"]` shortcode.
2. Mints the embed token server-side using `AURORA_API_KEY` (set via the `AURORA_*` env vars or `wp-config.php` constants).
3. Renders the iframe.

## Files

- [`mu-plugins/aurora-embed.php`](mu-plugins/aurora-embed.php) — copy to `wp-content/mu-plugins/` (create the directory if it doesn't exist)

## Configure

In `wp-config.php`:

```php
define('AURORA_API_BASE', 'https://api.your-aurora.io');
define('AURORA_API_KEY', 'ak_live_…');
define('AURORA_EMBED_ORIGIN', 'https://embed.your-aurora.io');
```

Then in any post or page:

```
[aurora_room id="00000000-0000-0000-0000-000000000000"]
```

## What's not here

- Per-user identity — the snippet uses `wp_get_current_user()->user_login` if logged in, falling back to `'guest'`. Customize for your auth model.
- Caching — the token call hits Aurora on every render. Wrap with WP transients keyed on (room_id, user_id) for a 1–2 minute cache.
- Capability gating — add `current_user_can('aurora_embed')` checks if you only want certain roles to see live rooms.
