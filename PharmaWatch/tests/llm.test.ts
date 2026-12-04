import { describe, it, expect, vi, afterEach } from 'vitest';
import { completeJSON, llmModel, llmProvider } from '../lib/llm';
import { hybridExtract } from '../lib/extraction';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
const groqReply = (content: string, ok = true) =>
  vi.fn(
    async () =>
      new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
        status: ok ? 200 : 500,
      }),
  );

describe('Groq provider', () => {
  it('prefers Groq with gpt-oss-120b and sends an OpenAI-style request', async () => {
    vi.stubEnv('GROQ_API_KEY', 'gsk_test');
    vi.stubEnv('ANTHROPIC_API_KEY', 'other');
    expect(llmProvider()).toBe('groq');
    expect(llmModel()).toBe('openai/gpt-oss-120b');
    const fetch = groqReply('{"terms":["headache"]}');
    vi.stubGlobal('fetch', fetch);
    const out = await completeJSON({
      system: 's',
      user: 'u',
      maxTokens: 50,
      timeoutMs: 1000,
    });
    expect(out).toEqual({ terms: ['headache'] });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.groq.com/openai/v1/chat/completions');
    expect((init.headers as Record<string, string>).Authorization).toBe(
      'Bearer gsk_test',
    );
    const body = JSON.parse(String(init.body));
    expect(body.model).toBe('openai/gpt-oss-120b');
    expect(body.response_format).toEqual({ type: 'json_object' });
    expect(body.messages[0].role).toBe('system');
  });
  it('maps unrecognised wording through the model, keeping only allowed terms', async () => {
    vi.stubEnv('GROQ_API_KEY', 'gsk_test');
    vi.stubGlobal(
      'fetch',
      groqReply('```json\n{"terms":["Headache","made up term"]}\n```'),
    );
    const out = await hybridExtract('head heavy since tablet');
    expect(out.map((x) => x.pt)).toEqual(['headache']);
  });
  it('falls back to local results when Groq errors', async () => {
    vi.stubEnv('GROQ_API_KEY', 'gsk_test');
    vi.stubGlobal('fetch', groqReply('', false));
    expect(await hybridExtract('head heavy since tablet')).toEqual([]);
    expect(
      await completeJSON({
        system: 's',
        user: 'u',
        maxTokens: 5,
        timeoutMs: 100,
      }),
    ).toBeNull();
  });
  it('is off when no key is set', () => {
    vi.stubEnv('GROQ_API_KEY', '');
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    expect(llmProvider()).toBeNull();
  });
});
