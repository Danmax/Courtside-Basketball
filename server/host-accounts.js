import { createHmac, randomBytes, randomInt, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { normalizeEmail, validEmail } from './email-auth.js';
import { ApiError } from './state.js';

const derive = promisify(scrypt), OPTIONS = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const CODE_LIFETIME_MS = 30 * 60 * 1000;
const DUMMY = `scrypt$${'0'.repeat(32)}$${'0'.repeat(64)}`;
let hashing = 0;
async function passwordKey(password, salt) {
  if (hashing >= 4) throw new ApiError(429, 'Sign-in is busy. Try again shortly.');
  hashing++;
  try { return await derive(password, salt, 32, OPTIONS); }
  finally { hashing--; }
}
export function validatePassword(password) {
  if (typeof password !== 'string' || [...password].length < 8 || [...password].length > 128 || Buffer.byteLength(password, 'utf8') > 512) throw new ApiError(400, 'Use a password of 8–128 characters. Spaces and passphrases are welcome.');
}
export async function hashPassword(password) {
  validatePassword(password);
  const salt = randomBytes(16).toString('hex');
  return `scrypt$${salt}$${(await passwordKey(password, salt)).toString('hex')}`;
}
export async function passwordMatches(password, encoded = DUMMY) {
  if (typeof password !== 'string' || Buffer.byteLength(password, 'utf8') > 512) return false;
  const [scheme, salt, hash, extra] = encoded.split('$');
  if (scheme !== 'scrypt' || extra || !/^[a-f0-9]{32}$/.test(salt || '') || !/^[a-f0-9]{64}$/.test(hash || '')) return false;
  return timingSafeEqual(await passwordKey(password, salt), Buffer.from(hash, 'hex'));
}

export function createHostAccounts(config, store, { now = Date.now, fetcher = fetch } = {}) {
  const enabled = !!config.emailAuth && !!store;
  const keyed = value => createHmac('sha256', config.adminPassword).update(value).digest('hex');
  const host = email => config.emailAuth?.hosts.includes(email);
  const requireEnabled = () => { if (!enabled) throw new ApiError(503, 'Host accounts have not been configured.'); };
  const emailInput = input => {
    const email = normalizeEmail(input?.email);
    if (!validEmail(email)) throw new ApiError(400, 'Enter a valid email address.');
    return email;
  };
  // The connection address can belong to a shared reverse proxy. Keep its
  // abuse ceiling generous; enforce normal limits on the target account.
  const connectionLimit = (address, action) => store.reserve(keyed(`connection:${action}:${address}`), 600, 60000, now());
  const codeHash = (id, code) => keyed(`code:${id}:${code}`);
  return {
    enabled,
    async register(input, address) {
      requireEnabled(); const email = emailInput(input); validatePassword(input?.password);
      await connectionLimit(address, 'register');
      await store.reserve(keyed('register:' + email), 5, 15 * 60000, now());
      if (!await store.register(email, await hashPassword(input.password))) throw new ApiError(409, 'An account already exists for this email. Sign in or use Forgot password.');
      return { registered: true, verificationRequired: true, message: 'Account created. You can verify your email now or return later. Verify before signing in.' };
    },
    async request(input, address) {
      requireEnabled();
      const email = emailInput(input), purpose = input?.purpose;
      if (!['setup', 'reset', 'verify'].includes(purpose)) throw new ApiError(400, 'Choose account setup, email verification or password reset.');
      await connectionLimit(address, 'email');
      await store.reserve(keyed('email:' + email), 1, 60000, now());
      const id = randomUUID(), account = await store.account(email);
      const eligible = purpose === 'setup' ? !account : purpose === 'reset' ? !!account : account?.verified === false && await passwordMatches(input?.password, account.passwordHash);
      if (eligible) {
        const code = String(randomInt(0, 1000000)).padStart(6, '0');
        await store.putChallenge({ id, email, purpose, hash: codeHash(id, code), version: account?.version || null, expires: now() + CODE_LIFETIME_MS }, now());
        try {
          const response = await fetcher('https://api.resend.com/emails', {
            method: 'POST', signal: AbortSignal.timeout(10000),
            headers: { Authorization: 'Bearer ' + config.emailAuth.apiKey, 'Content-Type': 'application/json', 'Idempotency-Key': 'courtside-account/' + id },
            body: JSON.stringify({ from: config.emailAuth.from, to: [email], subject: purpose === 'reset' ? 'Reset your Courtside password' : 'Verify your Courtside email', text: `Your Courtside ${purpose === 'reset' ? 'password reset' : 'account verification'} code is: ${code}\n\nEnter this code only at ${config.origin}. It expires in 30 minutes and works once.\nOnly verify if you created this account. If you did not request this, ignore this email.` }),
          });
          if (!response.ok) throw new Error('Email delivery failed');
        } catch {
          await store.deleteChallenge(id);
          throw new ApiError(503, 'Could not send the email. Try again later or use the access password.');
        }
      }
      return { challengeId: id, message: 'If this email is eligible, a verification code is on its way. The code lasts 30 minutes. Check your inbox and spam folder. You can request another code after one minute.' };
    },
    async complete(input, address) {
      requireEnabled();
      await connectionLimit(address, 'verify');
      const id = input?.challengeId, code = input?.code;
      const fail = () => { throw new ApiError(401, 'Invalid or expired code. Request a new code if needed.'); };
      if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id) || typeof code !== 'string' || !/^\d{6}$/.test(code)) return fail();
      const challenge = await store.challenge(id);
      if (!challenge) return fail();
      if (challenge.purpose !== 'verify') validatePassword(input?.password);
      await store.reserve(keyed('challenge:' + id), 5, CODE_LIFETIME_MS, now());
      const account = await store.complete(id, codeHash(id, code), challenge.purpose === 'verify' ? null : await hashPassword(input.password), now());
      if (!account) return fail();
      // Require a fresh login after setup/reset, so reset codes never become
      // login credentials and password managers can save the new password.
      return { message: challenge.purpose === 'verify' ? 'Email verified. Sign in with your email and password.' : 'Password saved. Sign in with your email and new password.' };
    },
    async login(input, address) {
      requireEnabled(); const email = emailInput(input);
      await connectionLimit(address, 'login');
      await store.reserve(keyed('login:' + email), 10, 15 * 60000, now());
      const account = await store.account(email);
      const matches = await passwordMatches(input?.password, account?.passwordHash || DUMMY);
      if (!account || !matches) throw new ApiError(401, 'Incorrect email or password. Sign up first if you are a new user.');
      if (account.verified === false) return { verificationRequired: true, message: 'Your account is saved. Verify your email before signing in.' };
      const sid = await store.createSession(account, now() + 8 * 60 * 60 * 1000, now());
      return { role: host(email) && input?.role !== 'viewer' ? 'operator' : 'viewer', email, sid };
    },
    async session(session) {
      return enabled && await store.session(session.sid, session.email, now());
    },
    role(session) { return host(session.email) && session.role === 'operator' ? 'operator' : 'viewer'; },
    async revoke(session) { if (enabled && session?.sid) await store.revoke(session.sid); },
  };
}
