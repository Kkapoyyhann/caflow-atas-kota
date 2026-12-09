import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuthenticatedClient, createTempDb, startTestServer } from './helpers.js';
import {
  authenticateUser,
  getUserBySessionToken,
  hashPassword,
  revokeSessionToken,
  verifyPassword,
} from '../server/services/authService.js';
import { resetDemoDatabase } from '../server/db/seed.js';

test('authService hashes and verifies passwords with scrypt, manages sessions, and survives demo reset', async () => {
  const ctx = await createTempDb({ seed: true });
  try {
    const hash = hashPassword('super-secret');
    assert.ok(hash.startsWith('scrypt$'));
    assert.equal(verifyPassword('super-secret', hash), true);
    assert.equal(verifyPassword('wrong-password', hash), false);
    // Non-hex or wrong-length stored hash must never verify as true (0-byte digest guard)
    assert.equal(verifyPassword('anything', 'scrypt$salt$disabled'), false);
    assert.equal(verifyPassword('anything', 'scrypt$salt$abcd'), false);

    const loginTime = '2026-12-03T08:00:00.000Z';
    const login = await authenticateUser(ctx.db, 'owner', 'caflow-owner', loginTime);
    assert.equal(login.user.username, 'owner');
    assert.equal(login.user.role, 'owner');

    const resolved = await getUserBySessionToken(ctx.db, login.sessionToken, '2026-12-03T10:00:00.000Z');
    assert.equal(resolved?.username, 'owner');

    await resetDemoDatabase(ctx.db);
    const afterReset = await getUserBySessionToken(ctx.db, login.sessionToken, '2026-12-03T10:05:00.000Z');
    assert.equal(afterReset?.username, 'owner');

    const expired = await getUserBySessionToken(ctx.db, login.sessionToken, '2026-12-04T10:00:00.000Z');
    assert.equal(expired, null);

    const secondLogin = await authenticateUser(ctx.db, 'kasir1', 'caflow-kasir', loginTime);
    assert.equal((await getUserBySessionToken(ctx.db, secondLogin.sessionToken, loginTime))?.role, 'cashier');
    await revokeSessionToken(ctx.db, secondLogin.sessionToken);
    assert.equal(await getUserBySessionToken(ctx.db, secondLogin.sessionToken, loginTime), null);
  } finally {
    ctx.cleanup();
  }
});

test('HTTP security: auth cookies, RBAC, anti-IDOR, anti-spoofing, headers, validators, and rate limiting', async () => {
  const ctx = await createTempDb({ seed: true });
  const srv = await startTestServer(ctx.db, {
    loginRateLimit: { maxAttempts: 3, windowMs: 60_000 },
  });

  try {
    // 1. Public health probe includes security headers and hides x-powered-by
    const healthRes = await fetch(`${srv.baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.headers.get('x-powered-by'), null);
    assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(healthRes.headers.get('x-frame-options'), 'DENY');
    assert.equal(healthRes.headers.get('referrer-policy'), 'no-referrer');
    assert.match(healthRes.headers.get('content-security-policy') ?? '', /default-src 'self'/);
    assert.equal(healthRes.headers.get('cache-control'), 'no-store');

    // Cross-origin mutating request must be blocked by CSRF Origin check (403)
    const csrfRes = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://evil.example',
      },
      body: JSON.stringify({ username: 'owner', password: 'caflow-owner' }),
    });
    assert.equal(csrfRes.status, 403);

    // 2. Unauthenticated requests to protected routes return 401
    const unauthInv = await fetch(`${srv.baseUrl}/api/inventory`);
    assert.equal(unauthInv.status, 401);
    const unauthReports = await fetch(`${srv.baseUrl}/api/reports/daily`);
    assert.equal(unauthReports.status, 401);
    const unauthReset = await fetch(`${srv.baseUrl}/api/demo/reset`, { method: 'POST' });
    assert.equal(unauthReset.status, 401);

    // 3. Login sets HttpOnly + SameSite=Lax cookie, /api/auth/me returns user
    const owner = await createAuthenticatedClient(srv.baseUrl, 'owner', 'caflow-owner');
    assert.match(owner.setCookieRaw, /HttpOnly/i);
    assert.match(owner.setCookieRaw, /SameSite=Lax/i);

    const meRes = await owner.fetch('/api/auth/me');
    assert.equal(meRes.status, 200);
    const meJson = (await meRes.json()) as { user: { username: string; role: string } };
    assert.equal(meJson.user.username, 'owner');
    assert.equal(meJson.user.role, 'owner');

    // 4. RBAC enforcement for cashier and kitchen roles
    const kasir1 = await createAuthenticatedClient(srv.baseUrl, 'kasir1', 'caflow-kasir');
    const kasir2 = await createAuthenticatedClient(srv.baseUrl, 'kasir2', 'caflow-kasir');
    const kitchen = await createAuthenticatedClient(srv.baseUrl, 'kitchen', 'caflow-kitchen');

    assert.equal((await kasir1.fetch('/api/reports/daily')).status, 403);
    assert.equal((await kasir1.fetch('/api/reports/daily/export/summary')).status, 403);
    assert.equal((await kasir1.postJson('/api/demo/reset')).status, 403);
    assert.equal((await kasir1.postJson('/api/inventory/receipts', {})).status, 403);
    assert.equal((await kasir1.postJson('/api/inventory/transfers', {})).status, 403);

    assert.equal((await kitchen.fetch('/api/reports/daily')).status, 403);
    assert.equal((await kitchen.postJson('/api/shifts/open', { openingCashIdr: 0 })).status, 403);
    assert.equal((await kitchen.postJson('/api/orders/checkout', { items: [] })).status, 403);

    // 5. Anti-spoofing + Anti-IDOR across two cashiers (kasir1 vs kasir2)
    const invJson = (await (await owner.fetch('/api/inventory')).json()) as {
      items: Array<{ id: number; code: string }>;
    };
    const beans = invJson.items.find((i) => i.code === 'ING-BEANS-01')!;
    const menuJson = (await (await owner.fetch('/api/menus')).json()) as {
      menus: Array<{ id: number; code: string }>;
    };
    const americano = menuJson.menus.find((m) => m.code === 'MNU-AMERICANO-01')!;

    // Kitchen role IS allowed to transfer operational stock
    const trfRes = await kitchen.postJson('/api/inventory/transfers', {
      ingredientId: beans.id,
      quantity: 500,
      unit: 'g',
      recordedBy: 'SPOOFED NAME',
      receivingSection: 'Barista',
      requestId: 'sec-trf-1',
    });
    assert.equal(trfRes.status, 201);
    assert.equal(trfRes.data.recordedBy, 'Dina (Barista & Kitchen)');

    // kasir1 opens shift (spoofed openedBy in body is ignored)
    const openShiftRes = await kasir1.postJson('/api/shifts/open', {
      openedBy: 'FAKE BOSS',
      openingCashIdr: 100000,
    });
    assert.equal(openShiftRes.status, 201);
    const shift = openShiftRes.data.shift as { id: number; openedBy: string };
    assert.equal(shift.openedBy, 'Budi (Kasir 1)');

    // kasir1 creates an order
    const orderRes = await kasir1.postJson('/api/orders/checkout', {
      shiftId: shift.id,
      cashierAlias: 'FAKE CASHIER',
      items: [{ menuItemId: americano.id, quantity: 1 }],
    });
    assert.equal(orderRes.status, 201);
    const order = orderRes.data.order as { id: number; cashierAlias: string };
    assert.equal(order.cashierAlias, 'Budi (Kasir 1)');

    // Anti-IDOR: kasir2 cannot view kasir1's order (404 anti-enumeration)
    const idorGetOrder = await kasir2.fetch(`/api/orders/${order.id}`);
    assert.equal(idorGetOrder.status, 404);

    // Anti-IDOR: kasir2 cannot confirm or fail kasir1's payment (404 anti-enumeration)
    const idorConfirm = await kasir2.postJson(`/api/payments/${order.id}/confirm`, {
      method: 'qris',
    });
    assert.equal(idorConfirm.status, 404);

    const idorFail = await kasir2.postJson(`/api/payments/${order.id}/fail`, {
      reason: 'cancelled',
    });
    assert.equal(idorFail.status, 404);

    // Anti-IDOR: kasir2 cannot see kasir1's pending orders
    const kasir2Pending = (await (await kasir2.fetch('/api/orders/pending')).json()) as {
      orders: Array<{ id: number }>;
    };
    assert.equal(kasir2Pending.orders.length, 0);

    // Anti-IDOR: kasir2 cannot checkout under kasir1's active shift (403)
    const idorCheckout = await kasir2.postJson('/api/orders/checkout', {
      shiftId: shift.id,
      items: [{ menuItemId: americano.id, quantity: 1 }],
    });
    assert.equal(idorCheckout.status, 403);

    // Anti-IDOR: kasir2 cannot close kasir1's shift (403)
    const idorClose = await kasir2.postJson(`/api/shifts/${shift.id}/close`, {
      actualCashIdr: 100000,
    });
    assert.equal(idorClose.status, 403);
    assert.equal(idorClose.data.code, 'SHIFT_OWNERSHIP_DENIED');

    // kasir1 completes own payment, tests one cancelled/failed order (void transparency),
    // then owner CAN override-close kasir1's shift
    const confirmOwn = await kasir1.postJson(`/api/payments/${order.id}/confirm`, {
      method: 'qris',
    });
    assert.equal(confirmOwn.status, 200);

    const voidCheckout = await kasir1.postJson('/api/orders/checkout', {
      shiftId: shift.id,
      items: [{ menuItemId: americano.id, quantity: 1 }],
    });
    assert.equal(voidCheckout.status, 201);
    const voidOrder = voidCheckout.data.order as { id: number };
    const voidFail = await kasir1.postJson(`/api/payments/${voidOrder.id}/fail`, {
      reason: 'cancelled',
    });
    assert.equal(voidFail.status, 200);

    const shiftsWithVoid = (await (await owner.fetch('/api/shifts')).json()) as {
      activeShift: { summary: { paidOrderCount: number; cancelledOrFailedOrderCount: number } };
    };
    assert.equal(shiftsWithVoid.activeShift.summary.paidOrderCount, 1);
    assert.equal(shiftsWithVoid.activeShift.summary.cancelledOrFailedOrderCount, 1);

    const dailyWithVoid = (await (await owner.fetch('/api/reports/daily')).json()) as {
      summary: { paidTransactionCount: number; cancelledOrFailedOrderCount: number };
    };
    assert.equal(dailyWithVoid.summary.paidTransactionCount, 1);
    assert.equal(dailyWithVoid.summary.cancelledOrFailedOrderCount, 1);

    const ownerClose = await owner.postJson(`/api/shifts/${shift.id}/close`, {
      actualCashIdr: 100000,
    });
    assert.equal(ownerClose.status, 200);

    // 6. Warehouse role (gudang) CAN receive & transfer stock, but CANNOT access shifts, POS, kitchen, or reports
    const gudang = await createAuthenticatedClient(srv.baseUrl, 'gudang', 'caflow-gudang');
    const gudangMe = (await (await gudang.fetch('/api/auth/me')).json()) as {
      user: { username: string; role: string };
    };
    assert.equal(gudangMe.user.role, 'warehouse');

    const gudangReceipt = await gudang.postJson('/api/inventory/receipts', {
      ingredientId: beans.id,
      quantity: 200,
      unit: 'g',
      recordedBy: 'SPOOFED',
      requestId: 'sec-gudang-rcv-1',
    });
    assert.equal(gudangReceipt.status, 201);

    const gudangTransfer = await gudang.postJson('/api/inventory/transfers', {
      ingredientId: beans.id,
      quantity: 100,
      unit: 'g',
      receivingSection: 'Barista',
      recordedBy: 'SPOOFED',
      requestId: 'sec-gudang-trf-1',
    });
    assert.equal(gudangTransfer.status, 201);

    assert.equal((await gudang.fetch('/api/shifts')).status, 403);
    assert.equal((await gudang.fetch('/api/orders/pending')).status, 403);
    assert.equal((await gudang.fetch('/api/kitchen/tickets')).status, 403);
    assert.equal((await gudang.fetch('/api/reports/daily')).status, 403);
    assert.equal((await gudang.postJson('/api/demo/reset')).status, 403);

    // 7. Strict query, cookie & body validation rejects malformed values cleanly (never 500)
    assert.equal((await owner.fetch('/api/inventory/movements?limit=abc')).status, 400);
    assert.equal((await owner.fetch('/api/inventory/movements?ingredientId=-5')).status, 400);
    assert.equal((await owner.fetch('/api/reports/daily?date=../../etc/passwd')).status, 400);
    assert.equal((await owner.fetch('/api/reports/monthly?month=2026-130')).status, 400);

    // Malformed percent-encoding in Cookie header must return 401 (never 500 URIError)
    const malformedCookieRes = await fetch(`${srv.baseUrl}/api/auth/me`, {
      headers: { Cookie: 'other=%ZZ; caflow_session=invalid' },
    });
    assert.equal(malformedCookieRes.status, 401);

    // Malformed shiftId or null item in checkout body must return 400 (never 500)
    const badShiftCheckout = await owner.postJson('/api/orders/checkout', {
      shiftId: { bad: 1 },
      items: [{ menuItemId: americano.id, quantity: 1 }],
    });
    assert.equal(badShiftCheckout.status, 400);

    const nullItemCheckout = await owner.postJson('/api/orders/checkout', {
      items: [null],
    });
    assert.equal(nullItemCheckout.status, 400);

    // 7. Logout immediately invalidates session cookie
    const logoutRes = await kasir1.postJson('/api/auth/logout');
    assert.equal(logoutRes.status, 200);
    assert.equal((await kasir1.fetch('/api/auth/me')).status, 401);

    // 8. Login rate limiter returns 429 after max failed attempts (3 in test config)
    for (let i = 0; i < 3; i += 1) {
      const badLogin = await fetch(`${srv.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'owner', password: 'wrong-password' }),
      });
      assert.equal(badLogin.status, 401);
    }
    const rateLimited = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'owner', password: 'wrong-password' }),
    });
    assert.equal(rateLimited.status, 429);
    assert.ok(rateLimited.headers.get('retry-after'));
  } finally {
    await srv.close();
    ctx.cleanup();
  }
});
