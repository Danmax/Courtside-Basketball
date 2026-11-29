import { normalizeEmail, validEmail } from './email-auth.js';

export function serverConfig(env = process.env) {
  env = { DB_NAME: 'u130206374_courtside', DB_USER: 'u130206374_courtsideAdmin', APP_ORIGIN: 'https://courtside.frowear.com', NODE_ENV: 'production', ...env };
  for (const key of ['DB_NAME', 'DB_USER', 'DB_PASSWORD', 'COURTSIDE_ADMIN_PASSWORD', 'APP_ORIGIN']) if (!env[key]) throw new Error(`Missing server environment setting: ${key}`);
  if (env.COURTSIDE_ADMIN_PASSWORD.length < 16) throw new Error('COURTSIDE_ADMIN_PASSWORD must contain at least 16 characters.');
  const origin = new URL(env.APP_ORIGIN).origin, production = env.NODE_ENV === 'production';
  if (production && !origin.startsWith('https://')) throw new Error('APP_ORIGIN must use HTTPS in production.');
  const host = env.DB_HOST || '127.0.0.1', local = ['127.0.0.1', 'localhost', '::1'].includes(host);
  const ssl = env.DB_SSL === 'true' || !local;
  const port = Number(env.PORT || 3000), dbPort = Number(env.DB_PORT || 3306);
  if (![port, dbPort].every(n => Number.isInteger(n) && n > 0 && n <= 65535)) throw new Error('Invalid server/database port.');
  let emailAuth = null;
  if ([env.RESEND_API_KEY, env.RESEND_FROM_EMAIL, env.COURTSIDE_HOST_EMAILS].some(Boolean)) {
    if (![env.RESEND_API_KEY, env.RESEND_FROM_EMAIL, env.COURTSIDE_HOST_EMAILS].every(Boolean)) throw new Error('Email login requires RESEND_API_KEY, RESEND_FROM_EMAIL and COURTSIDE_HOST_EMAILS.');
    const hosts = [...new Set(env.COURTSIDE_HOST_EMAILS.split(',').map(normalizeEmail))];
    const sender = env.RESEND_FROM_EMAIL.trim(), address = sender.match(/<([^<>]+)>$/)?.[1] || sender;
    if (hosts.length > 100 || !hosts.every(validEmail) || /[\r\n]/.test(sender) || !validEmail(address)) throw new Error('Invalid host email list or Resend sender address.');
    emailAuth = { hosts, from: sender, apiKey: env.RESEND_API_KEY };
  }
  return { origin, production, port, adminPassword: env.COURTSIDE_ADMIN_PASSWORD, emailAuth, database: {
    host, port: dbPort, database: env.DB_NAME, user: env.DB_USER, password: env.DB_PASSWORD,
    ssl: ssl ? { rejectUnauthorized: true, ...(env.DB_SSL_CA ? { ca: env.DB_SSL_CA.replaceAll('\\n', '\n') } : {}) } : undefined,
    connectionLimit: 5, waitForConnections: true, queueLimit: 20, connectTimeout: 10000,
    charset: 'utf8mb4', timezone: 'Z', supportBigNumbers: true, bigNumberStrings: true,
    multipleStatements: false,
  } };
}
