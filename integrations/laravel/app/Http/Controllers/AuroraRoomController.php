<?php

namespace App\Http\Controllers;

use Illuminate\Http\Request;
use Illuminate\Support\Facades\Http;

class AuroraRoomController extends Controller
{
    public function show(Request $request, string $id)
    {
        // Reject obvious garbage early.
        if (!preg_match('/^[0-9a-f-]{36}$/', $id)) {
            abort(400, 'invalid room id');
        }

        $apiBase = config('services.aurora.api_base', env('AURORA_API_BASE'));
        $apiKey  = config('services.aurora.api_key',  env('AURORA_API_KEY'));
        $embed   = config('services.aurora.embed_origin', env('AURORA_EMBED_ORIGIN'));
        if (!$apiBase || !$apiKey || !$embed) {
            abort(500, 'aurora not configured');
        }

        $user = $request->user();
        $identity = $user?->getAuthIdentifier() ?? 'guest';

        $jt = Http::withHeaders(['X-API-Key' => $apiKey])
            ->acceptJson()
            ->timeout(10)
            ->post(rtrim($apiBase, '/').'/v1/rooms/'.$id.'/join-token', [
                'identity'   => (string) $identity,
                'role'       => 'viewer',
                'ttlSeconds' => 300,
            ]);

        if (!$jt->successful()) {
            abort(502, 'mint failed: '.$jt->status());
        }
        $token = $jt->json();

        $expiresAtMs = (int) round(microtime(true) * 1000) + $token['embedExpiresIn'] * 1000;

        return view('aurora-room', [
            'roomId'       => $token['roomId'],
            'embedToken'   => $token['embedToken'],
            'expiresAtMs'  => $expiresAtMs,
            'livekitUrl'   => $token['livekitUrl'],
            'livekitToken' => $token['livekitToken'],
            'apiBase'      => $apiBase,
            'embedOrigin'  => $embed,
        ]);
    }
}
