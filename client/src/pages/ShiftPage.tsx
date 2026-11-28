import React, { useCallback, useEffect, useState } from 'react';
import { api, ApiClientError, type ShiftItem } from '../api/client';
import { IconArrowRight, IconRefresh } from '../components/Icons';
import { Modal } from '../components/Modal';
import { formatIdr } from '../utils/format';

interface ShiftPageProps {
  onShiftChanged: () => void;
  onNavigate: (tab: 'kasir') => void;
}

export function ShiftPage({ onShiftChanged, onNavigate }: ShiftPageProps) {
  const [activeShift, setActiveShift] = useState<ShiftItem | null>(null);
  const [shifts, setShifts] = useState<ShiftItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Open shift form
  const [openedBy, setOpenedBy] = useState('Kasir - Nadia');
  const [openingCash, setOpeningCash] = useState('200000');
  const [openLoading, setOpenLoading] = useState(false);
  const [openError, setOpenError] = useState<string | null>(null);
  const [openFieldErrors, setOpenFieldErrors] = useState<Record<string, string>>({});

  // Close shift modal
  const [closeModalOpen, setCloseModalOpen] = useState(false);
  const [closedBy, setClosedBy] = useState('Kasir - Nadia');
  const [actualCash, setActualCash] = useState('');
  const [closingNotes, setClosingNotes] = useState('');
  const [closeLoading, setCloseLoading] = useState(false);
  const [closeError, setCloseError] = useState<string | null>(null);

  // Inspect closed shift summary modal
  const [inspectedShift, setInspectedShift] = useState<ShiftItem | null>(null);

  const loadShifts = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await api.getShifts();
      setActiveShift(res.activeShift);
      setShifts(res.shifts);
      if (res.activeShift) {
        setClosedBy(res.activeShift.openedBy);
        setActualCash(String(res.activeShift.summary.expectedCashIdr));
      }
    } catch (err) {
      setLoadError(err instanceof ApiClientError ? err.message : 'Gagal memuat data shift.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadShifts();
  }, [loadShifts]);

  async function handleOpenShift(event: React.FormEvent) {
    event.preventDefault();
    setOpenLoading(true);
    setOpenError(null);
    setOpenFieldErrors({});
    try {
      await api.openShift({
        openedBy,
        openingCashIdr: Number(openingCash || 0),
      });
      await loadShifts();
      onShiftChanged();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setOpenError(err.message);
        setOpenFieldErrors(err.fieldErrors);
      } else {
        setOpenError('Gagal membuka shift baru.');
      }
    } finally {
      setOpenLoading(false);
    }
  }

  async function handleCloseShift(event: React.FormEvent) {
    event.preventDefault();
    if (!activeShift) return;
    setCloseLoading(true);
    setCloseError(null);
    try {
      await api.closeShift(activeShift.id, {
        closedBy,
        actualCashIdr: actualCash.trim() === '' ? undefined : Number(actualCash),
        notes: closingNotes || undefined,
      });
      setCloseModalOpen(false);
      setClosingNotes('');
      await loadShifts();
      onShiftChanged();
    } catch (err) {
      setCloseError(err instanceof ApiClientError ? err.message : 'Gagal menutup shift.');
    } finally {
      setCloseLoading(false);
    }
  }

  const closedShifts = shifts.filter((s) => s.status === 'closed');

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Shift Kasir</h1>
          <p>
            Kelola buka dan tutup shift kasir. Ringkasan penutupan disimpan permanen agar angka
            saat tutup shift tetap dapat diaudit.
          </p>
        </div>
        <div className="page-actions">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => void loadShifts()}
          >
            <IconRefresh size={14} />
            <span>Muat Ulang</span>
          </button>
        </div>
      </div>

      {loading && shifts.length === 0 ? (
        <div className="card" role="status" aria-label="Memuat data shift">
          <div className="skeleton-stack">
            <div className="skeleton-bar" style={{ width: '38%' }} />
            <div className="skeleton-bar" style={{ width: '100%', height: '64px' }} />
          </div>
        </div>
      ) : loadError && shifts.length === 0 ? (
        <div className="card">
          <div className="state-box" role="alert">
            <h3>Gagal Memuat Data Shift</h3>
            <p>{loadError}</p>
            <button type="button" className="btn btn-primary" onClick={() => void loadShifts()}>
              Coba Lagi
            </button>
          </div>
        </div>
      ) : (
        <>
          {activeShift ? (
            <section className="card" aria-labelledby="active-shift-heading">
              <div className="card-header">
                <div>
                  <h2 id="active-shift-heading">
                    Shift Aktif: <span className="mono">{activeShift.shiftCode}</span>
                  </h2>
                  <p className="muted-text">
                    Dibuka oleh <strong>{activeShift.openedBy}</strong> pada{' '}
                    {activeShift.openedAtWib}
                  </p>
                </div>
                <div className="page-actions">
                  <span className="badge badge-ok">Sedang Berjalan</span>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => {
                      setCloseError(null);
                      setActualCash(String(activeShift.summary.expectedCashIdr));
                      setCloseModalOpen(true);
                    }}
                  >
                    Tutup Shift
                  </button>
                </div>
              </div>

              {activeShift.summary.pendingOrderCount > 0 && (
                <div className="alert alert-warning" role="alert">
                  Masih ada <strong>{activeShift.summary.pendingOrderCount} pembayaran tertunda</strong>
                  . Selesaikan atau batalkan di layar Kasir sebelum menutup shift.{' '}
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ marginLeft: '0.5rem' }}
                    onClick={() => onNavigate('kasir')}
                  >
                    <span>Buka Kasir</span>
                    <IconArrowRight size={14} />
                  </button>
                </div>
              )}

              {/* Inline ledger strip instead of nested KPI cards */}
              <div className="ledger-strip inline-ledger">
                <div className="ledger-cell">
                  <div className="ledger-label">Transaksi Lunas</div>
                  <div className="ledger-value">{activeShift.summary.paidOrderCount}</div>
                  <div className="ledger-sub">{activeShift.summary.totalItemsSold} item terjual</div>
                </div>
                <div className="ledger-cell">
                  <div className="ledger-label">Penjualan Kotor</div>
                  <div className="ledger-value accent">
                    {formatIdr(activeShift.summary.grossSalesIdr)}
                  </div>
                  <div className="ledger-sub">
                    Tunai {formatIdr(activeShift.summary.cashSalesIdr)}
                  </div>
                </div>
                <div className="ledger-cell">
                  <div className="ledger-label">Non-Tunai (Simulasi)</div>
                  <div className="ledger-value">
                    {formatIdr(
                      activeShift.summary.transferSalesIdr + activeShift.summary.qrisSalesIdr,
                    )}
                  </div>
                  <div className="ledger-sub">
                    Transfer {formatIdr(activeShift.summary.transferSalesIdr)} | QRIS{' '}
                    {formatIdr(activeShift.summary.qrisSalesIdr)}
                  </div>
                </div>
                <div className="ledger-cell">
                  <div className="ledger-label">Kas Ekspektasi</div>
                  <div className="ledger-value">{formatIdr(activeShift.summary.expectedCashIdr)}</div>
                  <div className="ledger-sub">
                    Modal awal {formatIdr(activeShift.openingCashIdr)}
                  </div>
                </div>
              </div>
            </section>
          ) : (
            <section className="card" aria-labelledby="open-shift-heading">
              <div className="card-header">
                <div>
                  <h2 id="open-shift-heading">Buka Shift Baru</h2>
                  <p className="muted-text">
                    Diperlukan sebelum mencatat transaksi penjualan di halaman Kasir.
                  </p>
                </div>
              </div>

              {openError && (
                <div className="alert alert-error" role="alert">
                  {openError}
                </div>
              )}

              <form
                className="form-stack"
                style={{ maxWidth: '520px' }}
                onSubmit={(e) => void handleOpenShift(e)}
                noValidate
              >
                <div className="form-row">
                  <div className="form-field">
                    <label htmlFor="shift-opened-by">Alias Kasir</label>
                    <input
                      id="shift-opened-by"
                      type="text"
                      value={openedBy}
                      onChange={(e) => setOpenedBy(e.target.value)}
                      placeholder="Contoh: Kasir - Nadia"
                      aria-invalid={Boolean(openFieldErrors.openedBy)}
                    />
                    {openFieldErrors.openedBy && (
                      <span className="field-error">{openFieldErrors.openedBy}</span>
                    )}
                  </div>

                  <div className="form-field">
                    <label htmlFor="shift-opening-cash">Modal Kas Awal (Rp)</label>
                    <input
                      id="shift-opening-cash"
                      type="number"
                      min="0"
                      step="1000"
                      value={openingCash}
                      onChange={(e) => setOpeningCash(e.target.value)}
                      aria-invalid={Boolean(openFieldErrors.openingCashIdr)}
                    />
                    {openFieldErrors.openingCashIdr && (
                      <span className="field-error">{openFieldErrors.openingCashIdr}</span>
                    )}
                  </div>
                </div>

                <button type="submit" className="btn btn-primary" disabled={openLoading}>
                  {openLoading ? 'Membuka Shift...' : 'Buka Shift Kasir'}
                </button>
              </form>
            </section>
          )}

          {/* Closed Shift History */}
          <section className="card" style={{ marginTop: '1.1rem' }} aria-labelledby="closed-shifts-heading">
            <div className="card-header">
              <div>
                <h2 id="closed-shifts-heading">Riwayat Shift Ditutup</h2>
                <p className="muted-text">
                  Setiap shift yang ditutup menyimpan snapshot ringkasan penutupan.
                </p>
              </div>
            </div>

            {closedShifts.length === 0 ? (
              <div className="state-box">
                <h3>Belum Ada Shift yang Ditutup</h3>
                <p>Setelah shift ditutup, ringkasan angkanya akan tersimpan permanen di sini.</p>
              </div>
            ) : (
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Kode Shift</th>
                      <th>Kasir</th>
                      <th>Waktu Tutup (WIB)</th>
                      <th className="num">Transaksi</th>
                      <th className="num">Penjualan Kotor</th>
                      <th className="num">Kas Ekspektasi</th>
                      <th className="num">Kas Fisik</th>
                      <th>Detail</th>
                    </tr>
                  </thead>
                  <tbody>
                    {closedShifts.map((shift) => (
                      <tr key={shift.id}>
                        <td className="mono">{shift.shiftCode}</td>
                        <td>
                          {shift.openedBy}
                          {shift.closedBy && shift.closedBy !== shift.openedBy
                            ? ` → ${shift.closedBy}`
                            : ''}
                        </td>
                        <td>{shift.closedAtWib ?? '-'}</td>
                        <td className="num">{shift.summary.paidOrderCount}</td>
                        <td className="num">
                          <strong>{formatIdr(shift.summary.grossSalesIdr)}</strong>
                        </td>
                        <td className="num">{formatIdr(shift.summary.expectedCashIdr)}</td>
                        <td className="num">
                          {shift.summary.actualCashIdr !== null
                            ? formatIdr(shift.summary.actualCashIdr)
                            : '-'}
                        </td>
                        <td>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => setInspectedShift(shift)}
                          >
                            Lihat Ringkasan
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {/* Close Shift Confirmation Modal */}
      <Modal
        open={closeModalOpen && activeShift !== null}
        title="Konfirmasi Tutup Shift"
        subtitle={
          activeShift ? `Menutup shift ${activeShift.shiftCode} dan membekukan ringkasan angka.` : undefined
        }
        onClose={() => {
          if (!closeLoading) setCloseModalOpen(false);
        }}
      >
        {activeShift && (
          <form className="form-stack" onSubmit={(e) => void handleCloseShift(e)} noValidate>
            {closeError && (
              <div className="alert alert-error" role="alert" style={{ marginBottom: 0 }}>
                {closeError}
              </div>
            )}

            <div className="form-field">
              <label htmlFor="shift-closed-by">Ditutup Oleh (Alias Demo)</label>
              <input
                id="shift-closed-by"
                type="text"
                value={closedBy}
                onChange={(e) => setClosedBy(e.target.value)}
              />
            </div>

            <div className="form-field">
              <label htmlFor="shift-actual-cash">Kas Fisik Dihitung (Rp)</label>
              <input
                id="shift-actual-cash"
                type="number"
                min="0"
                step="500"
                value={actualCash}
                onChange={(e) => setActualCash(e.target.value)}
              />
              <span className="field-hint">
                Kas ekspektasi sistem: {formatIdr(activeShift.summary.expectedCashIdr)}
              </span>
            </div>

            <div className="form-field">
              <label htmlFor="shift-closing-notes">Catatan Penutupan (Opsional)</label>
              <input
                id="shift-closing-notes"
                type="text"
                value={closingNotes}
                onChange={(e) => setClosingNotes(e.target.value)}
                placeholder="Contoh: Serah terima shift sore"
              />
            </div>

            <button type="submit" className="btn btn-primary btn-block" disabled={closeLoading}>
              {closeLoading ? 'Menyimpan Penutupan...' : 'Konfirmasi & Tutup Shift'}
            </button>
          </form>
        )}
      </Modal>

      {/* Reopen Closed Shift Summary Modal */}
      <Modal
        open={inspectedShift !== null}
        title={inspectedShift ? `Ringkasan Shift ${inspectedShift.shiftCode}` : 'Ringkasan Shift'}
        subtitle="Angka ini adalah snapshot permanen saat shift ditutup."
        onClose={() => setInspectedShift(null)}
      >
        {inspectedShift && (
          <div className="form-stack">
            <div className="muted-text">
              Dibuka: {inspectedShift.openedBy} ({inspectedShift.openedAtWib})
              <br />
              Ditutup: {inspectedShift.closedBy ?? '-'} ({inspectedShift.closedAtWib ?? '-'})
            </div>
            <table className="data-table">
              <tbody>
                <tr>
                  <th>Transaksi Lunas</th>
                  <td className="num">{inspectedShift.summary.paidOrderCount}</td>
                </tr>
                <tr>
                  <th>Total Item Terjual</th>
                  <td className="num">{inspectedShift.summary.totalItemsSold}</td>
                </tr>
                <tr>
                  <th>Penjualan Kotor</th>
                  <td className="num">
                    <strong>{formatIdr(inspectedShift.summary.grossSalesIdr)}</strong>
                  </td>
                </tr>
                <tr>
                  <th>Tunai / Transfer / QRIS</th>
                  <td className="num">
                    {formatIdr(inspectedShift.summary.cashSalesIdr)} /{' '}
                    {formatIdr(inspectedShift.summary.transferSalesIdr)} /{' '}
                    {formatIdr(inspectedShift.summary.qrisSalesIdr)}
                  </td>
                </tr>
                <tr>
                  <th>Modal Awal</th>
                  <td className="num">{formatIdr(inspectedShift.openingCashIdr)}</td>
                </tr>
                <tr>
                  <th>Kas Ekspektasi</th>
                  <td className="num">{formatIdr(inspectedShift.summary.expectedCashIdr)}</td>
                </tr>
                <tr>
                  <th>Kas Fisik</th>
                  <td className="num">
                    {inspectedShift.summary.actualCashIdr !== null
                      ? formatIdr(inspectedShift.summary.actualCashIdr)
                      : '-'}
                  </td>
                </tr>
                <tr>
                  <th>Selisih Kas</th>
                  <td className="num">
                    {inspectedShift.summary.cashDifferenceIdr !== null
                      ? formatIdr(inspectedShift.summary.cashDifferenceIdr)
                      : '-'}
                  </td>
                </tr>
              </tbody>
            </table>
            {inspectedShift.closingNotes && (
              <div className="muted-text">Catatan: {inspectedShift.closingNotes}</div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
