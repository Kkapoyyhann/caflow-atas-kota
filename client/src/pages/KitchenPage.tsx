import React, { useCallback, useEffect, useState } from 'react';
import { api, ApiClientError, type AuthUser, type KitchenTicket } from '../api/client';
import { IconArrowRight, IconRefresh } from '../components/Icons';

interface KitchenPageProps {
  currentUser: AuthUser;
  onNavigate: (tab: 'kasir') => void;
  onTicketsChanged?: () => void;
}

function nextActionLabel(status: KitchenTicket['status']): string | null {
  switch (status) {
    case 'waiting':
      return 'Mulai Proses (Diproses)';
    case 'preparing':
      return 'Tandai Siap Diambil';
    case 'ready':
      return 'Selesaikan Tiket';
    case 'completed':
      return null;
  }
}

function statusBadgeClass(status: KitchenTicket['status']): string {
  switch (status) {
    case 'waiting':
      return 'badge badge-low';
    case 'preparing':
      return 'badge badge-info';
    case 'ready':
      return 'badge badge-ok';
    case 'completed':
      return 'badge badge-sim';
  }
}

export function KitchenPage({ currentUser, onNavigate, onTicketsChanged }: KitchenPageProps) {
  const canAdvanceTickets = currentUser.role === 'owner' || currentUser.role === 'kitchen';
  const canOpenCashier = currentUser.role === 'owner' || currentUser.role === 'cashier';
  const [tickets, setTickets] = useState<KitchenTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const actedBy = currentUser.displayName;
  const [includeCompleted, setIncludeCompleted] = useState<boolean>(true);
  const [advancingId, setAdvancingId] = useState<number | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const loadTickets = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await api.getKitchenTickets(includeCompleted);
      setTickets(res.tickets);
    } catch (err) {
      setLoadError(
        err instanceof ApiClientError ? err.message : 'Gagal memuat antrean tiket dapur.',
      );
    } finally {
      setLoading(false);
    }
  }, [includeCompleted]);

  useEffect(() => {
    void loadTickets();
  }, [loadTickets]);

  async function handleAdvance(ticket: KitchenTicket) {
    if (!ticket.nextStatus) return;
    setAdvancingId(ticket.id);
    setActionError(null);
    try {
      await api.advanceKitchenTicket(ticket.id, actedBy, ticket.nextStatus);
      await loadTickets();
      onTicketsChanged?.();
    } catch (err) {
      setActionError(
        err instanceof ApiClientError ? err.message : 'Gagal memperbarui status tiket dapur.',
      );
    } finally {
      setAdvancingId(null);
    }
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Kitchen &amp; Bar — Antrean Pesanan Lunas</h1>
          <p>
            Hanya pesanan yang sudah lunas yang masuk ke sini. Perpindahan status tidak pernah
            memotong stok ulang.
          </p>
        </div>
        <div className="page-actions">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => void loadTickets()}
          >
            <IconRefresh size={14} />
            <span>Muat Ulang</span>
          </button>
        </div>
      </div>

      <section className="card" style={{ marginBottom: '1.1rem' }}>
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: '1rem',
            alignItems: 'flex-end',
            justifyContent: 'space-between',
          }}
        >
          <div className="form-field" style={{ minWidth: '240px', flex: '1 1 260px' }}>
            <label>Petugas Dapur / Barista (Dari Sesi Login)</label>
            <div className="actor-readonly-box">
              {actedBy} {!canAdvanceTickets ? '· Mode Pantau Saja' : ''}
            </div>
          </div>

          <label
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.45rem',
              fontWeight: 600,
              fontSize: '0.88rem',
              cursor: 'pointer',
              paddingBottom: '0.45rem',
            }}
          >
            <input
              type="checkbox"
              checked={includeCompleted}
              onChange={(e) => setIncludeCompleted(e.target.checked)}
            />
            Tampilkan tiket selesai
          </label>
        </div>
      </section>

      {actionError && (
        <div className="alert alert-error" role="alert">
          {actionError}
        </div>
      )}

      {loading && tickets.length === 0 ? (
        <div className="card" role="status" aria-label="Memuat antrean dapur">
          <div className="skeleton-stack">
            <div className="skeleton-bar" style={{ width: '40%' }} />
            <div className="skeleton-bar" style={{ width: '100%', height: '80px' }} />
          </div>
        </div>
      ) : loadError && tickets.length === 0 ? (
        <div className="card">
          <div className="state-box" role="alert">
            <h3>Gagal Memuat Antrean Dapur</h3>
            <p>{loadError}</p>
            <button type="button" className="btn btn-primary" onClick={() => void loadTickets()}>
              Coba Lagi
            </button>
          </div>
        </div>
      ) : tickets.length === 0 ? (
        <div className="card">
          <div className="state-box">
            <h3>Antrean Kitchen Masih Kosong</h3>
            <p>
              Belum ada pesanan lunas yang perlu disiapkan. Selesaikan pembayaran di halaman Kasir
              agar tiket muncul otomatis di sini.
            </p>
            {canOpenCashier && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => onNavigate('kasir')}
              >
                <span>Buka Layar Kasir</span>
                <IconArrowRight size={14} />
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="ticket-grid">
          {tickets.map((ticket) => {
            const actionText = nextActionLabel(ticket.status);
            return (
              <article className={`ticket-card status-${ticket.status}`} key={ticket.id}>
                <div className="ticket-head">
                  <div>
                    <strong className="mono">{ticket.ticketNumber}</strong>
                    <div className="muted-text mono">Struk: {ticket.receiptNumber}</div>
                  </div>
                  <span className={statusBadgeClass(ticket.status)}>{ticket.statusLabel}</span>
                </div>

                <div className="ticket-body">
                  <ul className="ticket-items">
                    {ticket.items.map((item, idx) => (
                      <li key={`${ticket.id}-${idx}`}>
                        <strong>
                          {item.quantity}× {item.menuName}
                        </strong>
                        {item.notes && (
                          <div>
                            <span className="ticket-note-chip">Catatan: {item.notes}</span>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>

                  <div className="ticket-timeline">
                    <div>Masuk: {ticket.transitions.waitingAtWib}</div>
                    {ticket.transitions.preparingAtWib && (
                      <div>
                        Diproses: {ticket.transitions.preparingAtWib} (
                        {ticket.transitions.preparingBy})
                      </div>
                    )}
                    {ticket.transitions.readyAtWib && (
                      <div>
                        Siap: {ticket.transitions.readyAtWib} ({ticket.transitions.readyBy})
                      </div>
                    )}
                    {ticket.transitions.completedAtWib && (
                      <div>
                        Selesai: {ticket.transitions.completedAtWib} (
                        {ticket.transitions.completedBy})
                      </div>
                    )}
                  </div>

                  {actionText && canAdvanceTickets && (
                    <button
                      type="button"
                      className="btn btn-primary btn-block"
                      style={{ marginTop: 'auto' }}
                      disabled={advancingId === ticket.id}
                      onClick={() => void handleAdvance(ticket)}
                    >
                      {advancingId === ticket.id ? 'Memperbarui...' : actionText}
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
