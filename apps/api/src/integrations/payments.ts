import { env } from '../config/env.js';
import { hmacSha256Hex, timingSafeEqualHex, generateUuid } from '../utils/crypto.js';

export interface SandboxCheckoutResult {
  provider: 'sandbox';
  checkoutId: string;
  externalSubId: string;
  planCode: string;
  amountCents: number;
  currency: string;
  status: 'completed' | 'requires_action';
  webhookPayload: string;
  webhookTimestamp: string;
  webhookSignature: string;
}

export function createSandboxSubscriptionCheckout(
  userId: string,
  planCode: string,
  amountCents: number,
  currency = 'USD',
): SandboxCheckoutResult {
  const checkoutId = `chk_${generateUuid().replace(/-/g, '').slice(0, 16)}`;
  const externalSubId = `sub_sbx_${generateUuid().replace(/-/g, '').slice(0, 16)}`;
  const eventId = `evt_${generateUuid().replace(/-/g, '').slice(0, 16)}`;
  const webhookTimestamp = Math.floor(Date.now() / 1000).toString();
  const webhookPayload = JSON.stringify({
    event_id: eventId,
    event_type: 'subscription.activated',
    user_id: userId,
    plan_code: planCode,
    external_sub_id: externalSubId,
    amount_cents: amountCents,
    currency,
  });
  const webhookSignature = hmacSha256Hex(
    `${webhookTimestamp}.${webhookPayload}`,
    env.WEBHOOK_SIGNING_SECRET,
  );
  return {
    provider: 'sandbox',
    checkoutId,
    externalSubId,
    planCode,
    amountCents,
    currency,
    status: 'completed',
    webhookPayload,
    webhookTimestamp,
    webhookSignature,
  };
}

export function verifyWebhookSignature(
  rawBody: string,
  timestampHeader: string | undefined,
  signatureHeader: string | undefined,
  toleranceSeconds = env.PAYMENT_WEBHOOK_TOLERANCE_SECONDS,
): { ok: boolean; reason?: string } {
  if (!timestampHeader || !signatureHeader) {
    return { ok: false, reason: 'MISSING_SIGNATURE_HEADERS' };
  }
  const ts = Number(timestampHeader);
  if (!Number.isFinite(ts)) {
    return { ok: false, reason: 'INVALID_TIMESTAMP' };
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - ts) > toleranceSeconds) {
    return { ok: false, reason: 'STALE_TIMESTAMP_REPLAY_GUARD' };
  }
  const expected = hmacSha256Hex(`${timestampHeader}.${rawBody}`, env.WEBHOOK_SIGNING_SECRET);
  if (!timingSafeEqualHex(signatureHeader, expected)) {
    return { ok: false, reason: 'SIGNATURE_MISMATCH' };
  }
  return { ok: true };
}
