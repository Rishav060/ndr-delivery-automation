/** One JSON object per line. Pass only ids, counts and statuses: never names, phones, addresses or keys. */
export function log(event: string, fields: Record<string, string | number | boolean | null> = {}) {
  if (process.env.LOG_SILENT) return;
  console.log(JSON.stringify({ at: new Date().toISOString(), event, ...fields }));
}
