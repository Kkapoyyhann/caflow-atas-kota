import crypto from 'node:crypto';
import type { DbExecutor } from '../db/connection.js';
import { AppError } from '../utils/errors.js';
import { getNowUtcIso } from '../utils/time.js';

export type UserRole = 'owner' | 'cashier' | 'kitchen' | 'warehouse';

export interface AuthenticatedUser {
  id: number;
  username: string;
  displayName: string;
  role: UserRole;
}

export interface DemoUserSeed {
  username: string;
  password: string;
  displayName: string;
  role: UserRole;
}

export const SESSION_TTL_SECONDS = 12 * 60 * 60; // 12 hours

const SCRYPT_KEY_LENGTH = 64;
const SCRYPT_SALT_BYTES = 16;

export const DEMO_USERS: ReadonlyArray<DemoUserSeed> = [
  {
    username: 'owner',
    password: 'caflow-owner',
    displayName: 'Rina (Owner)',
    role: 'owner',
  },
  {
    username: 'kasir1',
    password: 'caflow-kasir',
    displayName: 'Budi (Kasir 1)',
    role: 'cashier',
  },
  {
    username: 'kasir2',
    password: 'caflow-kasir',
    displayName: 'Sari (Kasir 2)',
    role: 'cashier',
  },
  {
    username: 'kitchen',
    password: 'caflow-kitchen',
    displayName: 'Dina (Barista & Kitchen)',
    role: 'kitchen',
  },
  {
    username: 'gudang',
    password: 'caflow-gudang',
    displayName: 'Dimas (Staf Gudang)',
    role: 'warehouse',
  },
];

/**
 * Hashes a plaintext password using Node's built-in scrypt KDF with a random 16-byte salt.
 */
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(SCRYPT_SALT_BYTES).toString('hex');
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEY_LENGTH).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

/**
 * Verifies a plaintext password against a stored scrypt hash using constant-time comparison.
 */
export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex || !/^[0-9a-f]+$/i.test(expectedHex) || expectedHex.length !== SCRYPT_KEY_LENGTH * 2) {
    return false;
  }

  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (expectedBuf.length !== SCRYPT_KEY_LENGTH) {
    return false;
  }
  const actualBuf = crypto.scryptSync(password, salt, SCRYPT_KEY_LENGTH);
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

/**
 * Hashes a raw session cookie token with SHA-256 so raw tokens are never stored in SQLite.
 */
export function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

/**
 * Idempotently seeds the demo user accounts for local evaluation and automated tests.
 */
export async function seedDemoUsers(db: DbExecutor, nowUtc = getNowUtcIso()): Promise<number> {
  let seededCount = 0;
  for (const account of DEMO_USERS) {
    const res = await db.run(
      `
      INSERT OR IGNORE INTO users (username, display_name, role, password_hash, is_active, created_at)
      VALUES (?, ?, ?, ?, 1, ?)
      `,
      account.username,
      account.displayName,
      account.role,
      hashPassword(account.password),
      nowUtc,
    );
    if (res.changes > 0) {
      seededCount += 1;
    }
  }
  return seededCount;
}

interface RawUserRow {
  id: number;
  username: string;
  displayName: string;
  role: UserRole;
  passwordHash: string;
  isActive: number;
}

/**
 * Authenticates a user by username and password, creating a new persisted session.
 */
export async function authenticateUser(
  db: DbExecutor,
  rawUsername: unknown,
  rawPassword: unknown,
  nowUtc = getNowUtcIso(),
): Promise<{ user: AuthenticatedUser; sessionToken: string; expiresAtUtc: string }> {
  const username = typeof rawUsername === 'string' ? rawUsername.trim().toLowerCase() : '';
  const password = typeof rawPassword === 'string' ? rawPassword : '';

  if (!username || !password) {
    throw new AppError(400, 'Username dan password wajib diisi.', 'VALIDATION_ERROR', {
      ...(!username ? { username: 'Isi username akun.' } : {}),
      ...(!password ? { password: 'Isi password akun.' } : {}),
    });
  }

  const row = await db.get<RawUserRow>(
    `
    SELECT
      id,
      username,
      display_name AS displayName,
      role,
      password_hash AS passwordHash,
      is_active AS isActive
    FROM users
    WHERE LOWER(username) = ?
    LIMIT 1
    `,
    username,
  );

  if (!row || row.isActive !== 1 || !verifyPassword(password, row.passwordHash)) {
    throw new AppError(401, 'Username atau password salah.', 'INVALID_CREDENTIALS');
  }

  // Prune expired sessions opportunistically during login.
  await db.run('DELETE FROM sessions WHERE expires_at <= ?', nowUtc);

  const sessionToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashSessionToken(sessionToken);
  const expiresAtUtc = new Date(Date.parse(nowUtc) + SESSION_TTL_SECONDS * 1000).toISOString();

  await db.run(
    `
    INSERT INTO sessions (token_hash, user_id, expires_at, created_at)
    VALUES (?, ?, ?, ?)
    `,
    tokenHash,
    row.id,
    expiresAtUtc,
    nowUtc,
  );

  return {
    user: {
      id: row.id,
      username: row.username,
      displayName: row.displayName,
      role: row.role,
    },
    sessionToken,
    expiresAtUtc,
  };
}

/**
 * Resolves an active, non-expired user from a raw session cookie token.
 */
export async function getUserBySessionToken(
  db: DbExecutor,
  rawToken: string,
  nowUtc = getNowUtcIso(),
): Promise<AuthenticatedUser | null> {
  if (!rawToken || rawToken.length < 16) {
    return null;
  }

  const tokenHash = hashSessionToken(rawToken);
  const row = await db.get<{
    id: number;
    username: string;
    displayName: string;
    role: UserRole;
    isActive: number;
    expiresAt: string;
  }>(
    `
    SELECT
      u.id,
      u.username,
      u.display_name AS displayName,
      u.role,
      u.is_active AS isActive,
      s.expires_at AS expiresAt
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ?
    LIMIT 1
    `,
    tokenHash,
  );

  if (!row) {
    return null;
  }

  if (row.isActive !== 1 || row.expiresAt <= nowUtc) {
    await db.run('DELETE FROM sessions WHERE token_hash = ?', tokenHash);
    return null;
  }

  return {
    id: row.id,
    username: row.username,
    displayName: row.displayName,
    role: row.role,
  };
}

/**
 * Immediately revokes a persisted session token on logout.
 */
export async function revokeSessionToken(
  db: DbExecutor,
  rawToken: string | undefined,
): Promise<void> {
  if (!rawToken) {
    return;
  }
  const tokenHash = hashSessionToken(rawToken);
  await db.run('DELETE FROM sessions WHERE token_hash = ?', tokenHash);
}
