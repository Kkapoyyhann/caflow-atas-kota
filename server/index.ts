import { openDatabase } from './db/connection.js';
import { runMigrations } from './db/migrate.js';
import { createApp } from './app.js';

async function startServer() {
  const host = process.env.CAFLOW_HOST ?? '127.0.0.1';
  const port = Number(process.env.PORT ?? process.env.CAFLOW_PORT ?? 3001);

  const db = openDatabase();
  await runMigrations(db);

  const app = createApp(db);

  const server = app.listen(port, host, () => {
    console.log(`Caflow API berjalan di http://${host}:${port} (Data simulasi)`);
  });

  function shutdown() {
    server.close(() => {
      db.close();
      process.exit(0);
    });
  }

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

void startServer().catch((err) => {
  console.error('Gagal menjalankan server Caflow:', err);
  process.exit(1);
});
