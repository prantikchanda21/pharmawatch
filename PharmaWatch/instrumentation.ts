// Warm the database as soon as a server instance starts, before the first request.
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { warmDatabase } = await import('./lib/warmup');
    warmDatabase();
  }
}
