<?php
/**
 * Plugin Name: Aurora Embed
 * Description: [aurora_room id="UUID"] shortcode that mints an Aurora embed token and renders the iframe.
 * Version: 0.1.0
 *
 * Configuration constants (defined in wp-config.php):
 *   AURORA_API_BASE      e.g. https://api.your-aurora.io
 *   AURORA_API_KEY       ak_live_…  — server-only, never reaches the browser
 *   AURORA_EMBED_ORIGIN  e.g. https://embed.your-aurora.io
 */

if (!defined('ABSPATH')) {
    exit;
}

add_shortcode('aurora_room', function (array $atts): string {
    $atts = shortcode_atts(['id' => ''], $atts);
    $room_id = sanitize_text_field($atts['id']);
    if (!preg_match('/^[0-9a-f-]{36}$/', $room_id)) {
        return '<p>Aurora: invalid or missing room id.</p>';
    }

    $api_base = defined('AURORA_API_BASE') ? AURORA_API_BASE : '';
    $api_key  = defined('AURORA_API_KEY')  ? AURORA_API_KEY  : '';
    $embed    = defined('AURORA_EMBED_ORIGIN') ? AURORA_EMBED_ORIGIN : '';
    if (!$api_base || !$api_key || !$embed) {
        return '<p>Aurora: not configured (define AURORA_API_BASE / AURORA_API_KEY / AURORA_EMBED_ORIGIN).</p>';
    }

    $user = wp_get_current_user();
    $identity = $user && $user->ID ? $user->user_login : 'guest';

    $cache_key = 'aurora_token_' . md5($room_id . '|' . $identity);
    $jt = get_transient($cache_key);
    if (!$jt) {
        $resp = wp_remote_post(rtrim($api_base, '/') . '/v1/rooms/' . $room_id . '/join-token', [
            'timeout' => 10,
            'headers' => [
                'Content-Type' => 'application/json',
                'X-API-Key'    => $api_key,
            ],
            'body' => wp_json_encode([
                'identity'   => $identity,
                'role'       => 'viewer',
                'ttlSeconds' => 300,
            ]),
        ]);
        if (is_wp_error($resp) || wp_remote_retrieve_response_code($resp) !== 200) {
            return '<p>Aurora: token mint failed.</p>';
        }
        $jt = json_decode(wp_remote_retrieve_body($resp), true);
        // Cache slightly less than the TTL so we always have ~30s of headroom.
        set_transient($cache_key, $jt, 240);
    }

    $expires_at_ms = intval(round(microtime(true) * 1000) + $jt['embedExpiresIn'] * 1000);
    $params = http_build_query([
        'apiBase'      => $api_base,
        'roomId'       => $jt['roomId'],
        'embedToken'   => $jt['embedToken'],
        'expiresAtMs'  => $expires_at_ms,
        'livekitUrl'   => $jt['livekitUrl'],
        'livekitToken' => $jt['livekitToken'],
    ]);

    $src = esc_url(rtrim($embed, '/') . '/?' . $params);
    return '<iframe src="' . $src . '" allow="autoplay; clipboard-read" style="width:100%;aspect-ratio:16/9;border:0;border-radius:8px"></iframe>';
});
