/**
 * Stripe-style HMAC signing for outbound customer webhooks.
 *
 * Header shape:
 *   Aurora-Signature: t=<unix-seconds>,v1=<hmac_sha256(t + "." + body, secret)>
 *
 * Verification on the customer's side is symmetric: parse `t` and `v1`,
 * recompute the HMAC, constant-time compare. Reject if `t` is older than
 * a tolerance window (we recommend 5 min).
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

export const SIGNATURE_HEADER = 'Aurora-Signature';
export const SIGNATURE_VERSION = 'v1';
export const DEFAULT_TOLERANCE_S = 5 * 60;

export interface SignedHeader {
  /** Full header value, ready to set on the outgoing request. */
  value: string;
  /** Unix-seconds the signature was generated at. */
  t: number;
}

/** Sign `body` (already-stringified JSON) with `secret`. */
export function signWebhook(
  body: string,
  secret: string,
  now: number = Math.floor(Date.now() / 1000),
): SignedHeader {
  const sig = createHmac('sha256', secret).update(`${now}.${body}`).digest('hex');
  return { value: `t=${now},${SIGNATURE_VERSION}=${sig}`, t: now };
}

export interface VerifyResult {
  ok: boolean;
  reason?: 'malformed_header' | 'expired' | 'no_match';
}

/** Verify a header value against `body` + `secret`. */
export function verifyWebhook(
  header: string,
  body: string,
  secret: string,
  toleranceSeconds: number = DEFAULT_TOLERANCE_S,
  now: number = Math.floor(Date.now() / 1000),
): VerifyResult {
  const parts = header.split(',').map((p) => p.trim());
  let t: number | null = null;
  const sigs: string[] = [];
  for (const part of parts) {
    const [k, v] = part.split('=', 2);
    if (k === 't') {
      const n = Number(v);
      if (!Number.isFinite(n)) return { ok: false, reason: 'malformed_header' };
      t = n;
    } else if (k === SIGNATURE_VERSION && typeof v === 'string') {
      sigs.push(v);
    }
  }
  if (t === null || sigs.length === 0) return { ok: false, reason: 'malformed_header' };
  if (Math.abs(now - t) > toleranceSeconds) return { ok: false, reason: 'expired' };

  const expected = createHmac('sha256', secret).update(`${t}.${body}`).digest();
  for (const sig of sigs) {
    let bytes: Buffer;
    try {
      bytes = Buffer.from(sig, 'hex');
    } catch {
      continue;
    }
    if (bytes.length === expected.length && timingSafeEqual(bytes, expected)) {
      return { ok: true };
    }
  }
  return { ok: false, reason: 'no_match' };
}
