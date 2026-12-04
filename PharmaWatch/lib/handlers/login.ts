import { z } from 'zod';
import {
  adminCookie,
  adminToken,
  apiError,
  guardWrite,
  HttpError,
  jsonBody,
  passwordMatches,
} from '@/lib/security';
export async function loginPOST(req: Request) {
  try {
    await guardWrite(req);
    const { password } = z
      .object({ password: z.string().min(1).max(512) })
      .parse(await jsonBody(req, 2048));
    if (!passwordMatches(password))
      throw new HttpError(401, 'Invalid analyst credentials.');
    return Response.json(
      { ok: true },
      {
        headers: {
          'Set-Cookie': adminCookie(adminToken(), 28800),
          'Cache-Control': 'no-store',
        },
      },
    );
  } catch (e) {
    return apiError(e);
  }
}
