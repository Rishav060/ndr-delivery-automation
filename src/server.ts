import { recoverInterrupted } from './actions.ts';
import { createApp } from './app.ts';
import { Conversations } from './conversations.ts';
import { openDb } from './db.ts';
import { config, requireApiKey } from './env.ts';
import { log } from './log.ts';
import { TmsClient } from './tms/client.ts';

export async function startServer(o: { baseUrl: string; apiKey: string; dataDir?: string; databaseUrl?: string; mock?: boolean }) {
  const local = ['127.0.0.1', 'localhost'].includes(config.host);
  if (!local && !config.consolePassword) throw new Error('Set CONSOLE_PASSWORD before exposing the console');

  const tms = new TmsClient({ baseUrl: o.baseUrl, apiKey: o.apiKey });
  const db = await openDb(o.databaseUrl, o.dataDir);
  const interrupted = await recoverInterrupted(db);
  if (interrupted.length) log('writes_marked_uncertain', { count: interrupted.length });

  const chats = new Conversations(db, tms);
  const autoStart = Number(process.env.AUTO_START ?? 100);
  const evalTmsUrl = process.env.EVAL_HOOKS === '1' ? config.tmsBaseUrl : undefined;
  const app = createApp(db, tms, chats, { password: config.consolePassword, mock: o.mock, autoStart, evalTmsUrl });
  const server = app.listen(config.port, config.host, () =>
    log('listening', { url: `http://${local ? 'localhost' : config.host}:${config.port}`, tms: o.mock ? 'MOCK' : 'sandbox' }));

  const pollMinutes = Number(process.env.POLL_MINUTES ?? 10); // the brief asks for contact within 30 minutes
  const reminderMinutes = Number(process.env.REMINDER_MINUTES ?? 30);
  if (pollMinutes > 0) { void app.runSync(); setInterval(() => void app.runSync(), pollMinutes * 60_000).unref(); }
  setInterval(() => void chats.sweep(reminderMinutes).catch(() => log('sweep_failed')), 60_000).unref();

  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => { server.close(); db.close().finally(() => process.exit(0)); });
  }
}

if (process.argv[1]?.endsWith('server.ts')) {
  await startServer({ baseUrl: config.tmsBaseUrl, apiKey: requireApiKey(), databaseUrl: config.databaseUrl });
}
