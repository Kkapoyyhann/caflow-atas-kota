import React, { useCallback, useEffect, useState } from 'react';
import { api, ApiClientError, type DailyReport } from '../api/client';
import { IconDownload } from '../components/Icons';
import {
  formatIdr,
  formatQuantity,
  formatSignedQuantity,
  getCurrentWibMonthInput,
  getTodayWibDateInput,
} from '../utils/format';

export function ReportPage() {
  const [selectedDate, setSelectedDate] = useState<string>(() => getTodayWibDateInput());
  const [selectedMonth, setSelectedMonth] = useState<string>(() => getCurrentWibMonthInput());
  const [report, setReport] = useState<DailyReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadReport = useCallback(async (wibDate: string) => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await api.getDailyReport(wibDate);
      setReport(data);
    } catch (err) {
      setLoadError(
        err instanceof ApiClientError ? err.message : 'Gagal memuat laporan harian dari server.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadReport(selectedDate);
  }, [selectedDate, loadReport]);

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Laporan Harian Owner (WIB)</h1>
          <p>
            Telusuri penjualan lunas, pemakaian bahan dari resep, dan riwayat mutasi stok per
            tanggal WIB (Asia/Jakarta).
          </p>
        </div>
        <div className="page-actions">
          <a
            className="btn btn-primary btn-sm"
            href={`/api/reports/daily/export/summary?date=${encodeURIComponent(selectedDate)}`}
            download
          >
            <IconDownload size={14} />
            <span>Ringkasan Harian (.xlsx)</span>
          </a>
          <a
            className="btn btn-secondary btn-sm"
            href={`/api/reports/daily/export/details?date=${encodeURIComponent(selectedDate)}`}
            download
          >
            <IconDownload size={14} />
            <span>Detail Penjualan (.xlsx)</span>
          </a>
        </div>
      </div>

      {/* Selected WIB date directly beside executive summary totals */}
      <div className="report-top-bar">
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
          <div className="form-field">
            <label htmlFor="report-date">Tanggal Laporan (WIB)</label>
            <input
              id="report-date"
              type="date"
              value={selectedDate}
              onChange={(e) => {
                setSelectedDate(e.target.value);
                if (e.target.value.length >= 7) {
                  setSelectedMonth(e.target.value.slice(0, 7));
                }
              }}
            />
            <span className="field-hint">
              Penjualan dikelompokkan berdasarkan waktu bayar lunas (WIB).
            </span>
          </div>

          <div
            style={{
              borderTop: '1px solid var(--border-subtle)',
              paddingTop: '0.7rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.45rem',
            }}
          >
            <div className="form-field">
              <label htmlFor="report-month">Rekap Bulanan (WIB)</label>
              <input
                id="report-month"
                type="month"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
              />
            </div>
            <a
              className="btn btn-secondary btn-sm btn-block"
              href={`/api/reports/monthly/export?month=${encodeURIComponent(selectedMonth)}`}
              download
            >
              <IconDownload size={14} />
              <span>Unduh Rekap Bulanan (.xlsx)</span>
            </a>
          </div>
        </div>

        <div className="ledger-strip" style={{ marginBottom: 0 }}>
          <div className="ledger-cell">
            <div className="ledger-label">Transaksi Lunas</div>
            <div className="ledger-value">{report?.summary.paidTransactionCount ?? 0}</div>
            <div className="ledger-sub">
              Tanggal {selectedDate} WIB &middot;{' '}
              {report?.summary.cancelledOrFailedOrderCount ?? 0} batal/gagal
            </div>
          </div>
          <div className="ledger-cell">
            <div className="ledger-label">Total Item Terjual</div>
            <div className="ledger-value">{report?.summary.totalItemsSold ?? 0}</div>
            <div className="ledger-sub">Semua menu lunas</div>
          </div>
          <div className="ledger-cell">
            <div className="ledger-label">Penjualan Kotor</div>
            <div className="ledger-value accent">
              {formatIdr(report?.summary.grossSalesIdr ?? 0)}
            </div>
            <div className="ledger-sub">
              Tunai {formatIdr(report?.summary.cashSalesIdr ?? 0)} | Transfer{' '}
              {formatIdr(report?.summary.transferSalesIdr ?? 0)} | QRIS{' '}
              {formatIdr(report?.summary.qrisSalesIdr ?? 0)}
            </div>
          </div>
          <div className="ledger-cell">
            <div className="ledger-label">Bahan Dipakai Penjualan</div>
            <div className="ledger-value">{report?.recipeUsage.length ?? 0} bahan</div>
            <div className="ledger-sub">
              Terpisah dari {report?.warehouseTransfers.length ?? 0} bahan ditransfer
            </div>
          </div>
        </div>
      </div>

      {report && (
        <div className="alert alert-info" role="note">
          <strong>Cakupan Metrik:</strong> {report.metricsNotice}
        </div>
      )}

      {loading && !report ? (
        <div className="card" role="status" aria-label="Memuat laporan harian">
          <div className="skeleton-stack">
            <div className="skeleton-bar" style={{ width: '42%' }} />
            <div className="skeleton-bar" style={{ width: '100%', height: '80px' }} />
          </div>
        </div>
      ) : loadError ? (
        <div className="card">
          <div className="state-box" role="alert">
            <h3>Gagal Memuat Laporan</h3>
            <p>{loadError}</p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void loadReport(selectedDate)}
            >
              Coba Lagi
            </button>
          </div>
        </div>
      ) : (
        report && (
          <>
            {report.summary.paidTransactionCount === 0 && (
              <div className="card" style={{ marginBottom: '1.1rem' }}>
                <div className="state-box">
                  <h3>Belum Ada Penjualan Lunas pada {report.date} (WIB)</h3>
                  <p>
                    Total transaksi, item terjual, dan penjualan kotor bernilai 0. Pilih tanggal
                    lain atau selesaikan transaksi di layar Kasir.
                  </p>
                </div>
              </div>
            )}

            <div className="grid-equal">
              {/* Menu Sales */}
              <section className="card" aria-labelledby="menu-sales-heading">
                <div className="card-header">
                  <h2 id="menu-sales-heading">Penjualan per Menu</h2>
                </div>
                {report.itemsSoldByMenu.length === 0 ? (
                  <p className="muted-text">Tidak ada item terjual pada tanggal ini.</p>
                ) : (
                  <div className="table-scroll">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Menu</th>
                          <th className="num">Terjual</th>
                          <th className="num">Penjualan Kotor</th>
                        </tr>
                      </thead>
                      <tbody>
                        {report.itemsSoldByMenu.map((row) => (
                          <tr key={row.menuCode}>
                            <td>
                              <strong>{row.menuName}</strong>
                              <div className="muted-text mono">{row.menuCode}</div>
                            </td>
                            <td className="num">{row.quantitySold}</td>
                            <td className="num">
                              <strong>{formatIdr(row.grossSalesIdr)}</strong>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              {/* Recipe Usage vs Warehouse Transfer (Explicitly Separated) */}
              <section className="card" aria-labelledby="usage-vs-transfer-heading">
                <div className="card-header">
                  <div>
                    <h2 id="usage-vs-transfer-heading">
                      Pemakaian Bahan Penjualan vs. Transfer Gudang
                    </h2>
                    <p className="muted-text">
                      Transfer gudang dicatat terpisah dan berkontribusi 0 terhadap pemakaian resep
                      penjualan.
                    </p>
                  </div>
                </div>

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: '0.45rem',
                  }}
                >
                  <h3 style={{ fontSize: '0.9rem', margin: 0 }}>Pemakaian Resep Penjualan</h3>
                  <span className="badge badge-ok">Penjualan Lunas</span>
                </div>
                {report.recipeUsage.length === 0 ? (
                  <p className="muted-text" style={{ marginBottom: '0.95rem' }}>
                    Belum ada pemakaian bahan dari penjualan pada tanggal ini.
                  </p>
                ) : (
                  <div className="table-scroll" style={{ marginBottom: '1rem' }}>
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Bahan</th>
                          <th className="num">Terpakai Penjualan</th>
                        </tr>
                      </thead>
                      <tbody>
                        {report.recipeUsage.map((u) => (
                          <tr key={u.ingredientCode}>
                            <td>
                              <strong>{u.ingredientName}</strong>{' '}
                              <span className="muted-text mono">({u.ingredientCode})</span>
                            </td>
                            <td className="num">
                              <strong>{formatQuantity(u.usedQuantityBase, u.baseUnit)}</strong>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: '0.45rem',
                    paddingTop: '0.65rem',
                    borderTop: '1px solid var(--border-subtle)',
                  }}
                >
                  <h3 style={{ fontSize: '0.9rem', margin: 0 }}>Transfer Gudang ke Operasional</h3>
                  <span className="badge badge-low">Bukan Pemakaian Jual</span>
                </div>
                {report.warehouseTransfers.length === 0 ? (
                  <p className="muted-text">Tidak ada transfer gudang pada tanggal ini.</p>
                ) : (
                  <div className="table-scroll">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Bahan</th>
                          <th className="num">Frekuensi</th>
                          <th className="num">Total Ditransfer</th>
                        </tr>
                      </thead>
                      <tbody>
                        {report.warehouseTransfers.map((t) => (
                          <tr key={t.ingredientCode}>
                            <td>
                              <strong>{t.ingredientName}</strong>
                            </td>
                            <td className="num">{t.transferCount}×</td>
                            <td className="num">
                              {formatQuantity(t.transferredQuantityBase, t.baseUnit)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>

            {/* Sales Detail Rows */}
            <section
              className="card"
              style={{ marginTop: '1.1rem' }}
              aria-labelledby="sales-detail-heading"
            >
              <div className="card-header">
                <h2 id="sales-detail-heading">Detail Transaksi Lunas</h2>
              </div>
              {report.salesDetails.length === 0 ? (
                <p className="muted-text">Tidak ada transaksi lunas pada tanggal ini.</p>
              ) : (
                <div className="table-scroll">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Referensi Struk</th>
                        <th>Waktu Bayar (WIB)</th>
                        <th>Kasir</th>
                        <th>Metode</th>
                        <th>Menu</th>
                        <th className="num">Qty</th>
                        <th className="num">Harga</th>
                        <th className="num">Subtotal</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.salesDetails.map((row, idx) => (
                        <tr key={`${row.receiptNumber}-${idx}`}>
                          <td className="mono">{row.receiptNumber}</td>
                          <td style={{ whiteSpace: 'nowrap' }}>{row.paidAtWib}</td>
                          <td>{row.cashierAlias}</td>
                          <td>{row.paymentMethodLabel}</td>
                          <td>{row.menuName}</td>
                          <td className="num">{row.quantity}</td>
                          <td className="num">{formatIdr(row.unitPriceIdr)}</td>
                          <td className="num">
                            <strong>{formatIdr(row.subtotalIdr)}</strong>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Movement History on Selected Date */}
            <section
              className="card"
              style={{ marginTop: '1.1rem' }}
              aria-labelledby="report-moves-heading"
            >
              <div className="card-header">
                <h2 id="report-moves-heading">Riwayat Mutasi Stok Tanggal {report.date} (WIB)</h2>
              </div>
              {report.stockMovements.length === 0 ? (
                <p className="muted-text">Tidak ada mutasi stok tercatat pada tanggal ini.</p>
              ) : (
                <div className="table-scroll">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Referensi</th>
                        <th>Waktu (WIB)</th>
                        <th>Jenis</th>
                        <th>Bahan</th>
                        <th>Lokasi</th>
                        <th className="num">Perubahan</th>
                        <th className="num">Saldo Akhir</th>
                        <th>Pencatat</th>
                        <th>Bagian</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.stockMovements.map((m) => (
                        <tr key={m.id}>
                          <td className="mono">{m.referenceCode}</td>
                          <td style={{ whiteSpace: 'nowrap' }}>{m.createdAtWib}</td>
                          <td>{m.movementTypeLabel}</td>
                          <td>{m.ingredientName}</td>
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
        )
      )}
    </div>
  );
}
