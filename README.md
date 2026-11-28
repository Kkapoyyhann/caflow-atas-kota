# Caflow — Prototipe Operasional Atas Kota Coffee & Space

> **Catatan:** Seluruh data menu, harga, resep, saldo stok, alias karyawan, dan pembayaran di proyek ini adalah **Data simulasi** untuk keperluan tugas proyek kelompok universitas. Tidak ada catatan operasional rahasia kafe yang dikumpulkan atau disimpan.

## 1. Tujuan & Latar Belakang

Caflow adalah prototipe aplikasi web lokal untuk membantu alur operasional **Atas Kota Coffee & Space** (Indonesia). Berdasarkan hasil wawancara kelompok kami dengan staf kafe, salah satu kendala nyata di lapangan adalah **bahan baku yang diambil dari gudang menuju bar atau dapur sulit ditelusuri** — sehingga menyulitkan pencocokan stok harian dengan penjualan.

Prototipe ini mendemonstrasikan alur utuh dari hulu ke hilir:

1. **Gudang → Operasional (Inventori)**: Staf gudang mencatat penerimaan stok dan mentransfer bahan ke bagian **Barista** atau **Kitchen** dengan referensi tunggal dalam satu transaksi atomik.
2. **Kasir & Pembayaran Simulasi**: Kasir membuka shift, memproses checkout (reservasi stok operasional secara atomik), lalu menyelesaikan pembayaran simulasi (Tunai, Transfer, atau QRIS).
3. **Kitchen / Bar**: Tiket dapur dibuat otomatis hanya untuk pesanan lunas dan bergerak berurutan `Menunggu → Diproses → Siap → Selesai` tanpa pernah memotong stok dua kali.
4. **Laporan Owner (WIB)**: Pemilik dapat menelusuri transaksi lunas, penjualan kotor, pemakaian bahan berdasarkan resep (terpisah dari transfer gudang), ringkasan tutup shift, serta mengunduh laporan Excel harian dan rekap bulanan.

---

## 2. Stack & Lingkungan Terverifikasi

* **Runtime terverifikasi**: Node.js `v24.21.0` (`>=24.0.0`, memakai driver **`node:sqlite`** bawaan tanpa kompilasi C++ tambahan)
* **Package manager**: `npm` `11.19.0` (satu `package.json` & `package-lock.json`)
* **Frontend**: React 19, TypeScript, Vite 6, CSS biasa bertema *Alabaster & Deep Burgundy* (`#790D16`), serta font *self-hosted* (`Plus Jakarta Sans`, `Fraunces`, `JetBrains Mono` via `@fontsource-variable/*`) agar tetap tampil optimal saat offline (`client/`)
* **Backend**: Satu proses Express API + TypeScript (`server/`)
* **Database**: SQLite tersimpan di disk (`data/caflow.sqlite`, tidak masuk Git), memakai *parameterized SQL*, *foreign keys*, *unique business codes*, dan *nonnegative balance checks*
* **Ekspor Excel**: `exceljs` (sumber perhitungan yang sama dengan layar Laporan)
* **Zona waktu**: Timestamp disimpan dalam **UTC** dan ditampilkan serta dikelompokkan dalam **WIB (`Asia/Jakarta`, UTC+7)**

---

## 3. Cara Menjalankan Lokal (Termasuk Windows PowerShell)

> **Catatan Windows PowerShell:** Jika `npm` diblokir oleh *PowerShell Execution Policy* (`npm.ps1 cannot be loaded`), gunakan **`npm.cmd`** seperti pada contoh di bawah. Di macOS/Linux atau Git Bash, ganti `npm.cmd` dengan `npm`.

```powershell
# 1. Pasang dependensi sesuai lockfile
npm.cmd ci

# 2. Jalankan migrasi database SQLite berversi
npm.cmd run db:migrate

# 3. Isi data simulasi (aman dijalankan berulang / idempoten)
npm.cmd run db:seed

# 4. Jalankan mode pengembangan (API di localhost:3001 + UI di localhost:5173)
npm.cmd run dev
```

Buka browser ke:
* **Mode pengembangan**: `http://127.0.0.1:5173` (atau `http://localhost:5173`)
* **Mode produksi (satu proses)**:
  ```powershell
  npm.cmd run build
  npm.cmd start
  ```
  Lalu buka `http://127.0.0.1:3001`.

Aplikasi mengikat ke `127.0.0.1` (`localhost`) secara default. Lokasi file database bisa diubah melalui variabel lingkungan `CAFLOW_DB_PATH` (lihat `.env.example`).

---

## 4. Data Simulasi & Fixture Penerimaan

Perintah `npm.cmd run db:seed` bersifat **idempoten** (menjalankannya dua kali tidak menggandakan saldo). Fixture utama untuk verifikasi demo kelas:

* **Bahan uji utama**: `Biji Kopi House Blend` (`ING-BEANS-01`)
  * Saldo awal **Gudang**: `2.000 g`
  * Saldo awal **Operasional**: `0 g`
* **Menu uji utama**: `Americano Demo` (`MNU-AMERICANO-01`)
  * Harga simulasi: **`Rp15.000`**
  * Resep sederhana untuk verifikasi: **`18 g`** Biji Kopi House Blend per gelas
* Katalog simulasi tambahan (Susu UHT Full Cream, Sirup Gula Aren, Gelas Cup 12oz, Bubuk Matcha, Croissant, serta menu pendukung) juga disediakan agar layar Kasir dan Inventori realistis.

---

## 5. Perintah Verifikasi

```powershell
# Pemeriksaan tipe TypeScript (server & client)
npm.cmd run typecheck

# Tes integrasi database & HTTP (memakai database SQLite sementara yang terisolasi)
npm.cmd test

# Build produksi (dist/server & dist/client)
npm.cmd run build

# Verifikasi idempotensi migrasi dan seed
npm.cmd run db:migrate; npm.cmd run db:seed; npm.cmd run db:migrate; npm.cmd run db:seed
```

Cakupan tes otomatis di `tests/`:
* `tests/01-migrations-and-seed.test.ts`: Idempotensi migrasi & seed ganda, endpoint `/api/health` & `/api/inventory`, persistensi setelah buka ulang DB.
* `tests/02-inventory-transfer.test.ts`: Transfer `1 kg` biji kopi ke Barista (`1.000 g / 1.000 g`), retry dengan `requestId` yang sama tanpa pemotongan ganda, penolakan transfer `1.001 g`, penerimaan gudang, konversi `kg`/`L`, serta penolakan satuan tidak cocok & pecahan `pcs`.
* `tests/03-cashier-payment-kitchen.test.ts`: Checkout 2 Americano Demo (`36 g` reservasi, `964 g` tersedia), blokir tutup shift saat ada pembayaran tertunda, validasi uang tunai kurang, konfirmasi pembayaran idempoten, alur Kitchen tanpa potong stok ulang, pelepasan reservasi pada pembayaran gagal, dan snapshot tutup shift.
* `tests/04-reports-and-excel.test.ts`: Laporan harian WIB, pemisahan transfer vs pemakaian resep, transaksi tepat setelah tengah malam WIB (`00:05 WIB`), serta pembacaan balik file `.xlsx` dengan `exceljs` untuk mencocokkan nilai sel dengan API.
* `tests/05-e2e-concurrency-and-restart.test.ts`: Alur HTTP penuh, dua checkout paralel memperebutkan porsi terakhir (`18 g`), serta persistensi penuh setelah server dimatikan dan dinyalakan kembali.

---

## 6. Naskah Presentasi 3 Menit (Demo Kelas)

1. **Pembukaan & Konteks (25 detik)** — Buka layar **Inventori**. Jelaskan label **Data simulasi** dan tunjukkan saldo awal **Biji Kopi House Blend**: **Gudang `2.000 g`**, **Operasional `0 g`**.
2. **Transfer Gudang ke Barista (50 detik)** — Pada form Transfer di samping tabel stok:
   * Pilih `Biji Kopi House Blend`, isi jumlah **`1`**, satuan **`kg`**, bagian penerima **`Barista`**, pencatat `Gudang - Dimas`, lalu klik **Catat Transfer**.
   * Tunjukkan referensi tunggal (`TRF-...`), saldo langsung berubah menjadi **Gudang `1.000 g`** dan **Operasional `1.000 g`**, serta muncul dua baris mutasi berpasangan (`transfer_out -1.000 g` dan `transfer_in +1.000 g`) di Riwayat Mutasi.
   * Coba kirim transfer **`1.001 g`** -> sistem menolak dengan pesan Bahasa Indonesia dan mempertahankan isian form serta saldo `1.000 g / 1.000 g`.
3. **Shift, Kasir & Pembayaran Simulasi (55 detik)** — Buka tab **Shift** -> klik **Buka Shift Kasir**. Pindah ke **Kasir**, tambahkan **2× Americano Demo** (`Rp30.000`), klik **Checkout**.
   * Jelaskan bahwa saat menunggu pembayaran, **`36 g`** direservasi sehingga tersedia **`964 g`**.
   * Pilih **Tunai**, masukkan `Rp50.000` (kembalian `Rp20.000`), klik **Konfirmasi Pembayaran Lunas**.
   * Tunjukkan nomor tiket dapur (`KTC-...`) dan saldo Operasional kini **`964 g`** (reservasi `0 g`, Gudang tetap **`1.000 g`**).
4. **Antrean Kitchen (20 detik)** — Pindah ke tab **Kitchen**, majukan tiket `Menunggu → Diproses → Siap → Selesai` dengan alias `Barista - Raka`. Jelaskan waktu perpindahan tersimpan dan stok tetap **`964 g`**.
5. **Laporan Owner WIB & Excel (30 detik)** — Pindah ke tab **Laporan**, tunjukkan tanggal WIB hari ini: **1 transaksi lunas**, **2 gelas**, **`Rp30.000` penjualan kotor**, dan **`36 g` pemakaian resep** — terpisah jelas dari **transfer gudang `1.000 g`**. Klik **Unduh Ringkasan Harian (.xlsx)** untuk menunjukkan angka Excel identik dengan layar.

---

## 7. Kontribusi yang Dapat Saya Jelaskan

> **Catatan Kepengarangan:** Bagian ini merangkum bukti implementasi kode dan pengujian yang dapat didemonstrasikan; nama dan pembagian kontributor silakan diisi dan dikonfirmasi langsung oleh anggota kelompok sebelum pengumpulan.
> * Kontributor / NIM: *(isi oleh anggota kelompok)*

Fokus utama yang mudah ditelusuri di GitHub adalah alur **penerimaan & transfer stok Gudang → Operasional beserta verifikasinya**:

* **Antarmuka formulir & tampilan saldo berdampingan**: [`client/src/pages/InventoryPage.tsx`](client/src/pages/InventoryPage.tsx) — menampilkan saldo Gudang vs. Operasional tepat di sebelah input jumlah, memakai `requestId` untuk mencegah pengiriman ganda, menonaktifkan tombol saat menyimpan, dan mempertahankan nilai valid jika terjadi error.
* **Konversi satuan tunggal & validasi ketat**: [`server/utils/units.ts`](server/utils/units.ts) — fungsi `convertToBaseUnit()` mengonversi `kg`/`L` satu kali ke satuan dasar integer (`g`/`ml`/`pcs`) serta menolak satuan tidak kompatibel maupun pecahan `pcs`.
* **Transaksi atomik Gudang → Operasional**: [`server/services/inventoryService.ts`](server/services/inventoryService.ts) — fungsi `transferWarehouseToOperations()` menjalankan pengecekan idempotensi `request_id`, verifikasi kecukupan saldo gudang, pengurangan gudang, penambahan operasional, dan pencatatan dua baris mutasi (`transfer_out` & `transfer_in`) dengan satu `reference_code` di dalam satu transaksi `BEGIN IMMEDIATE`.
* **Skema proteksi tingkat database**: [`server/db/migrations/001_initial_inventory_and_catalog.sql`](server/db/migrations/001_initial_inventory_and_catalog.sql) dan [`server/db/migrations/002_stock_movements.sql`](server/db/migrations/002_stock_movements.sql) — constraint `CHECK (quantity >= 0)`, `FOREIGN KEY`, dan `UNIQUE (request_id, movement_type)`.
* **Verifikasi otomatis**: [`tests/02-inventory-transfer.test.ts`](tests/02-inventory-transfer.test.ts) dan [`tests/05-e2e-concurrency-and-restart.test.ts`](tests/05-e2e-concurrency-and-restart.test.ts) — memverifikasi transfer `1 kg`, retry idempoten, penolakan `1.001 g`, balapan checkout porsi terakhir, dan persistensi setelah restart server.

---

## 8. Keterbatasan yang Diketahui

* **Pembayaran bersifat simulasi**: Tidak terhubung ke payment gateway, QRIS asli, atau mesin EDC.
* **Cakupan metrik laporan**: Laporan hanya menghitung penjualan kotor (omzet) dan pemakaian bahan berbasis resep — tidak menghitung HPP, harga beli bahan, biaya sewa, gaji, atau laba bersih.
* **Autentikasi sederhana**: Aplikasi memakai alias demo staf untuk jejak audit kelas, belum dilengkapi login kata sandi atau kontrol akses berbasis peran (RBAC).
* **Skala penerapan**: Dirancang untuk demo kelas di `localhost` dengan satu proses backend dan satu file SQLite lokal.
