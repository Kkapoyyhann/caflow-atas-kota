import React, { useState } from 'react';
import { api, ApiClientError, type AuthUser, type UserRole } from '../api/client';
import { IconBrandMark } from '../components/Icons';

interface LoginPageProps {
  onLoginSuccess: (user: AuthUser) => void;
}

interface DemoAccountOption {
  username: string;
  password: string;
  displayName: string;
  role: UserRole;
  roleLabel: string;
  accessSummary: string;
}

const DEMO_ACCOUNTS: DemoAccountOption[] = [
  {
    username: 'owner',
    password: 'caflow-owner',
    displayName: 'Rina (Owner)',
    role: 'owner',
    roleLabel: 'Owner',
    accessSummary: 'Akses penuh: Laporan, Ekspor Excel, Gudang, Kasir, Kitchen & Reset Demo',
  },
  {
    username: 'kasir1',
    password: 'caflow-kasir',
    displayName: 'Budi (Kasir 1)',
    role: 'cashier',
    roleLabel: 'Kasir',
    accessSummary: 'Buka/tutup shift sendiri, checkout POS & pembayaran (tanpa akses Laporan)',
  },
  {
    username: 'kasir2',
    password: 'caflow-kasir',
    displayName: 'Sari (Kasir 2)',
    role: 'cashier',
    roleLabel: 'Kasir',
    accessSummary: 'Kasir kedua untuk menguji proteksi Anti-IDOR antar shift & pesanan',
  },
  {
    username: 'kitchen',
    password: 'caflow-kitchen',
    displayName: 'Dina (Barista & Kitchen)',
    role: 'kitchen',
    roleLabel: 'Kitchen',
    accessSummary: 'Antrean tiket dapur & transfer stok gudang ke operasional',
  },
  {
    username: 'gudang',
    password: 'caflow-gudang',
    displayName: 'Dimas (Staf Gudang)',
    role: 'warehouse',
    roleLabel: 'Staf Gudang',
    accessSummary: 'Penerimaan stok supplier (RCV) & transfer gudang ke operasional (TRF)',
  },
];

export function LoginPage({ onLoginSuccess }: LoginPageProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submitCredentials(userInput: string, passInput: string) {
    setSubmitting(true);
    setError(null);
    try {
      const res = await api.login({ username: userInput, password: passInput });
      onLoginSuccess(res.user);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal masuk ke sistem. Pastikan server lokal sedang berjalan.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  function handleFormSubmit(event: React.FormEvent) {
    event.preventDefault();
    void submitCredentials(username, password);
  }

  function handleQuickDemoLogin(account: DemoAccountOption) {
    setUsername(account.username);
    setPassword(account.password);
    void submitCredentials(account.username, account.password);
  }

  return (
    <div className="login-page">
      <div className="login-shell">
        <section className="login-card" aria-label="Masuk ke Caflow">
          <div className="login-brand">
            <div className="brand-mark login-brand-mark">
              <IconBrandMark size={22} />
            </div>
            <div>
              <h1 className="login-title">Caflow</h1>
              <p className="login-subtitle">Atas Kota Coffee &amp; Space • Patemon, Semarang</p>
            </div>
          </div>

          <p className="login-lead">
            Masuk menggunakan akun staf atau owner. Hak akses dan kepemilikan transaksi diverifikasi
            langsung di server menggunakan sesi <code className="mono">HttpOnly</code>.
          </p>

          {error && (
            <div className="alert alert-error" role="alert">
              {error}
            </div>
          )}

          <form className="form-stack" onSubmit={handleFormSubmit}>
            <div className="form-field">
              <label htmlFor="login-username">Username</label>
              <input
                id="login-username"
                type="text"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Contoh: owner, kasir1, kitchen"
                disabled={submitting}
                required
              />
            </div>

            <div className="form-field">
              <label htmlFor="login-password">Password</label>
              <input
                id="login-password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Masukkan password akun"
                disabled={submitting}
                required
              />
            </div>

            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? 'Memverifikasi...' : 'Masuk ke Caflow'}
            </button>
          </form>
        </section>

        <section className="login-demo-panel" aria-label="Akun Demo Cepat">
          <div className="login-demo-header">
            <span className="badge badge-sim">Akun Demo Simulasi</span>
            <h2>Coba Langsung Berdasarkan Peran (RBAC)</h2>
            <p>
              Klik salah satu akun di bawah untuk langsung masuk dan menguji perbedaan hak akses
              antara Owner, Kasir, dan Kitchen.
            </p>
          </div>

          <div className="demo-account-grid">
            {DEMO_ACCOUNTS.map((account) => (
              <button
                key={account.username}
                type="button"
                className="demo-account-btn"
                disabled={submitting}
                onClick={() => handleQuickDemoLogin(account)}
              >
                <div className="demo-account-top">
                  <strong>{account.displayName}</strong>
                  <span className={`badge role-badge-${account.role}`}>{account.roleLabel}</span>
                </div>
                <span className="demo-account-creds mono">
                  {account.username} / {account.password}
                </span>
                <span className="demo-account-desc">{account.accessSummary}</span>
              </button>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
