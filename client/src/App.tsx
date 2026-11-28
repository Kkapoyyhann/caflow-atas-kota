import React, { useCallback, useEffect, useState } from 'react';
import { api, type HealthResponse, type ShiftItem } from './api/client';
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
import { InventoryPage } from './pages/InventoryPage';
import { CashierPage } from './pages/CashierPage';
import { KitchenPage } from './pages/KitchenPage';
import { ShiftPage } from './pages/ShiftPage';
import { ReportPage } from './pages/ReportPage';

type TabId = 'kasir' | 'kitchen' | 'inventori' | 'shift' | 'laporan';

const NAV_ITEMS: Array<{ id: TabId; label: string; icon: React.ReactNode }> = [
  { id: 'kasir', label: 'Kasir', icon: <IconCashier size={18} /> },
  { id: 'kitchen', label: 'Kitchen', icon: <IconKitchen size={18} /> },
  { id: 'inventori', label: 'Inventori', icon: <IconInventory size={18} /> },
  { id: 'shift', label: 'Shift', icon: <IconShift size={18} /> },
  { id: 'laporan', label: 'Laporan', icon: <IconReport size={18} /> },
];

function getInitialTab(): TabId {
  const hash = window.location.hash.replace('#', '').toLowerCase();
  if (NAV_ITEMS.some((item) => item.id === hash)) {
    return hash as TabId;
  }
  return 'inventori';
}

export function App() {
  const [activeTab, setActiveTab] = useState<TabId>(getInitialTab);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [activeShift, setActiveShift] = useState<ShiftItem | null>(null);
  const [pendingOrdersCount, setPendingOrdersCount] = useState(0);
  const [activeKitchenCount, setActiveKitchenCount] = useState(0);
  const [lowStockCount, setLowStockCount] = useState(0);
  const [resetEpoch, setResetEpoch] = useState(0);
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);

  const navigate = useCallback((tab: TabId) => {
    setActiveTab(tab);
    window.location.hash = tab;
  }, []);

  useEffect(() => {
    const onHashChange = () => {
      const hash = window.location.hash.replace('#', '').toLowerCase();
      if (NAV_ITEMS.some((item) => item.id === hash)) {
        setActiveTab(hash as TabId);
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const refreshShellContext = useCallback(async () => {
    try {
      const [healthRes, shiftRes, pendingRes, kitchenRes, invRes] = await Promise.all([
        api.getHealth(),
        api.getShifts(),
        api.getPendingOrders(),
        api.getKitchenTickets(false),
        api.getInventory(),
      ]);
      setHealth(healthRes);
      setActiveShift(shiftRes.activeShift);
      setPendingOrdersCount(pendingRes.orders.length);
      setActiveKitchenCount(kitchenRes.tickets.length);
      setLowStockCount(invRes.items.filter((i) => i.status !== 'ok').length);
    } catch {
      // Individual pages show detailed retry UI when offline.
    }
  }, []);

  useEffect(() => {
    void refreshShellContext();
  }, [refreshShellContext]);

  async function handleConfirmResetDemo() {
    setResetting(true);
    setResetError(null);
    try {
      await api.resetDemoData();
      setResetModalOpen(false);
      setResetEpoch((n) => n + 1);
      await refreshShellContext();
    } catch {
      setResetError('Gagal mereset data simulasi. Pastikan server lokal sedang berjalan.');
    } finally {
      setResetting(false);
    }
  }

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
          {NAV_ITEMS.map((item) => {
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
          {activeShift ? (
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
          )}

          {health && (
            <div className="rail-meta">
              <span>Zona Waktu WIB</span>
              <strong className="mono">{health.todayWib}</strong>
            </div>
          )}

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
        </div>
      </aside>

      <div className="app-body">
        <main className="main-content" key={resetEpoch}>
          {activeTab === 'inventori' && (
            <InventoryPage onInventoryChanged={() => void refreshShellContext()} />
          )}
          {activeTab === 'kasir' && (
            <CashierPage
              activeShift={activeShift}
              onNavigate={(tab) => navigate(tab)}
              onDataChanged={() => void refreshShellContext()}
            />
          )}
          {activeTab === 'kitchen' && (
            <KitchenPage
              onNavigate={(tab) => navigate(tab)}
              onTicketsChanged={() => void refreshShellContext()}
            />
          )}
          {activeTab === 'shift' && (
            <ShiftPage
              onShiftChanged={() => void refreshShellContext()}
              onNavigate={(tab) => navigate(tab)}
            />
          )}
          {activeTab === 'laporan' && <ReportPage />}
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
