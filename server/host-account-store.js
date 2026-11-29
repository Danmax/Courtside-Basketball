import { randomUUID } from 'node:crypto';
import { ApiError } from './state.js';

// Additive auth tables. Existing game and tournament tables are untouched.
export const HOST_ACCOUNT_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS courtside_host_accounts (
    email VARCHAR(254) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin PRIMARY KEY,
    password_hash VARCHAR(256) NOT NULL, version CHAR(36) NOT NULL
  ) ENGINE=InnoDB`,
  `CREATE TABLE IF NOT EXISTS courtside_host_challenges (
    id CHAR(36) PRIMARY KEY, email VARCHAR(254) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    purpose VARCHAR(8) NOT NULL, code_hash CHAR(64) NOT NULL,
    account_version CHAR(36) NULL, expires_ms BIGINT UNSIGNED NOT NULL,
    attempts TINYINT UNSIGNED NOT NULL DEFAULT 0, INDEX (email), INDEX (expires_ms)
  ) ENGINE=InnoDB`,
  `CREATE TABLE IF NOT EXISTS courtside_host_sessions (
    id CHAR(36) PRIMARY KEY, email VARCHAR(254) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    account_version CHAR(36) NOT NULL, expires_ms BIGINT UNSIGNED NOT NULL,
    INDEX (email), INDEX (expires_ms)
  ) ENGINE=InnoDB`,
  `CREATE TABLE IF NOT EXISTS courtside_host_limits (
    bucket_key CHAR(64) PRIMARY KEY, attempts INT UNSIGNED NOT NULL,
    reset_ms BIGINT UNSIGNED NOT NULL, INDEX (reset_ms)
  ) ENGINE=InnoDB`,
];

export function createHostAccountStore(pool) {
  async function transaction(fn) {
    const connection = await pool.getConnection();
    try { await connection.beginTransaction(); const result = await fn(connection); await connection.commit(); return result; }
    catch (error) { await connection.rollback(); throw error; }
    finally { connection.release(); }
  }
  return {
    async initialize() { for (const sql of HOST_ACCOUNT_SCHEMA) await pool.execute(sql); },
    async reserve(key, maximum, duration, now) {
      const count = await transaction(async db => {
        await db.execute('INSERT INTO courtside_host_limits (bucket_key, attempts, reset_ms) VALUES (?, 1, ?) ON DUPLICATE KEY UPDATE attempts = IF(reset_ms <= ?, 1, attempts + 1), reset_ms = IF(reset_ms <= ?, ?, reset_ms)', [key, now + duration, now, now, now + duration]);
        const [rows] = await db.execute('SELECT attempts FROM courtside_host_limits WHERE bucket_key = ?', [key]);
        return Number(rows[0].attempts);
      });
      await pool.execute('DELETE FROM courtside_host_limits WHERE reset_ms <= ? LIMIT 100', [now]);
      if (count > maximum) throw new ApiError(429, 'Too many attempts. Try again later.');
    },
    async account(email) {
      const [rows] = await pool.execute('SELECT email, password_hash AS passwordHash, version FROM courtside_host_accounts WHERE email = ?', [email]);
      return rows[0] || null;
    },
    async putChallenge(challenge, now) {
      await transaction(async db => {
        await db.execute('DELETE FROM courtside_host_challenges WHERE expires_ms <= ? LIMIT 100', [now]);
        await db.execute('DELETE FROM courtside_host_challenges WHERE email = ?', [challenge.email]);
        await db.execute('INSERT INTO courtside_host_challenges (id, email, purpose, code_hash, account_version, expires_ms) VALUES (?, ?, ?, ?, ?, ?)', [challenge.id, challenge.email, challenge.purpose, challenge.hash, challenge.version, challenge.expires]);
      });
    },
    async deleteChallenge(id) { await pool.execute('DELETE FROM courtside_host_challenges WHERE id = ?', [id]); },
    async challenge(id) {
      const [rows] = await pool.execute('SELECT email FROM courtside_host_challenges WHERE id = ?', [id]);
      return rows[0] || null;
    },
    async complete(id, hash, passwordHash, now) {
      return transaction(async db => {
        const [rows] = await db.execute('SELECT * FROM courtside_host_challenges WHERE id = ? FOR UPDATE', [id]);
        const c = rows[0];
        if (!c) return null;
        if (Number(c.expires_ms) <= now || c.attempts >= 5) { await db.execute('DELETE FROM courtside_host_challenges WHERE id = ?', [id]); return null; }
        if (c.code_hash !== hash) {
          if (c.attempts >= 4) await db.execute('DELETE FROM courtside_host_challenges WHERE id = ?', [id]);
          else await db.execute('UPDATE courtside_host_challenges SET attempts = attempts + 1 WHERE id = ?', [id]);
          return null;
        }
        const version = randomUUID(); let result;
        if (c.purpose === 'setup') {
          [result] = await db.execute('INSERT IGNORE INTO courtside_host_accounts (email, password_hash, version) VALUES (?, ?, ?)', [c.email, passwordHash, version]);
        } else if (c.purpose === 'reset') {
          [result] = await db.execute('UPDATE courtside_host_accounts SET password_hash = ?, version = ? WHERE email = ? AND version = ?', [passwordHash, version, c.email, c.account_version]);
        }
        await db.execute('DELETE FROM courtside_host_challenges WHERE email = ?', [c.email]);
        return result?.affectedRows === 1 ? { email: c.email, version } : null;
      });
    },
    async createSession(account, expires, now) {
      const id = randomUUID();
      await pool.execute('DELETE FROM courtside_host_sessions WHERE expires_ms <= ? LIMIT 100', [now]);
      const [result] = await pool.execute('INSERT INTO courtside_host_sessions (id, email, account_version, expires_ms) SELECT ?, email, version, ? FROM courtside_host_accounts WHERE email = ? AND version = ?', [id, expires, account.email, account.version]);
      if (result.affectedRows !== 1) throw new ApiError(401, 'The account changed. Sign in again.');
      return id;
    },
    async session(id, email, now) {
      const [rows] = await pool.execute('SELECT s.id FROM courtside_host_sessions s JOIN courtside_host_accounts a ON a.email = s.email AND a.version = s.account_version WHERE s.id = ? AND s.email = ? AND s.expires_ms > ?', [id, email, now]);
      return rows.length === 1;
    },
    async revoke(id) { await pool.execute('DELETE FROM courtside_host_sessions WHERE id = ?', [id]); },
  };
}
