/** Loads .env (if present) and returns settings. Secrets are never logged. */
try { process.loadEnvFile('.env'); } catch (e) {
  if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
}

export const config = {
  tmsBaseUrl: process.env.TMS_BASE_URL || 'https://d2fx6o52qv8n2b.cloudfront.net',
  tmsApiKey: process.env.TMS_API_KEY || '',
  databaseUrl: process.env.DATABASE_URL || '',
  port: Number(process.env.PORT || 3000),
  host: process.env.HOST || '127.0.0.1',
  consolePassword: process.env.CONSOLE_PASSWORD || '',
};

export function requireApiKey(): string {
  if (!config.tmsApiKey) throw new Error('TMS_API_KEY is not set. Run: npm run tenant');
  return config.tmsApiKey;
}
