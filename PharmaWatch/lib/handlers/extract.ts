import { extractSchema } from '@/lib/validation';
import { hybridExtract } from '@/lib/extraction';
import { guardWrite, apiError, jsonBody } from '@/lib/security';
export async function extractPOST(req: Request) {
  try {
    await guardWrite(req);
    const { text } = extractSchema.parse(await jsonBody(req));
    return Response.json({ items: await hybridExtract(text) });
  } catch (err) {
    return apiError(err);
  }
}
