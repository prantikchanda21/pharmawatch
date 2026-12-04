import {
  createHmac,
  randomBytes,
  timingSafeEqual,
  createHash,
} from 'node:crypto';
import { z, ZodError } from 'zod';
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export function apiError(err: unknown) {
  if (err instanceof ZodError)
    return Response.json(
      {
        error: 'Check the highlighted fields.',
        fields: err.flatten().fieldErrors,
      },
      { status: 422 },
    );
  if (err instanceof HttpError)
    return Response.json({ error: err.message }, { status: err.status });
  console.error(
    'PharmaWatch request failed:',
    err instanceof Error
      ? `${(err as { code?: string }).code ?? err.name} ${err.message}`
      : 'Unknown error',
  );
  return Response.json(
    {
      error:
        'The request could not be completed. Check database connectivity and migrations.',
    },
    { status: 503 },
  );
}
export async function jsonBody(req: Request, max = 24000): Promise<unknown> {
  if (!req.headers.get('content-type')?.includes('application/json'))
    throw new HttpError(415, 'Send application/json.');
  const reader = req.body?.getReader();
  if (!reader) throw new HttpError(400, 'Empty request.');
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      throw new HttpError(413, 'Input is too long.');
    }
    chunks.push(value);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'Invalid JSON.');
  }
}
export function hash(value: string) {
  return createHash('sha256').update(value).digest('hex');
}
/** CSRF guard: the browser's Origin must match the host it actually addressed. */
function sameOrigin(req: Request, origin: string) {
  let host: string;
  try {
    host = new URL(origin).host;
  } catch {
    return false;
  }
  const allowed = new Set<string>([new URL(req.url).host]);
  for (const name of ['x-forwarded-host', 'host']) {
    const value = req.headers.get(name)?.split(',')[0]?.trim();
    if (value) allowed.add(value);
  }
  for (const url of [
    process.env.NEXT_PUBLIC_APP_URL,
    process.env.VERCEL_URL && 'https://' + process.env.VERCEL_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL &&
      'https://' + process.env.VERCEL_PROJECT_PRODUCTION_URL,
    process.env.VERCEL_BRANCH_URL && 'https://' + process.env.VERCEL_BRANCH_URL,
  ])
    if (url)
      try {
        allowed.add(new URL(url).host);
      } catch {}
  return allowed.has(host);
}
const buckets = new Map<string, { count: number; until: number }>();
export async function guardWrite(req: Request) {
  const origin = req.headers.get('origin');
  if (origin && !sameOrigin(req, origin))
    throw new HttpError(403, 'Origin blocked.');
  const endpoint = new URL(req.url).pathname;
  const limit = endpoint.endsWith('/login')
    ? 8
    : endpoint.endsWith('/extract')
      ? 90
      : 40;
  const ip =
    req.headers.get('x-vercel-forwarded-for')?.split(',')[0] ||
    req.headers.get('x-real-ip') ||
    'local';
  const key = 'pw:' + hash(ip + endpoint + Math.floor(Date.now() / 60000));
  const url = process.env.UPSTASH_REDIS_REST_URL,
    token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (url && token) {
    const response = await fetch(url + '/pipeline', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify([
        ['INCR', key],
        ['EXPIRE', key, 90],
      ]),
      cache: 'no-store',
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok)
      throw new HttpError(503, 'Write protection is temporarily unavailable.');
    const counts = z
      .array(z.object({ result: z.number() }))
      .parse(await response.json());
    if (counts[0].result > limit)
      throw new HttpError(429, 'Please try again in a minute.');
  } else {
    const now = Date.now();
    if (buckets.size > 2000)
      for (const [k, v] of buckets) if (v.until < now) buckets.delete(k);
    const bucket = buckets.get(key) || { count: 0, until: now + 60000 };
    bucket.count++;
    buckets.set(key, bucket);
    if (bucket.count > limit)
      throw new HttpError(429, 'Please try again in a minute.');
  }
}
/**
 * Demo deployments work without configuration: when ADMIN_PASSWORD is unset the
 * analyst password is this published demo value. Set ADMIN_PASSWORD (or
 * PW_DISABLE_DEMO_ADMIN=1) before collecting anything real.
 */
export const DEMO_ADMIN_PASSWORD = 'pharmawatch-demo';
export function demoAdminPassword(): string | null {
  return !process.env.ADMIN_PASSWORD?.trim() &&
    process.env.PW_DISABLE_DEMO_ADMIN !== '1'
    ? DEMO_ADMIN_PASSWORD
    : null;
}
const secret = () =>
  process.env.ADMIN_PASSWORD?.trim() || demoAdminPassword() || undefined;
export function passwordMatches(value: string) {
  return (
    !!secret() &&
    timingSafeEqual(Buffer.from(hash(value)), Buffer.from(hash(secret()!)))
  );
}
function signature(data: string) {
  return createHmac('sha256', secret()!)
    .update('pharma-admin-v1:' + data)
    .digest('hex');
}
export function adminToken() {
  const body =
    String(Date.now() + 8 * 3600000) + '.' + randomBytes(20).toString('hex');
  return body + '.' + signature(body);
}
export async function requireAdmin(req: Request) {
  const token =
    req.headers.get('cookie')?.match(/(?:^|;\s*)pw_admin=([^;]+)/)?.[1] || '';
  const [exp, nonce, mac] = token.split('.');
  if (
    !secret() ||
    !/^\d{13}$/.test(exp) ||
    Number(exp) < Date.now() ||
    !/^\w{40}$/.test(nonce || '') ||
    !/^[a-f0-9]{64}$/.test(mac || '') ||
    !timingSafeEqual(
      Buffer.from(mac),
      Buffer.from(signature(exp + '.' + nonce)),
    )
  )
    throw new HttpError(401, 'Analyst sign-in required.');
}
export function adminCookie(token: string, ttl: number) {
  return (
    'pw_admin=' +
    token +
    '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' +
    ttl +
    (process.env.NODE_ENV === 'production' ? '; Secure' : '')
  );
}
