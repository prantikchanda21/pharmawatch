/**
 * Minimal LLM client used for the two optional AI features (symptom
 * extraction fallback and signal wording). Provider order:
 *   1. Groq (GROQ_API_KEY) — default model openai/gpt-oss-120b
 *   2. Anthropic (ANTHROPIC_API_KEY)
 * Every caller has a local fallback, so failures return null rather than throw.
 */
type Request = {
  system: string;
  user: string;
  /** Upper bound on visible output tokens (reasoning tokens are added for Groq). */
  maxTokens: number;
  timeoutMs: number;
};

export type Provider = 'groq' | 'anthropic';

export function llmProvider(): Provider | null {
  if (process.env.GROQ_API_KEY?.trim()) return 'groq';
  if (process.env.ANTHROPIC_API_KEY?.trim()) return 'anthropic';
  return null;
}

export function llmModel(): string | null {
  const provider = llmProvider();
  if (provider === 'groq')
    return process.env.GROQ_MODEL?.trim() || 'openai/gpt-oss-120b';
  if (provider === 'anthropic')
    return process.env.ANTHROPIC_MODEL?.trim() || 'claude-sonnet-4-5';
  return null;
}

async function groq(r: Request): Promise<string | null> {
  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    cache: 'no-store',
    signal: AbortSignal.timeout(r.timeoutMs),
    headers: {
      Authorization: 'Bearer ' + process.env.GROQ_API_KEY,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: llmModel(),
      messages: [
        { role: 'system', content: r.system },
        { role: 'user', content: r.user },
      ],
      temperature: 0,
      // gpt-oss is a reasoning model: keep reasoning short and out of the reply.
      reasoning_effort: 'low',
      include_reasoning: false,
      max_completion_tokens: r.maxTokens + 1024,
      response_format: { type: 'json_object' },
    }),
  });
  if (!res.ok) {
    console.error('Groq request failed:', res.status);
    return null;
  }
  const body = await res.json();
  return body.choices?.[0]?.message?.content ?? null;
}

async function anthropic(r: Request): Promise<string | null> {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    cache: 'no-store',
    signal: AbortSignal.timeout(r.timeoutMs),
    headers: {
      'x-api-key': process.env.ANTHROPIC_API_KEY!,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model: llmModel(),
      max_tokens: r.maxTokens,
      system: r.system,
      messages: [{ role: 'user', content: r.user }],
    }),
  });
  if (!res.ok) {
    console.error('Anthropic request failed:', res.status);
    return null;
  }
  const body = await res.json();
  return body.content?.[0]?.text ?? null;
}

/** Ask for a JSON object; returns the parsed object or null on any failure. */
export async function completeJSON(r: Request): Promise<unknown | null> {
  const provider = llmProvider();
  if (!provider) return null;
  try {
    const text = await (provider === 'groq' ? groq(r) : anthropic(r));
    if (!text) return null;
    // Tolerate code fences or stray prose around the JSON.
    const match = text.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
    return match ? JSON.parse(match[0]) : null;
  } catch (error) {
    console.error(
      'LLM request failed:',
      error instanceof Error ? error.name : 'unknown',
    );
    return null;
  }
}
