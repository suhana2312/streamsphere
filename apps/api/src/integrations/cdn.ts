import { env } from '../config/env.js';
import { hmacSha256Hex, timingSafeEqualHex } from '../utils/crypto.js';

export interface SignedPlaybackClaims {
  sessionId: string;
  userId: string;
  contentId: string;
  assetId: string;
  deviceId: string;
  jti: string;
  maxResolution: string;
  exp: number; // unix seconds
}

function encodePayload(claims: SignedPlaybackClaims): string {
  return Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
}

function decodePayload(encoded: string): SignedPlaybackClaims {
  const json = Buffer.from(encoded, 'base64url').toString('utf8');
  return JSON.parse(json) as SignedPlaybackClaims;
}

export function signPlaybackToken(claims: SignedPlaybackClaims): string {
  const payload = encodePayload(claims);
  const sig = hmacSha256Hex(payload, env.PLAYBACK_SIGNING_SECRET);
  return `${payload}.${sig}`;
}

export function verifyPlaybackToken(token: string): {
  valid: boolean;
  claims?: SignedPlaybackClaims;
  reason?: 'MALFORMED' | 'INVALID_SIGNATURE' | 'EXPIRED';
} {
  if (!token || typeof token !== 'string') {
    return { valid: false, reason: 'MALFORMED' };
  }
  const parts = token.split('.');
  if (parts.length !== 2) {
    return { valid: false, reason: 'MALFORMED' };
  }
  const [payloadB64, sigHex] = parts;
  const expectedSig = hmacSha256Hex(payloadB64, env.PLAYBACK_SIGNING_SECRET);
  if (!timingSafeEqualHex(sigHex, expectedSig)) {
    return { valid: false, reason: 'INVALID_SIGNATURE' };
  }
  try {
    const claims = decodePayload(payloadB64);
    const nowSec = Math.floor(Date.now() / 1000);
    if (!claims.exp || claims.exp <= nowSec) {
      return { valid: false, reason: 'EXPIRED', claims };
    }
    if (!claims.jti || !claims.sessionId || !claims.userId || !claims.assetId) {
      return { valid: false, reason: 'MALFORMED' };
    }
    return { valid: true, claims };
  } catch {
    return { valid: false, reason: 'MALFORMED' };
  }
}

export function buildSignedPlaybackUrl(token: string, storageKey: string): string {
  const base = env.CDN_BASE_URL.replace(/\/$/, '');
  const safeKey = storageKey.replace(/^\/+/, '');
  return `${base}/stream/${safeKey}?token=${encodeURIComponent(token)}`;
}
