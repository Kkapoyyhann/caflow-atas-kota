import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  api,
  ApiClientError,
  type AuthUser,
  type HealthResponse,
  type ShiftItem,
  type UserRole,
} from './api/client';
import {
  IconBrandMark,
  IconCashier,
  IconInventory,
  IconKitchen,
  IconRefresh,
  IconReport,
  IconShift,
} from './components/Icons';
import { Modal } from './components/Modal';
import { LoginPage } from './pages/LoginPage';
import { InventoryPage } from './pages/InventoryPage';
import { CashierPage } from './pages/CashierPage';
import { KitchenPage } from './pages/KitchenPage';
import { ShiftPage } from './pages/ShiftPage';
import { ReportPage } from './pages/ReportPage';

type TabId = 'kasir' | 'kitchen' | 'inventori' | 'shift' | 'laporan';

const NAV_ITEMS: Array<{ id: TabId; label: string; icon: React.ReactNode; roles: UserRole[] }> = [
  { id: 'kasir', label: 'Kasir', icon: <IconCashier size={18} />, roles: ['owner', 'cashier'] },
  {
    id: 'kitchen',
    label: 'Kitchen',
    icon: <IconKitchen size={18} />,
    roles: ['owner', 'cashier', 'kitchen'],
  },
  {
    id: 'inventori',
    label: 'Inventori',
    icon: <IconInventory size={18} />,
    roles: ['owner', 'cashier', 'kitchen', 'warehouse'],
  },
  { id: 'shift', label: 'Shift', icon: <IconShift size={18} />, roles: ['owner', 'cashier'] },
  { id: 'laporan', label: 'Laporan', icon: <IconReport size={18} />, roles: ['owner'] },
];

const ROLE_LABELS: Record<UserRole, string> = {
  owner: 'Owner',
  cashier: 'Kasir',
  kitchen: 'Kitchen / Barista',
  warehouse: 'Staf Gudang',
};

function getDefaultTabForRole(role: UserRole): TabId {
  if (role === 'kitchen') return 'kitchen';
  if (role === 'cashier') return 'kasir';
  return 'inventori';
}

function getAllowedTabs(role: UserRole): TabId[] {
  return NAV_ITEMS.filter((item) => item.roles.includes(role)).map((item) => item.id);
}

function getInitialTab(role: UserRole): TabId {
  const hash = window.location.hash.replace('#', '').toLowerCase() as TabId;
  const allowed = getAllowedTabs(role);
  if (allowed.includes(hash)) {
    return hash;
  }
  return getDefaultTabForRole(role);
}

export function App() {
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [activeTab, setActiveTab] = useState<TabId>('inventori');
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [activeShift, setActiveShift] = useState<ShiftItem | null>(null);
  const [pendingOrdersCount, setPendingOrdersCount] = useState(0);
  const [activeKitchenCount, setActiveKitchenCount] = useState(0);
  const [lowStockCount, setLowStockCount] = useState(0);
  const [resetEpoch, setResetEpoch] = useState(0);
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);

  const visibleNavItems = useMemo(
    () => (currentUser ? NAV_ITEMS.filter((item) => item.roles.includes(currentUser.role)) : []),
    [currentUser],
  );

  const navigate = useCallback(
    (tab: TabId) => {
      if (currentUser && !getAllowedTabs(currentUser.role).includes(tab)) {
        return;
      }
      setActiveTab(tab);
      window.location.hash = tab;
    },
    [currentUser],
  );

  useEffect(() => {
    let active = true;
    async function checkSession() {
      try {
        const res = await api.getMe();
        if (!active) return;
        setCurrentUser(res.user);
        setActiveTab(getInitialTab(res.user.role));
      } catch {
        if (!active) return;
        setCurrentUser(null);
      } finally {
        if (active) setAuthChecking(false);
      }
    }
    void checkSession();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!currentUser) return;
    const allowed = getAllowedTabs(currentUser.role);
    const onHashChange = () => {
      const hash = window.location.hash.replace('#', '').toLowerCase() as TabId;
      if (allowed.includes(hash)) {
        setActiveTab(hash);
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [currentUser]);

  const refreshShellContext = useCallback(async () => {
    if (!currentUser) return;
    try {
      const canAccessShifts = currentUser.role === 'owner' || currentUser.role === 'cashier';
      const canAccessKitchen = currentUser.role !== 'warehouse';
      const [healthRes, invRes, kitchenRes, shiftRes, pendingRes] = await Promise.all([
        api.getHealth(),
        api.getInventory(),
        canAccessKitchen ? api.getKitchenTickets(false) : Promise.resolve(null),
        canAccessShifts ? api.getShifts() : Promise.resolve(null),
        canAccessShifts ? api.getPendingOrders() : Promise.resolve(null),
      ]);
      setHealth(healthRes);
      setLowStockCount(invRes.items.filter((i) => i.status !== 'ok').length);
      setActiveKitchenCount(kitchenRes ? kitchenRes.tickets.length : 0);
      setActiveShift(shiftRes ? shiftRes.activeShift : null);
      setPendingOrdersCount(pendingRes ? pendingRes.orders.length : 0);
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        setCurrentUser(null);
      }
    }
  }, [currentUser]);

  useEffect(() => {
    void refreshShellContext();
  }, [refreshShellContext]);

  function handleLoginSuccess(user: AuthUser) {
    setCurrentUser(user);
    const initial = getInitialTab(user.role);
    setActiveTab(initial);
    window.location.hash = initial;
  }

  async function handleLogout() {
    try {
      await api.logout();
    } catch {
      // Clear local state even if network fails
    }
    setCurrentUser(null);
    setActiveShift(null);
    setPendingOrdersCount(0);
    setActiveKitchenCount(0);
    setLowStockCount(0);
  }

  async function handleConfirmResetDemo() {
    setResetting(true);
    setResetError(null);
    try {
      await api.resetDemoData();
      setResetModalOpen(false);
      setResetEpoch((n) => n + 1);
      await refreshShellContext();
    } catch (err) {
      setResetError(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal mereset data simulasi. Pastikan server lokal sedang berjalan.',
      );
    } finally {
      setResetting(false);
    }
  }

  if (authChecking) {
    return (
      <div className="login-page">
        <div className="card" style={{ padding: '1.5rem 2rem', textAlign: 'center' }}>
          Memeriksa sesi login Caflow...
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return <LoginPage onLoginSuccess={handleLoginSuccess} />;
  }

  const canAccessShifts = currentUser.role === 'owner' || currentUser.role === 'cashier';

  return (
    <div className="app-shell">
      {/* Unified responsive rail: Left sidebar on desktop, sticky top bar on tablet/phone */}
      <aside className="app-rail" aria-label="Navigasi dan status Caflow">
        <div className="rail-brand">
          <div className="brand-lockup">
            <div className="brand-mark">
              <IconBrandMark size={20} />
            </div>
            <div className="brand-copy">
              <span className="brand-title">Caflow</span>
              <span className="brand-subtitle">Atas Kota Coffee &amp; Space</span>
              <span className="brand-location">Patemon, Gunungpati • Semarang</span>
            </div>
          </div>
          <span className="badge badge-sim">Data simulasi</span>
        </div>

        <nav className="rail-nav" aria-label="Navigasi utama Caflow">
          {visibleNavItems.map((item) => {
            const badgeCount =
              item.id === 'kasir'
                ? pendingOrdersCount
                : item.id === 'kitchen'
                  ? activeKitchenCount
                  : item.id === 'inventori'
                    ? lowStockCount
                    : 0;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`nav-link ${isActive ? 'active' : ''}`}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => navigate(item.id)}
              >
                <span className="nav-link-left">
                  <span className="nav-icon">{item.icon}</span>
                  <span>{item.label}</span>
                </span>
                {badgeCount > 0 && <span className="nav-count">{badgeCount}</span>}
              </button>
            );
          })}
        </nav>

        <div className="rail-context">
          <div className="rail-user-card">
            <div className="rail-user-info">
              <strong>{currentUser.displayName}</strong>
              <span className="rail-user-role">
                {ROLE_LABELS[currentUser.role]} · @{currentUser.username}
              </span>
            </div>
            <button type="button" className="rail-logout-btn" onClick={() => void handleLogout()}>
              Keluar
            </button>
          </div>

          {canAccessShifts &&
            (activeShift ? (
              <button
                type="button"
                className="shift-pill shift-pill-open"
                onClick={() => navigate('shift')}
              >
                <span className="status-dot dot-ok" aria-hidden="true" />
                <span className="shift-pill-text">
                  <strong>Shift Aktif</strong>
                  <span className="mono">{activeShift.shiftCode}</span>
                  <span>{activeShift.openedBy}</span>
                </span>
              </button>
            ) : (
              <button
                type="button"
                className="shift-pill shift-pill-closed"
                onClick={() => navigate('shift')}
              >
                <span className="status-dot dot-low" aria-hidden="true" />
                <span className="shift-pill-text">
                  <strong>Shift Belum Dibuka</strong>
                  <span>Klik untuk mulai shift kasir</span>
                </span>
              </button>
            ))}

          {health && (
            <div className="rail-meta">
              <span>Zona Waktu WIB</span>
              <strong className="mono">{health.todayWib}</strong>
            </div>
          )}

          {currentUser.role === 'owner' && (
            <button
              type="button"
              className="rail-reset-btn"
              onClick={() => {
                setResetError(null);
                setResetModalOpen(true);
              }}
            >
              <IconRefresh size={13} />
              <span>Reset Data Simulasi</span>
            </button>
          )}
        </div>
      </aside>

      <div className="app-body">
        <main className="main-content" key={`${currentUser.id}-${resetEpoch}`}>
          {activeTab === 'inventori' && (
            <InventoryPage
              currentUser={currentUser}
              onInventoryChanged={() => void refreshShellContext()}
            />
          )}
          {activeTab === 'kasir' && canAccessShifts && (
            <CashierPage
              currentUser={currentUser}
              activeShift={activeShift}
              onNavigate={(tab) => navigate(tab)}
              onDataChanged={() => void refreshShellContext()}
            />
          )}
          {activeTab === 'kitchen' && (
            <KitchenPage
              currentUser={currentUser}
              onNavigate={(tab) => navigate(tab)}
              onTicketsChanged={() => void refreshShellContext()}
            />
          )}
          {activeTab === 'shift' && canAccessShifts && (
            <ShiftPage
              currentUser={currentUser}
              onShiftChanged={() => void refreshShellContext()}
              onNavigate={(tab) => navigate(tab)}
            />
          )}
          {activeTab === 'laporan' && currentUser.role === 'owner' && <ReportPage />}
        </main>

        <footer className="app-footer">
          <span>Caflow — Atas Kota Coffee &amp; Space (Patemon, Gunungpati • Semarang)</span>
          <span aria-hidden="true">·</span>
          <span>Data simulasi &amp; pembayaran simulasi (localhost)</span>
        </footer>
      </div>

      <Modal
        open={resetModalOpen}
        title="Reset Data Simulasi"
        subtitle="Kembalikan seluruh data latihan ke kondisi awal demo."
        onClose={() => {
          if (!resetting) setResetModalOpen(false);
        }}
      >
        <div className="form-stack">
          <p className="muted-text" style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
            Tindakan ini akan menghapus riwayat mutasi, shift, pesanan, dan tiket dapur lokal lalu
            mengisi ulang saldo awal simulasi (termasuk{' '}
            <strong>Biji Kopi House Blend 2.000 g Gudang / 0 g Operasional</strong>).
          </p>
          {resetError && (
            <div className="alert alert-error" role="alert" style={{ marginBottom: 0 }}>
              {resetError}
            </div>
          )}
          <div style={{ display: 'flex', gap: '0.6rem', justifyContent: 'flex-end' }}>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={resetting}
              onClick={() => setResetModalOpen(false)}
            >
              Batal
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={resetting}
              onClick={() => void handleConfirmResetDemo()}
            >
              {resetting ? 'Mereset...' : 'Ya, Kembalikan ke Awal'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
