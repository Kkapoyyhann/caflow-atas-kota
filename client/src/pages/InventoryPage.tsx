import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  api,
  ApiClientError,
  type AuthUser,
  type BaseUnit,
  type InventoryItem,
  type ReceivingSection,
  type StockMovement,
} from '../api/client';
import { IconInbox, IconRefresh, IconTransfer } from '../components/Icons';
import { formatQuantity, formatSignedQuantity } from '../utils/format';

type FormMode = 'transfer' | 'receipt';

interface InventoryPageProps {
  currentUser: AuthUser;
  onInventoryChanged?: () => void;
}

function getCompatibleUnits(baseUnit: BaseUnit): Array<{ value: string; label: string }> {
  if (baseUnit === 'g') {
    return [
      { value: 'g', label: 'gram (g)' },
      { value: 'kg', label: 'kilogram (kg)' },
    ];
  }
  if (baseUnit === 'ml') {
    return [
      { value: 'ml', label: 'mililiter (ml)' },
      { value: 'l', label: 'liter (L)' },
    ];
  }
  return [{ value: 'pcs', label: 'buah (pcs)' }];
}

function previewQuantityInBase(rawQty: string, inputUnit: string, baseUnit: BaseUnit): number | null {
  const num = Number(rawQty.trim());
  if (!Number.isFinite(num) || num <= 0) return null;
  const u = inputUnit.toLowerCase();
  const factor =
    (baseUnit === 'g' && u === 'kg') || (baseUnit === 'ml' && u === 'l') ? 1000 : 1;
  const scaled = num * factor;
  const rounded = Math.round(scaled);
  if (Math.abs(scaled - rounded) > 1e-6 || rounded <= 0) return null;
  return rounded;
}

function movementTypeLabel(type: StockMovement['movementType']): string {
  switch (type) {
    case 'receipt':
      return 'Penerimaan Gudang';
    case 'transfer_out':
      return 'Transfer Keluar';
    case 'transfer_in':
      return 'Transfer Masuk';
    case 'sale_usage':
      return 'Pemakaian Penjualan';
  }
}

function movementBadgeClass(type: StockMovement['movementType']): string {
  switch (type) {
    case 'receipt':
      return 'badge badge-ok';
    case 'transfer_out':
      return 'badge badge-low';
    case 'transfer_in':
      return 'badge badge-info';
    case 'sale_usage':
      return 'badge badge-sim';
  }
}

function generateRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `req-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function InventoryPage({ currentUser, onInventoryChanged }: InventoryPageProps) {
  const canReceiveWarehouse = currentUser.role === 'owner' || currentUser.role === 'warehouse';
  const canTransferStock =
    currentUser.role === 'owner' || currentUser.role === 'kitchen' || currentUser.role === 'warehouse';
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [movementFilter, setMovementFilter] = useState<string>('all');

  // Form state (preserved on validation/API errors)
  const [mode, setMode] = useState<FormMode>('transfer');
  const [ingredientId, setIngredientId] = useState<string>('');
  const [quantity, setQuantity] = useState<string>('');
  const [unit, setUnit] = useState<string>('g');
  const recordedBy = currentUser.displayName;
  const [receivingSection, setReceivingSection] = useState<ReceivingSection>('Barista');
  const [notes, setNotes] = useState<string>('');
  const [requestId, setRequestId] = useState<string>(() => generateRequestId());

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [successBanner, setSuccessBanner] = useState<{
    title: string;
    referenceCode: string;
    detail: string;
  } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [invRes, movRes] = await Promise.all([
        api.getInventory(),
        api.getMovements({ limit: 120 }),
      ]);
      setItems(invRes.items);
      setMovements(movRes.movements);
      setIngredientId((prev) => {
        if (prev && invRes.items.some((item) => String(item.id) === prev)) {
          return prev;
        }
        const first = invRes.items[0];
        if (first) {
          setUnit(first.baseUnit);
          return String(first.id);
        }
        return '';
      });
    } catch (err) {
      setLoadError(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal memuat data stok dari server. Silakan coba lagi.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const selectedIngredient = useMemo(
    () => items.find((item) => String(item.id) === ingredientId) ?? null,
    [items, ingredientId],
  );

  const unitOptions = useMemo(
    () => (selectedIngredient ? getCompatibleUnits(selectedIngredient.baseUnit) : []),
    [selectedIngredient],
  );

  const previewBaseQty = useMemo(() => {
    if (!selectedIngredient || !quantity.trim()) return null;
    return previewQuantityInBase(quantity, unit, selectedIngredient.baseUnit);
  }, [selectedIngredient, quantity, unit]);

  const attentionCount = useMemo(
    () => items.filter((item) => item.status !== 'ok').length,
    [items],
  );

  const transferCount = useMemo(
    () => movements.filter((m) => m.movementType === 'transfer_in').length,
    [movements],
  );

  const filteredMovements = useMemo(() => {
    if (movementFilter === 'all') return movements;
    if (movementFilter === 'transfer') {
      return movements.filter(
        (m) => m.movementType === 'transfer_out' || m.movementType === 'transfer_in',
      );
    }
    return movements.filter((m) => m.movementType === movementFilter);
  }, [movements, movementFilter]);

  function handleIngredientChange(nextId: string) {
    setIngredientId(nextId);
    const nextItem = items.find((i) => String(i.id) === nextId);
    if (nextItem) {
      setUnit(nextItem.baseUnit);
    }
    setRequestId(generateRequestId());
    setFieldErrors({});
    setSubmitError(null);
  }

  function handleModeChange(nextMode: FormMode) {
    setMode(nextMode);
    setRequestId(generateRequestId());
    setFieldErrors({});
    setSubmitError(null);
    setSuccessBanner(null);
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    setSubmitError(null);
    setFieldErrors({});
    setSuccessBanner(null);

    try {
      const parsedId = Number(ingredientId);
      if (mode === 'transfer') {
        const res = await api.recordTransfer({
          ingredientId: parsedId,
          quantity,
          unit,
          recordedBy,
          receivingSection,
          notes,
          requestId,
        });
        const baseUnit = selectedIngredient?.baseUnit ?? '';
        setSuccessBanner({
          title: res.idempotentReplay
            ? 'Permintaan transfer duplikat terdeteksi — data sebelumnya dipertahankan tanpa pemotongan ganda.'
            : `Transfer ke ${receivingSection} berhasil dicatat.`,
          referenceCode: res.referenceCode,
          detail: `Saldo terbaru — Gudang: ${formatQuantity(res.balances.warehouseQuantity, baseUnit)} | Operasional: ${formatQuantity(res.balances.operationsQuantity, baseUnit)}`,
        });
      } else {
        const res = await api.recordReceipt({
          ingredientId: parsedId,
          quantity,
          unit,
          recordedBy,
          notes,
          requestId,
        });
        const baseUnit = selectedIngredient?.baseUnit ?? '';
        setSuccessBanner({
          title: res.idempotentReplay
            ? 'Permintaan penerimaan duplikat terdeteksi — saldo tidak ditambah dua kali.'
            : 'Penerimaan stok ke Gudang berhasil dicatat.',
          referenceCode: res.referenceCode,
          detail: `Saldo terbaru — Gudang: ${formatQuantity(res.balances.warehouseQuantity, baseUnit)} | Operasional: ${formatQuantity(res.balances.operationsQuantity, baseUnit)}`,
        });
      }

      setQuantity('');
      setNotes('');
      setRequestId(generateRequestId());
      await loadData();
      onInventoryChanged?.();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setSubmitError(err.message);
        setFieldErrors(err.fieldErrors);
        if (err.status >= 400) {
          setRequestId(generateRequestId());
        }
      } else {
        setSubmitError('Gagal menyimpan transaksi stok. Periksa koneksi lalu coba kirim ulang.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  const projectedWarehouse =
    selectedIngredient && previewBaseQty !== null
      ? mode === 'transfer'
        ? selectedIngredient.warehouseQuantity - previewBaseQty
        : selectedIngredient.warehouseQuantity + previewBaseQty
      : null;

  const projectedOperations =
    selectedIngredient && previewBaseQty !== null && mode === 'transfer'
      ? selectedIngredient.operationsQuantity + previewBaseQty
      : null;

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Inventori — Gudang &amp; Stok Operasional</h1>
          <p>
            Pantau saldo Gudang dan Operasional berdampingan, catat penerimaan barang, serta
            transfer stok ke Barista atau Kitchen dengan referensi audit tunggal.
          </p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void loadData()}>
            <IconRefresh size={14} />
            <span>Muat Ulang</span>
          </button>
        </div>
      </div>

      {loading && items.length === 0 ? (
        <div className="card" role="status" aria-live="polite" aria-label="Memuat daftar stok">
          <div className="skeleton-stack">
            <div className="skeleton-bar" style={{ width: '40%' }} />
            <div className="skeleton-bar" style={{ width: '100%', height: '36px' }} />
            <div className="skeleton-bar" style={{ width: '100%', height: '36px' }} />
            <div className="skeleton-bar" style={{ width: '85%', height: '36px' }} />
          </div>
        </div>
      ) : loadError && items.length === 0 ? (
        <div className="card">
          <div className="state-box" role="alert">
            <h3>Gagal Memuat Data Inventori</h3>
            <p>{loadError}</p>
            <button type="button" className="btn btn-primary" onClick={() => void loadData()}>
              Coba Lagi
            </button>
          </div>
        </div>
      ) : items.length === 0 ? (
        <div className="card">
          <div className="state-box">
            <h3>Belum Ada Data Bahan</h3>
            <p>
              Jalankan perintah <code>npm.cmd run db:seed</code> untuk mengisi katalog data simulasi
              Atas Kota Coffee &amp; Space.
            </p>
            <button type="button" className="btn btn-secondary" onClick={() => void loadData()}>
              Periksa Ulang
            </button>
          </div>
        </div>
      ) : (
        <>
          {loadError && (
            <div className="alert alert-error" role="alert">
              {loadError}{' '}
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ marginLeft: '0.5rem' }}
                onClick={() => void loadData()}
              >
                Coba Lagi
              </button>
            </div>
          )}

          {/* Quiet Ledger Summary Strip */}
          <div className="ledger-strip cols-3" aria-label="Ringkasan status inventori">
            <div className="ledger-cell">
              <div className="ledger-label">Katalog Bahan Aktif</div>
              <div className="ledger-value">{items.length} bahan</div>
              <div className="ledger-sub">Satuan dasar g, ml, dan pcs</div>
            </div>
            <div className="ledger-cell">
              <div className="ledger-label">Perlu Restock Operasional</div>
              <div className="ledger-value">{attentionCount} bahan</div>
              <div className="ledger-sub">
                {attentionCount > 0 ? 'Status Menipis atau Habis di Operasional' : 'Seluruh bahan aman'}
              </div>
            </div>
            <div className="ledger-cell">
              <div className="ledger-label">Transfer Gudang Tercatat</div>
              <div className="ledger-value accent">{transferCount}×</div>
              <div className="ledger-sub">Total {movements.length} baris log mutasi</div>
            </div>
          </div>

          <div className="grid-two">
            {/* Left: Side-by-side Gudang & Stok Operasional balances */}
            <section className="card" aria-labelledby="stock-table-heading">
              <div className="card-header">
                <div>
                  <h2 id="stock-table-heading">Saldo Gudang vs. Stok Operasional</h2>
                  <p className="muted-text">
                    Tersedia = Operasional dikurangi reservasi pesanan menunggu pembayaran.
                  </p>
                </div>
                <div className="meter-legend" aria-hidden="true">
                  <span>
                    <span className="legend-swatch swatch-warehouse" />
                    Gudang
                  </span>
                  <span>
                    <span className="legend-swatch swatch-ops" />
                    Operasional
                  </span>
                </div>
              </div>
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Bahan</th>
                      <th className="num">Gudang</th>
                      <th className="num">Operasional</th>
                      <th className="num">Reservasi</th>
                      <th className="num">Tersedia</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((item) => {
                      const totalStock = item.warehouseQuantity + item.operationsQuantity;
                      const warehousePct =
                        totalStock > 0 ? Math.round((item.warehouseQuantity / totalStock) * 100) : 0;
                      const opsPct = totalStock > 0 ? 100 - warehousePct : 0;
                      return (
                        <tr key={item.id}>
                          <td>
                            <strong>{item.name}</strong>
                            <div className="muted-text mono">{item.code}</div>
                            <div
                              className="stock-meter"
                              title={`Proporsi Gudang ${warehousePct}% / Operasional ${opsPct}%`}
                            >
                              <div
                                className="stock-meter-warehouse"
                                style={{ width: `${warehousePct}%` }}
                              />
                              <div
                                className="stock-meter-ops"
                                style={{ width: `${opsPct}%` }}
                              />
                            </div>
                          </td>
                          <td className="num">
                            <strong>{formatQuantity(item.warehouseQuantity, item.baseUnit)}</strong>
                          </td>
                          <td className="num">
                            {formatQuantity(item.operationsQuantity, item.baseUnit)}
                          </td>
                          <td className="num">
                            {formatQuantity(item.reservedQuantity, item.baseUnit)}
                          </td>
                          <td className="num">
                            <strong>
                              {formatQuantity(item.availableOperationsQuantity, item.baseUnit)}
                            </strong>
                          </td>
                          <td>
                            <span
                              className={`badge ${
                                item.status === 'ok'
                                  ? 'badge-ok'
                                  : item.status === 'low_stock'
                                    ? 'badge-low'
                                    : 'badge-out'
                              }`}
                            >
                              {item.statusLabel}
                            </span>
                            <div className="muted-text" style={{ fontSize: '0.73rem', marginTop: '0.22rem' }}>
                              {item.updatedAtWib}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Right: Transfer & Receipt Studio */}
            <section className="card" aria-labelledby="inventory-action-heading">
              <div className="card-header">
                <h2 id="inventory-action-heading">
                  {!canTransferStock
                    ? 'Akses Inventori (Baca Saja)'
                    : mode === 'transfer'
                      ? 'Transfer Gudang ke Operasional'
                      : 'Terima Stok ke Gudang'}
                </h2>
                {canTransferStock && (
                  <div className="segmented" role="tablist" aria-label="Pilih jenis transaksi stok">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={mode === 'transfer'}
                      className={mode === 'transfer' ? 'active' : ''}
                      onClick={() => handleModeChange('transfer')}
                    >
                      <IconTransfer size={14} />
                      <span>Transfer</span>
                    </button>
                    {canReceiveWarehouse && (
                      <button
                        type="button"
                        role="tab"
                        aria-selected={mode === 'receipt'}
                        className={mode === 'receipt' ? 'active' : ''}
                        onClick={() => handleModeChange('receipt')}
                      >
                        <IconInbox size={14} />
                        <span>Terima Gudang</span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              {!canTransferStock ? (
                <div className="state-box">
                  <h3>Mode Baca Saja untuk Peran Kasir</h3>
                  <p>
                    Kasir dapat memantau saldo stok operasional di sebelah kiri. Transfer stok ke
                    bar/dapur dilakukan oleh staf <strong>Kitchen/Barista</strong> atau{' '}
                    <strong>Owner</strong>.
                  </p>
                </div>
              ) : (
                <>

              {successBanner && (
                <div className="alert alert-success" role="status" aria-live="polite">
                  <strong>{successBanner.title}</strong>
                  <div>
                    Referensi: <span className="mono">{successBanner.referenceCode}</span>
                  </div>
                  <div>{successBanner.detail}</div>
                </div>
              )}

              {submitError && (
                <div className="alert alert-error" role="alert">
                  <strong>Transaksi belum tersimpan:</strong> {submitError}
                  <div style={{ marginTop: '0.25rem' }}>
                    Isian formulir Anda tetap dipertahankan. Perbaiki kolom terkait lalu kirim ulang.
                  </div>
                </div>
              )}

              <form className="form-stack" onSubmit={(e) => void handleSubmit(e)} noValidate>
                <div className="form-field">
                  <label htmlFor="inv-ingredient">Bahan</label>
                  <select
                    id="inv-ingredient"
                    value={ingredientId}
                    onChange={(e) => handleIngredientChange(e.target.value)}
                    aria-invalid={Boolean(fieldErrors.ingredientId)}
                  >
                    {items.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name} ({item.code})
                      </option>
                    ))}
                  </select>
                  {fieldErrors.ingredientId && (
                    <span className="field-error">{fieldErrors.ingredientId}</span>
                  )}
                </div>

                {/* Source & destination live balance strip directly beside quantity input */}
                <div className="transfer-quantity-layout">
                  <div className="form-stack" style={{ gap: '0.65rem' }}>
                    <div className="form-field">
                      <label htmlFor="inv-quantity">
                        {mode === 'transfer' ? 'Jumlah Transfer' : 'Jumlah Diterima'}
                      </label>
                      <input
                        id="inv-quantity"
                        type="number"
                        step="any"
                        min="0"
                        inputMode="decimal"
                        placeholder={selectedIngredient?.baseUnit === 'pcs' ? 'Contoh: 10' : 'Contoh: 1'}
                        value={quantity}
                        onChange={(e) => {
                          setQuantity(e.target.value);
                          setRequestId(generateRequestId());
                        }}
                        aria-invalid={Boolean(fieldErrors.quantity)}
                      />
                      {fieldErrors.quantity && (
                        <span className="field-error">{fieldErrors.quantity}</span>
                      )}
                    </div>

                    <div className="form-field">
                      <label htmlFor="inv-unit">Satuan Input</label>
                      <select
                        id="inv-unit"
                        value={unit}
                        onChange={(e) => {
                          setUnit(e.target.value);
                          setRequestId(generateRequestId());
                        }}
                        aria-invalid={Boolean(fieldErrors.unit)}
                      >
                        {unitOptions.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                      <span className="field-hint">
                        Dikonversi sekali ke satuan dasar ({selectedIngredient?.baseUnit ?? '-'}).
                      </span>
                      {fieldErrors.unit && <span className="field-error">{fieldErrors.unit}</span>}
                    </div>
                  </div>

                  {selectedIngredient && (
                    <div className="balance-ledger" aria-live="polite">
                      <div className="balance-ledger-row">
                        <span className="balance-ledger-label">Sumber: Gudang</span>
                        <div className="balance-ledger-val">
                          {formatQuantity(
                            selectedIngredient.warehouseQuantity,
                            selectedIngredient.baseUnit,
                          )}
                          {projectedWarehouse !== null && (
                            <span
                              className={`balance-delta ${projectedWarehouse < 0 ? 'over' : ''}`}
                            >
                              → {formatQuantity(projectedWarehouse, selectedIngredient.baseUnit)}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="balance-ledger-row">
                        <span className="balance-ledger-label">Tujuan: Operasional</span>
                        <div className="balance-ledger-val">
                          {formatQuantity(
                            selectedIngredient.operationsQuantity,
                            selectedIngredient.baseUnit,
                          )}
                          {projectedOperations !== null && (
                            <span className="balance-delta">
                              → {formatQuantity(projectedOperations, selectedIngredient.baseUnit)}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="balance-ledger-row">
                        <span className="balance-ledger-label">Tersedia Siap Jual</span>
                        <div className="balance-ledger-val">
                          {formatQuantity(
                            selectedIngredient.availableOperationsQuantity,
                            selectedIngredient.baseUnit,
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {mode === 'transfer' && (
                  <div className="form-field">
                    <label htmlFor="inv-section">Bagian Penerima</label>
                    <select
                      id="inv-section"
                      value={receivingSection}
                      onChange={(e) => {
                        setReceivingSection(e.target.value as ReceivingSection);
                        setRequestId(generateRequestId());
                      }}
                      aria-invalid={Boolean(fieldErrors.receivingSection)}
                    >
                      <option value="Barista">Barista</option>
                      <option value="Kitchen">Kitchen</option>
                    </select>
                    <span className="field-hint">
                      Dicatat sebagai atribusi penerima pada stok Operasional.
                    </span>
                    {fieldErrors.receivingSection && (
                      <span className="field-error">{fieldErrors.receivingSection}</span>
                    )}
                  </div>
                )}

                <div className="form-field">
                  <label>Dicatat Oleh (Dari Sesi Login)</label>
                  <div className="actor-readonly-box">{recordedBy}</div>
                </div>

                <div className="form-field">
                  <label htmlFor="inv-notes">Catatan (Opsional)</label>
                  <input
                    id="inv-notes"
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder={
                      mode === 'transfer'
                        ? 'Contoh: Restock shift pagi bar'
                        : 'Contoh: Kiriman supplier simulasi'
                    }
                  />
                </div>

                <button type="submit" className="btn btn-primary btn-block" disabled={submitting}>
                  {submitting
                    ? 'Menyimpan...'
                    : mode === 'transfer'
                      ? 'Catat Transfer Gudang ke Operasional'
                      : 'Catat Penerimaan Stok Gudang'}
                </button>
              </form>
                </>
              )}
            </section>
          </div>

          {/* Movement History */}
          <section className="card" style={{ marginTop: '1.1rem' }} aria-labelledby="history-heading">
            <div className="card-header">
              <div>
                <h2 id="history-heading">Riwayat Mutasi Stok</h2>
                <p className="muted-text">
                  Menjawab: bahan apa, berapa, kapan (WIB), dicatat siapa, dan diterima bagian mana.
                </p>
              </div>
              <div className="segmented" role="group" aria-label="Filter riwayat mutasi">
                {[
                  { id: 'all', label: 'Semua' },
                  { id: 'transfer', label: 'Transfer' },
                  { id: 'receipt', label: 'Penerimaan' },
                  { id: 'sale_usage', label: 'Pemakaian Jual' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={movementFilter === opt.id ? 'active' : ''}
                    onClick={() => setMovementFilter(opt.id)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredMovements.length === 0 ? (
              <div className="state-box">
                <h3>Belum Ada Riwayat Mutasi</h3>
                <p>
                  Catat penerimaan gudang atau transfer bahan ke Barista/Kitchen untuk melihat jejak
                  mutasi di sini.
                </p>
              </div>
            ) : (
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Referensi</th>
                      <th>Kapan (WIB)</th>
                      <th>Jenis</th>
                      <th>Bahan</th>
                      <th>Lokasi</th>
                      <th className="num">Perubahan</th>
                      <th className="num">Saldo Akhir</th>
                      <th>Dicatat Siapa</th>
                      <th>Diterima Bagian</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredMovements.map((m) => (
                      <tr key={m.id}>
                        <td className="mono">{m.referenceCode}</td>
                        <td style={{ whiteSpace: 'nowrap' }}>{m.createdAtWib}</td>
                        <td>
                          <span className={movementBadgeClass(m.movementType)}>
                            {movementTypeLabel(m.movementType)}
                          </span>
                        </td>
                        <td>
                          <strong>{m.ingredientName}</strong>
                          {m.notes && <div className="muted-text">{m.notes}</div>}
                        </td>
                        <td>{m.location === 'warehouse' ? 'Gudang' : 'Operasional'}</td>
                        <td className="num">
                          <strong>{formatSignedQuantity(m.deltaQuantity, m.baseUnit)}</strong>
                        </td>
                        <td className="num">{formatQuantity(m.balanceAfter, m.baseUnit)}</td>
                        <td>{m.recordedBy}</td>
                        <td>{m.receivingSection ?? '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
