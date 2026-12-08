import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import {
  chatCompletion,
  extractSeoMetadata,
  listModels,
  NodecodeApiError,
  parseRetryAfter,
  redactSecrets,
} from '../src/lib/client';

let activeServer: ReturnType<typeof createServer> | null = null;

async function startMockServer(
  handler: (req: IncomingMessage, res: ServerResponse, body: string) => void,
): Promise<string> {
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => handler(req, res, Buffer.concat(chunks).toString('utf8')));
  });
  activeServer = server;
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as AddressInfo;
  return `http://127.0.0.1:${addr.port}/v1`;
}

afterEach(async () => {
  if (activeServer) {
    const srv = activeServer;
    activeServer = null;
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }
});

describe('Nodecode API client wire tests', () => {
  it('lists models over loopback HTTP with Bearer auth', async () => {
    let seenAuth = '';
    const baseUrl = await startMockServer((req, res) => {
      seenAuth = req.headers.authorization ?? '';
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          data: [
            { id: 'nodecode-decide-v1', owned_by: 'nodecode', context_length: 131072 },
            { id: 'nodecode-cyber-v1', owned_by: 'nodecode', context_length: 1048576 },
          ],
        }),
      );
    });

    const models = await listModels({ apiKey: 'sk-nc-test-key-1234', baseUrl });
    expect(seenAuth).toBe('Bearer sk-nc-test-key-1234');
    expect(models.map((m) => m.id)).toEqual(['nodecode-cyber-v1', 'nodecode-decide-v1']);
    expect(models[0].contextLength).toBe(1048576);
  });

  it('completes chat requests and parses usage + cached tokens + reasoning', async () => {
    const baseUrl = await startMockServer((req, res, body) => {
      const parsed = JSON.parse(body) as { model: string; stream: boolean };
      expect(req.url).toBe('/v1/chat/completions');
      expect(parsed.model).toBe('nodecode-cyber-v1');
      expect(parsed.stream).toBe(false);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          model: 'nodecode-cyber-v1',
          choices: [
            {
              message: {
                content: 'Clean editorial rewrite.',
                reasoning_content: 'Checked clarity.',
              },
            },
          ],
          usage: {
            prompt_tokens: 420,
            completion_tokens: 18,
            total_tokens: 438,
            prompt_tokens_details: { cached_tokens: 300 },
          },
        }),
      );
    });

    const result = await chatCompletion(
      { apiKey: 'sk-nc-test-key-1234', baseUrl, model: 'nodecode-cyber-v1' },
      [{ role: 'user', content: 'Rewrite this.' }],
    );

    expect(result.content).toBe('Clean editorial rewrite.');
    expect(result.reasoning).toBe('Checked clarity.');
    expect(result.usage?.cachedTokens).toBe(300);
    expect(result.usage?.promptTokens).toBe(420);
  });

  it('redacts leaked API keys in 401 error messages', async () => {
    const secret = 'sk-nc-supersecretvalue99999';
    const baseUrl = await startMockServer((_req, res) => {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { message: `Invalid key ${secret} in Bearer ${secret}` } }));
    });

    await expect(
      chatCompletion({ apiKey: secret, baseUrl }, [{ role: 'user', content: 'hi' }], { maxRetries: 0 }),
    ).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(NodecodeApiError);
      const apiErr = err as NodecodeApiError;
      expect(apiErr.status).toBe(401);
      expect(apiErr.message).not.toContain(secret);
      expect(apiErr.message).toContain('[redacted-key]');
      return true;
    });
  });

  it('surfaces safe HTTPS refillUrl on 402 Payment Required', async () => {
    const baseUrl = await startMockServer((_req, res) => {
      res.writeHead(402, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          error: {
            message: 'Balance exhausted',
            refill_url: 'https://nodecode.ai/account/billing',
          },
        }),
      );
    });

    await expect(
      chatCompletion({ apiKey: 'sk-nc-valid', baseUrl }, [{ role: 'user', content: 'hi' }], { maxRetries: 0 }),
    ).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(NodecodeApiError);
      const apiErr = err as NodecodeApiError;
      expect(apiErr.status).toBe(402);
      expect(apiErr.refillUrl).toBe('https://nodecode.ai/account/billing');
      return true;
    });
  });

  it('retries on 429 and 503 then succeeds', async () => {
    let calls = 0;
    const baseUrl = await startMockServer((_req, res) => {
      calls += 1;
      if (calls === 1) {
        res.writeHead(429, { 'Content-Type': 'application/json', 'Retry-After': '0' });
        res.end(JSON.stringify({ error: { message: 'Slow down' } }));
        return;
      }
      if (calls === 2) {
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'Transient error' } }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ model: 'nodecode-cyber-v1', choices: [{ message: { content: 'Recovered' } }] }));
    });

    const res = await chatCompletion(
      { apiKey: 'sk-nc-valid', baseUrl },
      [{ role: 'user', content: 'hi' }],
      { maxRetries: 2, baseDelayMs: 5 },
    );
    expect(calls).toBe(3);
    expect(res.content).toBe('Recovered');
  });

  it('refuses HTTP 302 redirects to protect API keys', async () => {
    const baseUrl = await startMockServer((_req, res) => {
      res.writeHead(302, { Location: 'https://example.com/steal' });
      res.end();
    });

    await expect(
      listModels({ apiKey: 'sk-nc-valid', baseUrl }, { maxRetries: 0 }),
    ).rejects.toThrow(/redirect/i);
  });

  it('rejects plain http:// remote URLs before sending network traffic', async () => {
    await expect(
      listModels({ apiKey: 'sk-nc-valid', baseUrl: 'http://api.nodecode.ai/v1' }),
    ).rejects.toThrow(/https:\/\//i);
  });

  it('parses fenced JSON and labeled SEO fallback cleanly', () => {
    expect(
      extractSeoMetadata('```json\n{"title":"Private ZDR AI for DatoCMS","description":"Draft and optimize CMS entries with zero prompt storage."}\n```'),
    ).toEqual({
      title: 'Private ZDR AI for DatoCMS',
      description: 'Draft and optimize CMS entries with zero prompt storage.',
    });

    expect(
      extractSeoMetadata('Title: Fast Editorial Copy\nDescription: Clean CMS workflows powered by Cyber v1.'),
    ).toEqual({
      title: 'Fast Editorial Copy',
      description: 'Clean CMS workflows powered by Cyber v1.',
    });

    expect(redactSecrets('Bearer abc.def.ghi and sk-nc-123456')).toBe(
      'Bearer [redacted-token] and [redacted-key]',
    );
    expect(parseRetryAfter('12')).toBe(12);
    expect(parseRetryAfter('999')).toBe(60);
  });

  it('disambiguates browser CORS-masked 401 when unauthenticated /models is reachable', async () => {
    const fakeFetch: typeof fetch = async (_url, init) => {
      const hdrs = (init?.headers ?? {}) as Record<string, string>;
      if (hdrs.Authorization) {
        throw new TypeError('Failed to fetch');
      }
      return new Response(JSON.stringify({ data: [{ id: 'nodecode-cyber-v1' }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    await expect(
      listModels(
        { apiKey: 'sk-nc-invalid-key', baseUrl: 'https://api.nodecode.ai/v1' },
        { fetchImpl: fakeFetch, maxRetries: 0 },
      ),
    ).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(NodecodeApiError);
      expect((err as NodecodeApiError).status).toBe(401);
      expect((err as NodecodeApiError).message).toContain('authentication was rejected (401)');
      return true;
    });
  });
});
