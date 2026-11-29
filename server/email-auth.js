import { createHash, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { ApiError } from './state.js';

export const normalizeEmail = value => typeof value === 'string' ? value.trim().toLowerCase() : '';
export const validEmail = value => value.length <= 254 && /^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(value);

export function createEmailAuth(config, { now = Date.now, fetcher = fetch } = {}) {
  const challenges = new Map(), limits = new Map();
  const enabled = !!config.emailAuth;
  const digest = value => createHash('sha256').update(value).digest();
  function limit(key, maximum, duration) {
    let bucket = limits.get(key);
    if (!bucket || bucket.until <= now()) {
      for (const [id, value] of limits) if (value.until <= now()) limits.delete(id);
      if (limits.size >= 10000) throw new ApiError(429, 'Sign-in is busy. Try again later.');
      bucket = { count: 0, until: now() + duration }; limits.set(key, bucket);
    }
    if (++bucket.count > maximum) throw new ApiError(429, 'Too many sign-in attempts. Try again later.');
  }
  return {
    enabled,
    async request(input, address) {
      if (!enabled) throw new ApiError(503, 'Email sign-in has not been configured.');
      limit('request:' + address, 10, 60000);
      const email = normalizeEmail(input?.email), role = input?.role === 'viewer' ? 'viewer' : 'operator';
      if (!validEmail(email)) throw new ApiError(400, 'Enter a valid email address.');
      limit('email:' + email, 1, 60000);
      for (const [id, value] of challenges) if (value.expires <= now()) challenges.delete(id);
      if (challenges.size >= 10000) throw new ApiError(429, 'Sign-in is busy. Try again later.');
      const id = randomUUID(), code = String(randomInt(0, 1000000)).padStart(6, '0');
      // Unknown addresses get the same response but never receive a usable code.
      if (config.emailAuth.hosts.includes(email)) {
        const challenge = { email, role, hash: digest(code), expires: now() + 600000, attempts: 0 };
        challenges.set(id, challenge);
        try {
          const response = await fetcher('https://api.resend.com/emails', {
            method: 'POST', signal: AbortSignal.timeout(10000),
            headers: { Authorization: 'Bearer ' + config.emailAuth.apiKey, 'Content-Type': 'application/json', 'Idempotency-Key': 'courtside-login/' + id },
            body: JSON.stringify({ from: config.emailAuth.from, to: [email], subject: 'Your Courtside sign-in code', text: `Your Courtside ${role === 'viewer' ? 'display' : 'host'} sign-in code is: ${code}\n\nIt expires in 10 minutes and can be used once.\nSign in only at ${config.origin}.\nIf you did not request this code, ignore this email.` }),
          });
          if (!response.ok) throw new Error('Email delivery failed');
        } catch {
          challenges.delete(id);
          throw new ApiError(503, 'Could not send the sign-in email. Try again later or use the access password.');
        }
      }
      return { challengeId: id, message: 'If this is an approved host email, a sign-in code is on its way. Check your inbox and spam folder.' };
    },
    verify(input, address) {
      if (!enabled) throw new ApiError(503, 'Email sign-in has not been configured.');
      limit('verify:' + address, 30, 60000);
      const challenge = typeof input?.challengeId === 'string' ? challenges.get(input.challengeId) : null;
      const fail = () => { throw new ApiError(401, 'Invalid or expired code. Request a new code if needed.'); };
      if (!challenge) return fail();
      if (challenge.expires <= now() || ++challenge.attempts > 5) { challenges.delete(input.challengeId); return fail(); }
      if (typeof input.code !== 'string' || !/^\d{6}$/.test(input.code) || !timingSafeEqual(challenge.hash, digest(input.code))) {
        if (challenge.attempts >= 5) challenges.delete(input.challengeId);
        return fail();
      }
      challenges.delete(input.challengeId);
      return { role: challenge.role, email: challenge.email };
    },
  };
}
