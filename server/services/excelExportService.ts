import ExcelJS from 'exceljs';
import type { DailyReportView, MonthlyReportView } from './reportService.js';

function styleHeaderRow(row: ExcelJS.Row) {
  row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  row.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF790D16' },
  };
}

function addTitleBlock(sheet: ExcelJS.Worksheet, title: string, subtitle: string) {
  const r1 = sheet.addRow([title]);
  r1.font = { bold: true, size: 13 };
  const r2 = sheet.addRow([subtitle]);
  r2.font = { italic: true, size: 10 };
  sheet.addRow([]);
}

export async function buildDailyDetailsWorkbook(report: DailyReportView): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Caflow — Atas Kota Coffee & Space (Data simulasi)';
  wb.created = new Date();

  const detailSheet = wb.addWorksheet('Detail Penjualan');
  addTitleBlock(
    detailSheet,
    `Detail Penjualan Harian — ${report.date} (WIB)`,
    `${report.datasetLabel} | Atas Kota Coffee & Space`,
  );

  const detailHeader = detailSheet.addRow([
    'Nomor Struk',
    'Waktu Bayar (WIB)',
    'Kasir',
    'Metode Bayar',
    'Kode Menu',
    'Nama Menu',
    'Jumlah',
    'Harga Satuan (Rp)',
    'Subtotal (Rp)',
  ]);
  styleHeaderRow(detailHeader);

  for (const item of report.salesDetails) {
    detailSheet.addRow([
      item.receiptNumber,
      item.paidAtWib,
      item.cashierAlias,
      item.paymentMethodLabel,
      item.menuCode,
      item.menuName,
      item.quantity,
      item.unitPriceIdr,
      item.subtotalIdr,
    ]);
  }

  detailSheet.addRow([]);
  const totalRow = detailSheet.addRow([
    'TOTAL',
    '',
    '',
    `Transaksi Lunas: ${report.summary.paidTransactionCount}`,
    '',
    '',
    report.summary.totalItemsSold,
    '',
    report.summary.grossSalesIdr,
  ]);
  totalRow.font = { bold: true };
  detailSheet.columns = [
    { width: 20 },
    { width: 24 },
    { width: 18 },
    { width: 22 },
    { width: 18 },
    { width: 26 },
    { width: 10 },
    { width: 18 },
    { width: 18 },
  ];

  const usageSheet = wb.addWorksheet('Pemakaian Resep');
  addTitleBlock(
    usageSheet,
    `Pemakaian Bahan Penjualan — ${report.date} (WIB)`,
    `${report.datasetLabel} | Hanya pemakaian resep penjualan (transfer gudang dipisahkan).`,
  );
  styleHeaderRow(usageSheet.addRow(['Kode Bahan', 'Nama Bahan', 'Jumlah Terpakai', 'Satuan Dasar']));
  for (const row of report.recipeUsage) {
    usageSheet.addRow([row.ingredientCode, row.ingredientName, row.usedQuantityBase, row.baseUnit]);
  }
  usageSheet.columns = [{ width: 18 }, { width: 28 }, { width: 18 }, { width: 14 }];

  const moveSheet = wb.addWorksheet('Mutasi Stok');
  addTitleBlock(
    moveSheet,
    `Riwayat Mutasi Stok — ${report.date} (WIB)`,
    `${report.datasetLabel} | Termasuk penerimaan gudang, transfer, dan pemakaian penjualan.`,
  );
  styleHeaderRow(
    moveSheet.addRow([
      'Referensi',
      'Waktu (WIB)',
      'Jenis Mutasi',
      'Kode Bahan',
      'Nama Bahan',
      'Lokasi',
      'Perubahan',
      'Satuan',
      'Saldo Akhir',
      'Dicatat Oleh',
      'Bagian Penerima',
    ]),
  );
  for (const m of report.stockMovements) {
    moveSheet.addRow([
      m.referenceCode,
      m.createdAtWib,
      m.movementTypeLabel,
      m.ingredientCode,
      m.ingredientName,
      m.location === 'warehouse' ? 'Gudang' : 'Operasional',
      m.deltaQuantity,
      m.baseUnit,
      m.balanceAfter,
      m.recordedBy,
      m.receivingSection ?? '-',
    ]);
  }
  moveSheet.columns = [
    { width: 20 },
    { width: 24 },
    { width: 26 },
    { width: 16 },
    { width: 26 },
    { width: 14 },
    { width: 12 },
    { width: 10 },
    { width: 14 },
    { width: 18 },
    { width: 16 },
  ];

  const arrayBuffer = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

export async function buildDailySummaryWorkbook(report: DailyReportView): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Caflow — Atas Kota Coffee & Space (Data simulasi)';
  wb.created = new Date();

  const summarySheet = wb.addWorksheet('Ringkasan Harian');
  addTitleBlock(
    summarySheet,
    `Ringkasan Laporan Harian — ${report.date} (WIB)`,
    `${report.datasetLabel} | Atas Kota Coffee & Space`,
  );
  styleHeaderRow(summarySheet.addRow(['Metrik', 'Nilai']));
  summarySheet.addRow(['Tanggal (WIB)', report.date]);
  summarySheet.addRow(['Label Dataset', report.datasetLabel]);
  summarySheet.addRow(['Transaksi Lunas', report.summary.paidTransactionCount]);
  summarySheet.addRow(['Total Item Terjual', report.summary.totalItemsSold]);
  summarySheet.addRow(['Penjualan Kotor (Rp)', report.summary.grossSalesIdr]);
  summarySheet.addRow(['Penjualan Tunai (Rp)', report.summary.cashSalesIdr]);
  summarySheet.addRow(['Penjualan Transfer (Rp)', report.summary.transferSalesIdr]);
  summarySheet.addRow(['Penjualan QRIS (Rp)', report.summary.qrisSalesIdr]);
  summarySheet.addRow(['Catatan Cakupan', report.metricsNotice]);
  summarySheet.columns = [{ width: 28 }, { width: 42 }];

  const menuSheet = wb.addWorksheet('Penjualan per Menu');
  addTitleBlock(menuSheet, `Penjualan per Menu — ${report.date} (WIB)`, report.datasetLabel);
  styleHeaderRow(menuSheet.addRow(['Kode Menu', 'Nama Menu', 'Jumlah Terjual', 'Penjualan Kotor (Rp)']));
  for (const row of report.itemsSoldByMenu) {
    menuSheet.addRow([row.menuCode, row.menuName, row.quantitySold, row.grossSalesIdr]);
  }
  menuSheet.columns = [{ width: 18 }, { width: 28 }, { width: 16 }, { width: 22 }];

  const usageSheet = wb.addWorksheet('Pemakaian Bahan');
  addTitleBlock(
    usageSheet,
    `Pemakaian Bahan Penjualan — ${report.date} (WIB)`,
    `${report.datasetLabel} | Dihitung dari resep transaksi lunas (tidak termasuk transfer gudang).`,
  );
  styleHeaderRow(usageSheet.addRow(['Kode Bahan', 'Nama Bahan', 'Terpakai (Penjualan)', 'Satuan Dasar']));
  for (const row of report.recipeUsage) {
    usageSheet.addRow([row.ingredientCode, row.ingredientName, row.usedQuantityBase, row.baseUnit]);
  }
  usageSheet.columns = [{ width: 18 }, { width: 28 }, { width: 22 }, { width: 14 }];

  const transferSheet = wb.addWorksheet('Transfer Gudang');
  addTitleBlock(
    transferSheet,
    `Transfer Gudang ke Operasional — ${report.date} (WIB)`,
    `${report.datasetLabel} | Terpisah dari pemakaian penjualan.`,
  );
  styleHeaderRow(
    transferSheet.addRow(['Kode Bahan', 'Nama Bahan', 'Total Ditransfer', 'Satuan Dasar', 'Frekuensi Transfer']),
  );
  for (const row of report.warehouseTransfers) {
    transferSheet.addRow([
      row.ingredientCode,
      row.ingredientName,
      row.transferredQuantityBase,
      row.baseUnit,
      row.transferCount,
    ]);
  }
  transferSheet.columns = [{ width: 18 }, { width: 28 }, { width: 18 }, { width: 14 }, { width: 18 }];

  const shiftSheet = wb.addWorksheet('Ringkasan Shift');
  addTitleBlock(shiftSheet, `Ringkasan Shift Ditutup — ${report.date} (WIB)`, report.datasetLabel);
  styleHeaderRow(
    shiftSheet.addRow([
      'Kode Shift',
      'Dibuka Oleh',
      'Waktu Buka (WIB)',
      'Ditutup Oleh',
      'Waktu Tutup (WIB)',
      'Transaksi Lunas',
      'Item Terjual',
      'Penjualan Kotor (Rp)',
      'Modal Awal (Rp)',
      'Kas Ekspektasi (Rp)',
      'Kas Fisik (Rp)',
    ]),
  );
  for (const s of report.closedShifts) {
    shiftSheet.addRow([
      s.shiftCode,
      s.openedBy,
      s.openedAtWib,
      s.closedBy ?? '-',
      s.closedAtWib ?? '-',
      s.summary.paidOrderCount,
      s.summary.totalItemsSold,
      s.summary.grossSalesIdr,
      s.openingCashIdr,
      s.summary.expectedCashIdr,
      s.summary.actualCashIdr ?? '',
    ]);
  }
  shiftSheet.columns = [
    { width: 20 },
    { width: 18 },
    { width: 24 },
    { width: 18 },
    { width: 24 },
    { width: 16 },
    { width: 14 },
    { width: 20 },
    { width: 16 },
    { width: 20 },
    { width: 16 },
  ];

  const arrayBuffer = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

export async function buildMonthlyRecapWorkbook(report: MonthlyReportView): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Caflow — Atas Kota Coffee & Space (Data simulasi)';
  wb.created = new Date();

  const recapSheet = wb.addWorksheet('Rekap Bulanan');
  addTitleBlock(
    recapSheet,
    `Rekap Bulanan — ${report.month} (WIB)`,
    `${report.datasetLabel} | Atas Kota Coffee & Space`,
  );
  styleHeaderRow(recapSheet.addRow(['Metrik', 'Nilai']));
  recapSheet.addRow(['Bulan (WIB)', report.month]);
  recapSheet.addRow(['Label Dataset', report.datasetLabel]);
  recapSheet.addRow(['Hari Aktif Penjualan', report.summary.activeDaysWithSales]);
  recapSheet.addRow(['Transaksi Lunas', report.summary.paidTransactionCount]);
  recapSheet.addRow(['Total Item Terjual', report.summary.totalItemsSold]);
  recapSheet.addRow(['Penjualan Kotor (Rp)', report.summary.grossSalesIdr]);
  recapSheet.addRow(['Penjualan Tunai (Rp)', report.summary.cashSalesIdr]);
  recapSheet.addRow(['Penjualan Transfer (Rp)', report.summary.transferSalesIdr]);
  recapSheet.addRow(['Penjualan QRIS (Rp)', report.summary.qrisSalesIdr]);
  recapSheet.addRow(['Catatan Cakupan', report.metricsNotice]);
  recapSheet.columns = [{ width: 28 }, { width: 42 }];

  const dailySheet = wb.addWorksheet('Rekap Harian');
  addTitleBlock(dailySheet, `Rincian per Hari — ${report.month} (WIB)`, report.datasetLabel);
  styleHeaderRow(
    dailySheet.addRow(['Tanggal (WIB)', 'Transaksi Lunas', 'Total Item Terjual', 'Penjualan Kotor (Rp)']),
  );
  for (const row of report.dailyBreakdown) {
    dailySheet.addRow([
      row.date,
      row.paidTransactionCount,
      row.totalItemsSold,
      row.grossSalesIdr,
    ]);
  }
  dailySheet.columns = [{ width: 18 }, { width: 18 }, { width: 18 }, { width: 22 }];

  const menuSheet = wb.addWorksheet('Penjualan per Menu');
  addTitleBlock(menuSheet, `Penjualan per Menu — ${report.month} (WIB)`, report.datasetLabel);
  styleHeaderRow(menuSheet.addRow(['Kode Menu', 'Nama Menu', 'Jumlah Terjual', 'Penjualan Kotor (Rp)']));
  for (const row of report.itemsSoldByMenu) {
    menuSheet.addRow([row.menuCode, row.menuName, row.quantitySold, row.grossSalesIdr]);
  }
  menuSheet.columns = [{ width: 18 }, { width: 28 }, { width: 16 }, { width: 22 }];

  const usageSheet = wb.addWorksheet('Pemakaian Bahan');
  addTitleBlock(
    usageSheet,
    `Pemakaian Bahan Penjualan — ${report.month} (WIB)`,
    `${report.datasetLabel} | Hanya pemakaian resep penjualan.`,
  );
  styleHeaderRow(usageSheet.addRow(['Kode Bahan', 'Nama Bahan', 'Terpakai (Penjualan)', 'Satuan Dasar']));
  for (const row of report.recipeUsage) {
    usageSheet.addRow([row.ingredientCode, row.ingredientName, row.usedQuantityBase, row.baseUnit]);
  }
  usageSheet.columns = [{ width: 18 }, { width: 28 }, { width: 22 }, { width: 14 }];

  const transferSheet = wb.addWorksheet('Transfer Gudang');
  addTitleBlock(
    transferSheet,
    `Transfer Gudang ke Operasional — ${report.month} (WIB)`,
    `${report.datasetLabel} | Terpisah dari pemakaian penjualan.`,
  );
  styleHeaderRow(
    transferSheet.addRow(['Kode Bahan', 'Nama Bahan', 'Total Ditransfer', 'Satuan Dasar', 'Frekuensi Transfer']),
  );
  for (const row of report.warehouseTransfers) {
    transferSheet.addRow([
      row.ingredientCode,
      row.ingredientName,
      row.transferredQuantityBase,
      row.baseUnit,
      row.transferCount,
    ]);
  }
  transferSheet.columns = [{ width: 18 }, { width: 28 }, { width: 18 }, { width: 14 }, { width: 18 }];

  const arrayBuffer = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}
