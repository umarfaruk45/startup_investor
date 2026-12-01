import { createHmac, timingSafeEqual, randomUUID } from 'node:crypto';
import { addDays } from './dates';
import { INTRO_LINK_TTL_DAYS } from './introductions';

/**
 * One-click accept/decline links (ADR-022): signed, single-use, expire after
 * 14 days. Signing and expiry live here; single use is enforced by the API,
 * which stores each token id (jti) once.
 */
export type IntroAction = 'accept' | 'decline';

export interface IntroLinkPayload {
  jti: string;
  introductionId: string;
  investorId: string;
  action: IntroAction;
  exp: number; // unix seconds
}

const b64url = (buf: Buffer | string) => Buffer.from(buf).toString('base64url');

function sign(data: string, secret: string): string {
  return createHmac('sha256', secret).update(data).digest('base64url');
}

export function createIntroLinkToken(
  input: { introductionId: string; investorId: string; action: IntroAction; now?: Date; jti?: string },
  secret: string,
): { token: string; payload: IntroLinkPayload } {
  if (!secret || secret.length < 32) throw new Error('link signing secret must be at least 32 characters');
  const now = input.now ?? new Date();
  const payload: IntroLinkPayload = {
    jti: input.jti ?? randomUUID(),
    introductionId: input.introductionId,
    investorId: input.investorId,
    action: input.action,
    exp: Math.floor(addDays(now, INTRO_LINK_TTL_DAYS).getTime() / 1000),
  };
  const body = b64url(JSON.stringify(payload));
  return { token: `${body}.${sign(body, secret)}`, payload };
}

export type LinkVerification =
  | { ok: true; payload: IntroLinkPayload }
  | { ok: false; reason: 'malformed' | 'bad_signature' | 'expired' };

export function verifyIntroLinkToken(token: string, secret: string, now: Date = new Date()): LinkVerification {
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return { ok: false, reason: 'malformed' };
  const [body, sig] = parts as [string, string];
  const expected = Buffer.from(sign(body, secret));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return { ok: false, reason: 'bad_signature' };
  let payload: IntroLinkPayload;
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return { ok: false, reason: 'malformed' };
  }
  if (typeof payload.exp !== 'number' || (payload.action !== 'accept' && payload.action !== 'decline')) {
    return { ok: false, reason: 'malformed' };
  }
  if (now.getTime() / 1000 >= payload.exp) return { ok: false, reason: 'expired' };
  return { ok: true, payload };
}
