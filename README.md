# Caflow — Sistem Operasional & Penelusuran Stok Kafe

**Caflow** adalah prototipe aplikasi web operasional untuk **Atas Kota Coffee & Space** yang menghubungkan pencatatan stok gudang, stok operasional bar/dapur, kasir, antrean dapur (*kitchen*), shift, hingga laporan harian berbasis zona waktu **WIB (`Asia/Jakarta`)**.

Proyek ini berangkat dari kebutuhan nyata di lapangan: bahan baku yang berpindah dari gudang ke area bar atau dapur sering kali sulit ditelusuri kembali saat mencocokkan stok harian dengan angka penjualan. Caflow menyatukan pencatatan perpindahan bahan dan pemakaian resep penjualan dalam satu alur data yang konsisten.

> **Catatan Data:** Proyek ini merupakan prototipe akademik. Seluruh daftar menu, harga, takaran resep, saldo stok, alias staf, dan transaksi pembayaran menggunakan **Data simulasi** — tidak ada catatan operasional rahasia kafe yang disimpan di repositori ini.

---

## Fitur Utama

* **Inventori Gudang & Operasional**
  * Memisahkan saldo **Gudang** dan **Stok Operasional** secara berdampingan, lengkap dengan tampilan stok tereservasi dan stok siap jual (*tersedia*).
  * Pencatatan **Penerimaan Gudang** dan **Transfer Gudang → Operasional** dengan atribusi bagian penerima (**Barista** atau **Kitchen**) serta satu kode referensi audit (`TRF-...` / `RCV-...`).
  * Konversi satuan otomatis (`kg → g`, `L → ml`) dengan validasi satuan dan penolakan angka pecahan untuk satuan `pcs`.
  * Transaksi atomik (`BEGIN IMMEDIATE`) dan proteksi idempotensi (`requestId`) untuk mencegah pemotongan ganda atau saldo negatif.
* **Shift & Kasir (POS Simulasi)**
  * Pembukaan dan penutupan shift kasir; shift tidak dapat ditutup selama masih ada pembayaran tertunda, dan ringkasan angka saat penutupan disimpan sebagai *snapshot* permanen.
  * Katalog harga dan resep dikelola dari server. Saat *checkout*, sistem membekukan harga/resep dan mereservasi stok operasional secara atomik agar dua pesanan bersamaan tidak dapat mengambil porsi terakhir yang sama.
  * Mendukung pembayaran simulasi **Tunai** (dengan hitung kembalian otomatis), **Transfer**, dan **QRIS**. Pembayaran gagal/batal melepaskan reservasi stok tanpa mencatat omzet maupun tiket dapur.
* **Antrean Kitchen & Bar**
  * Tiket dapur (`KTC-...`) dibuat otomatis untuk pesanan lunas dan bergerak berurutan: `Menunggu → Diproses → Siap → Selesai`, lengkap dengan waktu perpindahan (WIB) dan alias petugas, tanpa pernah memotong stok ulang.
* **Laporan Harian WIB & Ekspor Excel**
  * Ringkasan transaksi lunas, total item terjual, penjualan kotor, penjualan per menu, serta pemakaian bahan dari resep — dipisahkan secara tegas dari mutasi transfer gudang.
  * Unduhan **Excel (`.xlsx`)** untuk *Detail Penjualan Harian*, *Ringkasan Harian*, dan *Rekap Bulanan* yang bersumber dari fungsi perhitungan yang sama dengan tampilan layar.

---

## Teknologi yang Digunakan

| Lapisan | Teknologi |
| :--- | :--- |
| **Runtime** | Node.js `v24.21.0` (`>= 24.0.0`, memakai driver SQLite bawaan `node:sqlite`) |
| **Frontend** | React 19, TypeScript, Vite 6, CSS biasa (*Alabaster & Deep Burgundy*), font *self-hosted* (`Plus Jakarta Sans`, `Fraunces`, `JetBrains Mono`) |
| **Backend** | Express 4 (satu proses API + penyajian build klien pada mode produksi) |
| **Database** | SQLite di disk (`data/caflow.sqlite`, tidak masuk Git), *parameterized SQL*, *foreign keys*, *unique constraints*, dan `CHECK (quantity >= 0)` |
| **Ekspor** | `exceljs` |
| **Pengujian** | `node:test` + `tsx` terhadap database SQLite sementara yang terisolasi |

---

## Struktur Proyek

```text
caflow/
├── client/                      # Aplikasi web React + TypeScript + Vite
│   └── src/
│       ├── api/                 # Klien HTTP API
│       ├── components/          # Komponen bersama (Modal aksesibel, ikon SVG)
│       ├── pages/               # InventoryPage, CashierPage, KitchenPage, ShiftPage, ReportPage
│       └── styles/              # Stylesheet utama (responsif desktop & mobile)
├── server/                      # Express API, migrasi SQLite, dan layanan bisnis
│   ├── db/
│   │   ├── connection.ts        # Koneksi node:sqlite & helper transaksi BEGIN IMMEDIATE
│   │   ├── migrate.ts           # Runner migrasi SQL berversi
│   │   ├── migrations/          # 001–003 skema inventori, mutasi, shift, POS, kitchen
│   │   └── seed.ts              # Seed data simulasi idempoten
│   ├── routes/                  # HTTP handler tipis (/api/*)
│   ├── services/                # Aturan transaksi: inventory, shift, cashier, kitchen, report, excel
│   └── utils/                   # Konversi satuan, zona waktu WIB, kode referensi, error
├── tests/                       # Tes integrasi DB, HTTP, konkurensi, dan validasi Excel
└── .github/workflows/ci.yml     # Pipeline CI (typecheck, migrasi/seed, test, build)
```

---

## Memulai di Lokal

> **Catatan Windows PowerShell:** Jika `npm` terblokir oleh *PowerShell Execution Policy* (`npm.ps1 cannot be loaded`), jalankan menggunakan **`npm.cmd`** seperti pada contoh berikut. Di macOS/Linux atau Git Bash, cukup gunakan `npm`.

```powershell
# 1. Pasang dependensi sesuai lockfile
npm.cmd ci

# 2. Jalankan migrasi database SQLite
npm.cmd run db:migrate

# 3. Isi katalog & saldo awal simulasi (aman dijalankan berulang / idempoten)
npm.cmd run db:seed

# 4. Jalankan mode pengembangan (API localhost:3001 + UI localhost:5173)
npm.cmd run dev
```

Setelah server berjalan, buka **`http://127.0.0.1:5173`** di browser.

Untuk menjalankan versi build produksi dalam satu proses:

```powershell
npm.cmd run build
npm.cmd start
```

Lalu buka **`http://127.0.0.1:3001`**. Secara default server hanya mengikat ke `127.0.0.1` (`localhost`). Lokasi file SQLite dapat diatur lewat variabel lingkungan `CAFLOW_DB_PATH` (lihat `.env.example`).

---

## Data Simulasi & Contoh Alur Penggunaan

Perintah `npm.cmd run db:seed` bersifat **idempoten** (menjalankannya ulang tidak menggandakan saldo). Data bawaan menyertakan katalog bahan dan menu simulasi, termasuk pasangan uji sederhana:

* **Biji Kopi House Blend** (`ING-BEANS-01`): saldo awal `2.000 g` di Gudang dan `0 g` di Operasional.
* **Americano Demo** (`MNU-AMERICANO-01`): harga `Rp15.000` dengan resep `18 g` biji kopi per gelas.
* Katalog tambahan: Susu UHT Full Cream, Sirup Gula Aren, Gelas Cup 12oz, Bubuk Matcha, Croissant Butter, serta menu pendukungnya.

**Contoh alur penelusuran end-to-end:**
1. **Inventori**: Transfer `1 kg` Biji Kopi House Blend ke **Barista** → saldo menjadi `1.000 g` Gudang dan `1.000 g` Operasional, tercatat sebagai dua baris mutasi berpasangan (`transfer_out` dan `transfer_in`) dalam satu referensi `TRF-...`.
2. **Shift & Kasir**: Buka shift, lalu *checkout* `2` gelas Americano Demo (`Rp30.000`) → `36 g` direservasi (`964 g` tersedia). Setelah pembayaran simulasi dikonfirmasi, reservasi menjadi `0 g`, stok Operasional menjadi `964 g`, Gudang tetap `1.000 g`, dan terbentuk satu tiket dapur (`KTC-...`).
3. **Kitchen**: Perbarui status tiket `Menunggu → Diproses → Siap → Selesai` — stok operasional tetap `964 g`.
4. **Laporan**: Pilih tanggal WIB terkait → menampilkan `1` transaksi lunas, `2` item terjual, `Rp30.000` penjualan kotor, dan `36 g` pemakaian resep (terpisah dari transfer `1.000 g`), cocok dengan hasil ekspor `.xlsx`.

---

## Pengujian & Verifikasi

```powershell
# Periksa tipe TypeScript (server & client)
npm.cmd run typecheck

# Jalankan seluruh tes integrasi & transaksi pada database SQLite sementara
npm.cmd test

# Build produksi (dist/server & dist/client)
npm.cmd run build
```

Ringkasan cakupan pengujian di direktori `tests/`:
* `01-migrations-and-seed.test.ts` — idempotensi migrasi & seed ganda, endpoint `/api/health` & `/api/inventory`, serta persistensi data.
* `02-inventory-transfer.test.ts` — transfer gudang ke operasional, retry idempoten (`requestId`), penolakan saldo tidak cukup, konversi unit `kg`/`L`, serta validasi satuan dan pecahan `pcs`.
* `03-cashier-payment-kitchen.test.ts` — reservasi stok saat *checkout*, blokir tutup shift dengan pembayaran tertunda, konfirmasi pembayaran idempoten, pelepasan reservasi saat pembayaran gagal, transisi tiket dapur, dan *snapshot* tutup shift.
* `04-reports-and-excel.test.ts` — pengelompokan tanggal WIB termasuk batas tengah malam (`00:05 WIB`), pemisahan transfer vs pemakaian resep, dan verifikasi isi sel file `.xlsx` dengan `exceljs`.
* `05-e2e-concurrency-and-restart.test.ts` — alur HTTP penuh, dua *checkout* paralel untuk porsi terakhir yang tersedia, dan persistensi data setelah server dimulai ulang.

---

## Ruang Lingkup & Batasan

* **Pembayaran simulasi**: Tidak terhubung ke *payment gateway*, QRIS resmi, atau perangkat EDC.
* **Metrik laporan**: Menampilkan penjualan kotor (omzet) dan pemakaian bahan berdasarkan resep; belum menghitung HPP, harga beli bahan, biaya operasional, pajak, atau laba bersih.
* **Identitas petugas**: Menggunakan alias staf simulasi untuk jejak pencatatan, belum mencakup sistem autentikasi akun dan kontrol akses berbasis peran (RBAC).
* **Lingkungan jalan**: Dioptimalkan untuk pemakaian lokal (`localhost`) dengan satu proses server dan satu file SQLite.
