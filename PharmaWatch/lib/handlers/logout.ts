import { adminCookie, apiError, guardWrite } from '@/lib/security';
export async function logoutPOST(req: Request) {
  try {
    await guardWrite(req);
    return Response.json(
      { ok: true },
      { headers: { 'Set-Cookie': adminCookie('', 0) } },
    );
  } catch (e) {
    return apiError(e);
  }
}
