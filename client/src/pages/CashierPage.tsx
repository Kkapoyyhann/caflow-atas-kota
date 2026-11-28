import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  api,
  ApiClientError,
  type MenuCatalogItem,
  type OrderDetail,
  type PaymentMethod,
  type ShiftItem,
} from '../api/client';
import { IconArrowRight, IconRefresh } from '../components/Icons';
import { Modal } from '../components/Modal';
import { formatIdr, formatQuantity } from '../utils/format';

interface CartEntry {
  menu: MenuCatalogItem;
  quantity: number;
  notes: string;
}

interface CashierPageProps {
  activeShift: ShiftItem | null;
  onNavigate: (tab: 'shift' | 'kitchen' | 'inventori') => void;
  onDataChanged: () => void;
}

export function CashierPage({ activeShift, onNavigate, onDataChanged }: CashierPageProps) {
  const [menus, setMenus] = useState<MenuCatalogItem[]>([]);
  const [pendingOrders, setPendingOrders] = useState<OrderDetail[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<string>('Semua');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const [cashierAlias, setCashierAlias] = useState<string>('Kasir - Nadia');
  const [cart, setCart] = useState<CartEntry[]>([]);
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);

  // Payment modal state
  const [activeOrder, setActiveOrder] = useState<OrderDetail | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [cashReceivedInput, setCashReceivedInput] = useState<string>('');
  const [paymentSubmitting, setPaymentSubmitting] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [paymentFieldErrors, setPaymentFieldErrors] = useState<Record<string, string>>({});
  const [lastCompletedOrder, setLastCompletedOrder] = useState<OrderDetail | null>(null);

  const loadCashierData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [menuRes, pendingRes] = await Promise.all([api.getMenus(), api.getPendingOrders()]);
      setMenus(menuRes.menus);
      setPendingOrders(pendingRes.orders);
    } catch (err) {
      setLoadError(
        err instanceof ApiClientError ? err.message : 'Gagal memuat katalog menu kasir.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCashierData();
  }, [loadCashierData]);

  useEffect(() => {
    if (activeShift?.openedBy) {
      setCashierAlias(activeShift.openedBy);
    }
  }, [activeShift?.openedBy]);

  const categories = useMemo(() => {
    const unique = Array.from(new Set(menus.map((m) => m.category)));
    return ['Semua', ...unique];
  }, [menus]);

  const visibleMenus = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return menus.filter((m) => {
      const matchCat = selectedCategory === 'Semua' || m.category === selectedCategory;
      const matchQuery =
        query === '' ||
        m.name.toLowerCase().includes(query) ||
        m.code.toLowerCase().includes(query) ||
        m.category.toLowerCase().includes(query);
      return matchCat && matchQuery;
    });
  }, [menus, selectedCategory, searchQuery]);

  const cartTotal = useMemo(
    () => cart.reduce((sum, entry) => sum + entry.menu.priceIdr * entry.quantity, 0),
    [cart],
  );

  function addToCart(menu: MenuCatalogItem) {
    setCheckoutError(null);
    setCart((prev) => {
      const idx = prev.findIndex((entry) => entry.menu.id === menu.id);
      if (idx === -1) {
        return [...prev, { menu, quantity: 1, notes: '' }];
      }
      return prev.map((entry, i) =>
        i === idx ? { ...entry, quantity: entry.quantity + 1 } : entry,
      );
    });
  }

  function updateCartQuantity(menuId: number, delta: number) {
    setCheckoutError(null);
    setCart((prev) =>
      prev
        .map((entry) =>
          entry.menu.id === menuId ? { ...entry, quantity: entry.quantity + delta } : entry,
        )
        .filter((entry) => entry.quantity > 0),
    );
  }

  function updateCartNotes(menuId: number, notes: string) {
    setCart((prev) =>
      prev.map((entry) => (entry.menu.id === menuId ? { ...entry, notes } : entry)),
    );
  }

  function openPaymentDialog(order: OrderDetail) {
    setActiveOrder(order);
    setPaymentMethod('cash');
    setCashReceivedInput(String(order.totalIdr));
    setPaymentError(null);
    setPaymentFieldErrors({});
  }

  async function handleCheckout() {
    if (!activeShift) {
      setCheckoutError('Buka shift kasir terlebih dahulu sebelum melakukan checkout.');
      return;
    }
    if (cart.length === 0) {
      setCheckoutError('Tambahkan minimal satu menu ke keranjang.');
      return;
    }

    setCheckoutLoading(true);
    setCheckoutError(null);
    try {
      const res = await api.checkout({
        shiftId: activeShift.id,
        cashierAlias,
        items: cart.map((entry) => ({
          menuItemId: entry.menu.id,
          quantity: entry.quantity,
          notes: entry.notes || undefined,
        })),
      });
      setCart([]);
      setLastCompletedOrder(null);
      openPaymentDialog(res.order);
      await loadCashierData();
      onDataChanged();
    } catch (err) {
      setCheckoutError(
        err instanceof ApiClientError ? err.message : 'Checkout gagal. Silakan coba lagi.',
      );
    } finally {
      setCheckoutLoading(false);
    }
  }

  async function handleConfirmPayment(event: React.FormEvent) {
    event.preventDefault();
    if (!activeOrder) return;

    setPaymentSubmitting(true);
    setPaymentError(null);
    setPaymentFieldErrors({});

    try {
      const cashReceivedIdr =
        paymentMethod === 'cash' ? Number(cashReceivedInput.trim()) : undefined;
      const res = await api.confirmPayment(activeOrder.id, {
        method: paymentMethod,
        cashReceivedIdr,
      });
      setLastCompletedOrder(res.order);
      setActiveOrder(null);
      await loadCashierData();
      onDataChanged();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setPaymentError(err.message);
        setPaymentFieldErrors(err.fieldErrors);
      } else {
        setPaymentError('Konfirmasi pembayaran gagal. Coba ulangi beberapa saat lagi.');
      }
    } finally {
      setPaymentSubmitting(false);
    }
  }

  async function handleFailPayment(reason: 'failed' | 'expired' | 'cancelled') {
    if (!activeOrder) return;
    setPaymentSubmitting(true);
    setPaymentError(null);
    try {
      await api.failPayment(activeOrder.id, reason);
      setActiveOrder(null);
      await loadCashierData();
      onDataChanged();
    } catch (err) {
      setPaymentError(
        err instanceof ApiClientError ? err.message : 'Gagal melepaskan reservasi pesanan.',
      );
    } finally {
      setPaymentSubmitting(false);
    }
  }

  const parsedCashInput = Number(cashReceivedInput);
  const cashChangePreview =
    activeOrder && paymentMethod === 'cash' && Number.isFinite(parsedCashInput)
      ? parsedCashInput - activeOrder.totalIdr
      : null;

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Kasir — Pesanan &amp; Pembayaran Simulasi</h1>
          <p>
            Pilih menu dari katalog server, reservasi stok operasional saat checkout, lalu
            selesaikan pembayaran simulasi.
          </p>
        </div>
        <div className="page-actions">
          <span className="badge badge-sim">Pembayaran Simulasi</span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => void loadCashierData()}
          >
            <IconRefresh size={14} />
            <span>Muat Ulang</span>
          </button>
        </div>
      </div>

      {!activeShift && (
        <div className="alert alert-warning" role="alert">
          <strong>Shift kasir belum dibuka.</strong> Anda perlu membuka shift sebelum membuat
          pesanan baru.{' '}
          <button
            type="button"
            className="btn btn-primary btn-sm"
            style={{ marginLeft: '0.5rem' }}
            onClick={() => onNavigate('shift')}
          >
            <span>Buka Shift Sekarang</span>
            <IconArrowRight size={14} />
          </button>
        </div>
      )}

      {lastCompletedOrder && (
        <div className="alert alert-success" role="status" aria-live="polite">
          <strong>
            Pembayaran lunas ({lastCompletedOrder.receiptNumber}) —{' '}
            {formatIdr(lastCompletedOrder.totalIdr)}
          </strong>
          <div>
            Metode:{' '}
            {lastCompletedOrder.payment.method === 'cash'
              ? `Tunai (Diterima ${formatIdr(lastCompletedOrder.payment.cashReceivedIdr ?? 0)}, Kembalian ${formatIdr(lastCompletedOrder.payment.changeIdr ?? 0)})`
              : lastCompletedOrder.payment.method === 'transfer'
                ? 'Transfer (Simulasi)'
                : 'QRIS (Simulasi)'}
            {lastCompletedOrder.kitchenTicket && (
              <>
                {' '}
                | Tiket dapur:{' '}
                <strong className="mono">{lastCompletedOrder.kitchenTicket.ticketNumber}</strong>
              </>
            )}
          </div>
          <div style={{ marginTop: '0.45rem' }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onNavigate('kitchen')}
            >
              <span>Lihat Antrean Kitchen</span>
              <IconArrowRight size={14} />
            </button>
          </div>
        </div>
      )}

      {/* Reopen pending payments even after browser refresh */}
      {pendingOrders.length > 0 && (
        <section className="card" style={{ marginBottom: '1.1rem' }} aria-labelledby="pending-heading">
          <div className="card-header">
            <div>
              <h2 id="pending-heading">Pembayaran Menunggu ({pendingOrders.length})</h2>
              <p className="muted-text">
                Stok operasional sedang direservasi. Anda dapat membuka kembali dialog pembayaran
                meski halaman sempat dimuat ulang.
              </p>
            </div>
          </div>
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>No. Struk</th>
                  <th>Waktu Checkout (WIB)</th>
                  <th>Ringkasan Item</th>
                  <th className="num">Total</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {pendingOrders.map((order) => (
                  <tr key={order.id}>
                    <td className="mono">{order.receiptNumber}</td>
                    <td>{order.createdAtWib}</td>
                    <td>
                      {order.items.map((it) => `${it.menuName} ×${it.quantity}`).join(', ')}
                    </td>
                    <td className="num">
                      <strong>{formatIdr(order.totalIdr)}</strong>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => openPaymentDialog(order)}
                      >
                        Lanjutkan Pembayaran
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {loading && menus.length === 0 ? (
        <div className="card" role="status" aria-label="Memuat katalog menu">
          <div className="skeleton-stack">
            <div className="skeleton-bar" style={{ width: '35%' }} />
            <div className="skeleton-bar" style={{ width: '100%', height: '90px' }} />
          </div>
        </div>
      ) : loadError && menus.length === 0 ? (
        <div className="card">
          <div className="state-box" role="alert">
            <h3>Gagal Memuat Katalog Menu</h3>
            <p>{loadError}</p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void loadCashierData()}
            >
              Coba Lagi
            </button>
          </div>
        </div>
      ) : (
        <div className="grid-two">
          {/* Menu Catalog */}
          <section className="card" aria-labelledby="menu-catalog-heading">
            <div className="card-header">
              <div>
                <h2 id="menu-catalog-heading">Daftar Menu ({visibleMenus.length})</h2>
                <p className="muted-text">
                  Harga &amp; resep diambil dari server. Porsi tersedia mengikuti stok operasional
                  bersih.
                </p>
              </div>
              <div className="form-field" style={{ minWidth: '210px', flex: '0 1 240px' }}>
                <label htmlFor="cashier-search" className="sr-only">
                  Cari menu atau kode
                </label>
                <input
                  id="cashier-search"
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari menu atau kode..."
                />
              </div>
            </div>

            <div className="segmented" role="group" aria-label="Filter kategori menu" style={{ marginBottom: '0.95rem' }}>
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  className={selectedCategory === cat ? 'active' : ''}
                  onClick={() => setSelectedCategory(cat)}
                >
                  {cat}
                </button>
              ))}
            </div>

            {visibleMenus.length === 0 ? (
              <div className="state-box">
                <h3>Menu Tidak Ditemukan</h3>
                <p>
                  Tidak ada menu yang cocok dengan pencarian <strong>&ldquo;{searchQuery}&rdquo;</strong>.
                </p>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setSearchQuery('');
                    setSelectedCategory('Semua');
                  }}
                >
                  Reset Pencarian
                </button>
              </div>
            ) : (
              <div className="menu-grid">
                {visibleMenus.map((menu) => {
                  const isAvailable = menu.maxServingsAvailable > 0;
                  return (
                    <article className="menu-card" key={menu.id}>
                      <div>
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            gap: '0.4rem',
                            alignItems: 'flex-start',
                          }}
                        >
                          <div>
                            <div className="muted-text mono" style={{ fontSize: '0.73rem' }}>
                              {menu.code}
                            </div>
                            <h3 className="menu-card-title">{menu.name}</h3>
                          </div>
                          <span className={`badge ${isAvailable ? 'badge-ok' : 'badge-out'}`}>
                            {isAvailable ? `${menu.maxServingsAvailable} porsi` : 'Stok Habis'}
                          </span>
                        </div>
                        <div className="menu-price">{formatIdr(menu.priceIdr)}</div>
                        <div className="muted-text" style={{ marginTop: '0.35rem' }}>
                          Resep:{' '}
                          {menu.recipe
                            .map(
                              (r) =>
                                `${r.ingredientName} (${formatQuantity(r.quantityBase, r.baseUnit)})`,
                            )
                            .join(', ')}
                        </div>
                      </div>

                      <button
                        type="button"
                        className={
                          isAvailable ? 'btn btn-secondary btn-block' : 'btn btn-ghost btn-block'
                        }
                        onClick={() => addToCart(menu)}
                      >
                        {isAvailable ? '+ Tambah ke Keranjang' : '+ Tambah (Cek Stok Saat Checkout)'}
                      </button>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          {/* Receipt-styled Cart & Checkout */}
          <aside className="card" aria-labelledby="cart-heading">
            <div className="card-header">
              <h2 id="cart-heading">Keranjang Pesanan</h2>
              {cart.length > 0 && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setCart([])}
                >
                  Kosongkan
                </button>
              )}
            </div>

            <div className="form-field" style={{ marginBottom: '0.85rem' }}>
              <label htmlFor="cashier-alias">Kasir Bertugas (Alias Demo)</label>
              <input
                id="cashier-alias"
                type="text"
                value={cashierAlias}
                onChange={(e) => setCashierAlias(e.target.value)}
                placeholder="Contoh: Kasir - Nadia"
              />
            </div>

            {checkoutError && (
              <div className="alert alert-error" role="alert">
                <strong>Checkout ditolak:</strong> {checkoutError}
                <div style={{ marginTop: '0.45rem' }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => onNavigate('inventori')}
                  >
                    Buka Inventori untuk Transfer Stok
                  </button>
                </div>
              </div>
            )}

            {cart.length === 0 ? (
              <div className="state-box">
                <h3>Keranjang Masih Kosong</h3>
                <p>Pilih menu dari daftar untuk mulai membuat pesanan.</p>
              </div>
            ) : (
              <div className="cart-ledger">
                {cart.map((entry) => (
                  <div className="cart-item" key={entry.menu.id}>
                    <div className="cart-item-top">
                      <div>
                        <strong>{entry.menu.name}</strong>
                        <div className="muted-text">
                          {formatIdr(entry.menu.priceIdr)} × {entry.quantity} ={' '}
                          <strong>{formatIdr(entry.menu.priceIdr * entry.quantity)}</strong>
                        </div>
                      </div>
                      <div className="qty-stepper">
                        <button
                          type="button"
                          aria-label={`Kurangi ${entry.menu.name}`}
                          onClick={() => updateCartQuantity(entry.menu.id, -1)}
                        >
                          −
                        </button>
                        <span style={{ minWidth: '1.4rem', textAlign: 'center', fontWeight: 700 }}>
                          {entry.quantity}
                        </span>
                        <button
                          type="button"
                          aria-label={`Tambah ${entry.menu.name}`}
                          onClick={() => updateCartQuantity(entry.menu.id, 1)}
                        >
                          +
                        </button>
                      </div>
                    </div>
                    <input
                      type="text"
                      value={entry.notes}
                      onChange={(e) => updateCartNotes(entry.menu.id, e.target.value)}
                      placeholder="Catatan dapur (opsional, mis. less ice)"
                      aria-label={`Catatan untuk ${entry.menu.name}`}
                      style={{
                        padding: '0.38rem 0.6rem',
                        borderRadius: '6px',
                        border: '1px solid var(--border-subtle)',
                        background: '#ffffff',
                        fontSize: '0.84rem',
                      }}
                    />
                  </div>
                ))}
              </div>
            )}

            {/* Total anchored directly above primary checkout button */}
            <div className="cart-checkout-bar">
              <div className="cart-total-row">
                <span>Total Tagihan</span>
                <span className="cart-total-amount">{formatIdr(cartTotal)}</span>
              </div>
              <button
                type="button"
                className="btn btn-primary btn-block"
                disabled={checkoutLoading || cart.length === 0 || !activeShift}
                onClick={() => void handleCheckout()}
              >
                {checkoutLoading ? 'Memproses Reservasi...' : 'Checkout & Lanjut ke Pembayaran'}
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Simulated Payment Dialog */}
      <Modal
        open={activeOrder !== null}
        title="Pembayaran Simulasi (Demo Kelas)"
        subtitle={
          activeOrder
            ? `Struk ${activeOrder.receiptNumber} — Stok operasional sudah direservasi sementara.`
            : undefined
        }
        onClose={() => {
          if (!paymentSubmitting) {
            setActiveOrder(null);
          }
        }}
      >
        {activeOrder && (
          <form className="form-stack" onSubmit={(e) => void handleConfirmPayment(e)} noValidate>
            <div className="alert alert-info" style={{ marginBottom: 0 }}>
              <strong>Perhatian:</strong> Pembayaran di aplikasi ini bersifat{' '}
              <strong>simulasi kelas</strong> (tidak terhubung ke mesin EDC atau rekening bank).
            </div>

            <div>
              <strong>Ringkasan Pesanan:</strong>
              <ul style={{ margin: '0.35rem 0 0', paddingLeft: '1.25rem' }}>
                {activeOrder.items.map((item) => (
                  <li key={item.id}>
                    {item.menuName} ×{item.quantity} — {formatIdr(item.subtotalIdr)}
                    {item.notes ? ` (${item.notes})` : ''}
                  </li>
                ))}
              </ul>
              <div className="muted-text" style={{ marginTop: '0.35rem' }}>
                Bahan direservasi:{' '}
                {activeOrder.reservations
                  .map(
                    (r) =>
                      `${r.ingredientName} ${formatQuantity(r.quantityBase, r.baseUnit)}`,
                  )
                  .join(', ')}
              </div>
            </div>

            <div className="cart-total-row">
              <strong>Total yang Harus Dibayar</strong>
              <span className="cart-total-amount">{formatIdr(activeOrder.totalIdr)}</span>
            </div>

            <div className="form-field">
              <label htmlFor="payment-method">Metode Pembayaran Simulasi</label>
              <select
                id="payment-method"
                value={paymentMethod}
                onChange={(e) => {
                  setPaymentMethod(e.target.value as PaymentMethod);
                  setPaymentError(null);
                  setPaymentFieldErrors({});
                }}
              >
                <option value="cash">Tunai</option>
                <option value="transfer">Transfer (Simulasi)</option>
                <option value="qris">QRIS (Simulasi)</option>
              </select>
            </div>

            {paymentMethod === 'cash' && (
              <div className="form-field">
                <label htmlFor="cash-received">Uang Tunai Diterima (Rp)</label>
                <input
                  id="cash-received"
                  type="number"
                  min="0"
                  step="500"
                  value={cashReceivedInput}
                  onChange={(e) => setCashReceivedInput(e.target.value)}
                  aria-invalid={Boolean(paymentFieldErrors.cashReceivedIdr)}
                />
                <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', marginTop: '0.25rem' }}>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setCashReceivedInput(String(activeOrder.totalIdr))}
                  >
                    Uang Pas ({formatIdr(activeOrder.totalIdr)})
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setCashReceivedInput('50000')}
                  >
                    Rp50.000
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setCashReceivedInput('100000')}
                  >
                    Rp100.000
                  </button>
                </div>
                {cashChangePreview !== null && (
                  <span
                    className={cashChangePreview >= 0 ? 'field-hint' : 'field-error'}
                    style={{ fontWeight: 600 }}
                  >
                    {cashChangePreview >= 0
                      ? `Kembalian: ${formatIdr(cashChangePreview)}`
                      : `Uang tunai kurang ${formatIdr(Math.abs(cashChangePreview))}`}
                  </span>
                )}
                {paymentFieldErrors.cashReceivedIdr && (
                  <span className="field-error">{paymentFieldErrors.cashReceivedIdr}</span>
                )}
              </div>
            )}

            {paymentError && (
              <div className="alert alert-error" role="alert" style={{ marginBottom: 0 }}>
                {paymentError}
              </div>
            )}

            <button
              type="submit"
              className="btn btn-primary btn-block"
              disabled={paymentSubmitting}
            >
              {paymentSubmitting ? 'Memproses...' : 'Konfirmasi Pembayaran Lunas'}
            </button>

            <div
              style={{
                borderTop: '1px solid var(--border-subtle)',
                paddingTop: '0.75rem',
                display: 'flex',
                flexWrap: 'wrap',
                gap: '0.5rem',
                justifyContent: 'space-between',
              }}
            >
              <span className="muted-text" style={{ width: '100%' }}>
                Simulasi gagal / batal (melepaskan reservasi stok, omzet Rp0):
              </span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={paymentSubmitting}
                onClick={() => void handleFailPayment('failed')}
              >
                Simulasi Gagal
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={paymentSubmitting}
                onClick={() => void handleFailPayment('expired')}
              >
                Kedaluwarsa
              </button>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                disabled={paymentSubmitting}
                onClick={() => void handleFailPayment('cancelled')}
              >
                Batalkan Pesanan
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
