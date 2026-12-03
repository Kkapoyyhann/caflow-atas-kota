import test from 'node:test';
import assert from 'node:assert/strict';
import { createTempDb } from './helpers.js';
import {
  authenticateUser,
  getUserBySessionToken,
  hashPassword,
  revokeSessionToken,
  verifyPassword,
} from '../server/services/authService.js';
import { resetDemoDatabase } from '../server/db/seed.js';

test('authService hashes and verifies passwords with scrypt, manages sessions, and survives demo reset', () => {
  const ctx = createTempDb({ seed: true });
  try {
    const hash = hashPassword('super-secret');
    assert.ok(hash.startsWith('scrypt$'));
    assert.equal(verifyPassword('super-secret', hash), true);
    assert.equal(verifyPassword('wrong-password', hash), false);

    // Login with seeded owner account
    const loginTime = '2026-12-03T08:00:00.000Z';
    const login = authenticateUser(ctx.db, 'owner', 'caflow-owner', loginTime);
    assert.equal(login.user.username, 'owner');
    assert.equal(login.user.role, 'owner');

    // Valid session resolves user
    const resolved = getUserBySessionToken(ctx.db, login.sessionToken, '2026-12-03T10:00:00.000Z');
    assert.equal(resolved?.username, 'owner');

    // Demo reset must preserve users and active owner session
    resetDemoDatabase(ctx.db);
    const afterReset = getUserBySessionToken(ctx.db, login.sessionToken, '2026-12-03T10:05:00.000Z');
    assert.equal(afterReset?.username, 'owner');

    // Expired session returns null and is pruned
    const expired = getUserBySessionToken(ctx.db, login.sessionToken, '2026-12-04T10:00:00.000Z');
    assert.equal(expired, null);

    // Fresh login + explicit logout revokes session immediately
    const secondLogin = authenticateUser(ctx.db, 'kasir1', 'caflow-kasir', loginTime);
    assert.equal(getUserBySessionToken(ctx.db, secondLogin.sessionToken, loginTime)?.role, 'cashier');
    revokeSessionToken(ctx.db, secondLogin.sessionToken);
    assert.equal(getUserBySessionToken(ctx.db, secondLogin.sessionToken, loginTime), null);
  } finally {
    ctx.cleanup();
  }
});
