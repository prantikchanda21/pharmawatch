import { ready } from './bootstrap';

export function warmDatabase() {
  ready().catch((error) =>
    console.error(
      'PharmaWatch database warm-up failed; will retry on first request.',
      error instanceof Error ? error.message : error,
    ),
  );
}
