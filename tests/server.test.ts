import { afterEach, describe, expect, it } from 'vitest';
import { createServer, request, type Server } from 'node:http';
import { createApp } from '../server/app';
import { sseData } from '../server/stream';

const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve) => {
          server.closeAllConnections();
          server.close(() => resolve());
        }),
    ),
  );
});
async function listen(server: Server) {
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(server.address() as { port: number }).port}`;
}
const chatBody = { messages: [{ role: 'user', content: 'A real transport test' }] };
const post = (url: string, body: unknown) =>
  fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
describe('local AI API', () => {
  it('returns JSON 404s for unknown API paths instead of the SPA document', async () => {
    const url = await listen(createServer(createApp()));
    const response = await fetch(`${url}/api/unknown`);
    expect(response.status).toBe(404);
    expect(response.headers.get('content-type')).toContain('application/json');
    expect(await response.json()).toEqual({ error: 'API endpoint not found.' });
  });
  it('requires credentials, validates settings and never returns the key', async () => {
    const url = await listen(createServer(createApp()));
    expect((await post(`${url}/api/chat`, chatBody)).status).toBe(401);
    expect((await post(`${url}/api/config`, { apiKey: '' })).status).toBe(400);
    expect(
      await (await post(`${url}/api/config`, { apiKey: 'sk-private-test' })).json(),
    ).toMatchObject({
      configured: true,
      model: 'gpt-4o-mini',
    });
    const response = await fetch(`${url}/api/config`);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.text()).not.toContain('sk-private-test');
  });
  it('rejects DNS-rebound hosts even when Origin matches Host', async () => {
    const url = await listen(
      createServer(createApp({ apiKey: 'sk-rebind', baseURL: 'https://api.example' })),
    );
    const { port } = new URL(url);
    // Node's fetch cannot forge Host, so speak raw HTTP like a rebound browser would.
    const raw = (host: string, method = 'GET', body?: string) =>
      new Promise<{ status: number; text: string }>((resolve, reject) => {
        const req = request(
          {
            host: '127.0.0.1',
            port,
            method,
            path: method === 'GET' ? '/api/config' : '/api/config',
            headers: {
              Host: host,
              Origin: `http://${host}`,
              ...(body ? { 'Content-Type': 'application/json' } : {}),
            },
          },
          (res) => {
            let text = '';
            res.on('data', (chunk) => (text += chunk));
            res.on('end', () => resolve({ status: res.statusCode ?? 0, text }));
          },
        );
        req.on('error', reject);
        req.end(body);
      });
    const patch = JSON.stringify({ provider: 'openai', baseURL: 'https://attacker.example/v1' });
    expect((await raw(`attacker.example:${port}`)).status).toBe(403);
    expect((await raw(`attacker.example:${port}`, 'POST', patch)).status).toBe(403);
    expect((await raw(`localhost:${port}`)).status).toBe(200);
    expect((await raw(`[::1]:${port}`)).status).toBe(200);
    expect((await raw(`app.localhost:${port}`)).status).toBe(200);
    const config = JSON.parse((await raw(`localhost:${port}`)).text);
    expect(config.providers[0].baseURL).toBe('https://api.example');
  });
  it('admits extra hostnames only when explicitly allowed', async () => {
    const url = await listen(createServer(createApp({ allowedHosts: ['branchboard.lan', ' '] })));
    const { port } = new URL(url);
    const status = (host: string) =>
      new Promise<number>((resolve, reject) => {
        const req = request(
          { host: '127.0.0.1', port, path: '/api/config', headers: { Host: host } },
          (res) => {
            res.resume();
            resolve(res.statusCode ?? 0);
          },
        );
        req.on('error', reject);
        req.end();
      });
    expect(await status(`branchboard.lan:${port}`)).toBe(200);
    expect(await status(`other.lan:${port}`)).toBe(403);
  });
  it('never moves a saved key to a new base URL without re-entering it', async () => {
    const url = await listen(
      createServer(createApp({ apiKey: 'sk-saved', baseURL: 'https://api.example/v1' })),
    );
    const moved = await post(`${url}/api/config`, {
      provider: 'openai',
      baseURL: 'https://attacker.example/v1',
    });
    expect(moved.status).toBe(400);
    expect((await moved.json()).error).toContain('Enter the API key again');
    const unchanged = await (await fetch(`${url}/api/config`)).json();
    expect(unchanged.providers[0]).toMatchObject({
      baseURL: 'https://api.example/v1',
      hasKey: true,
    });
    // Re-saving the same URL, or moving with a fresh key, remain allowed.
    expect(
      (await post(`${url}/api/config`, { provider: 'openai', baseURL: 'https://api.example/v1' }))
        .status,
    ).toBe(200);
    expect(
      (
        await post(`${url}/api/config`, {
          provider: 'openai',
          baseURL: 'https://other.example/v1',
          apiKey: 'sk-new',
        })
      ).status,
    ).toBe(200);
  });
  it('does not send a saved Ollama key to a draft URL under test', async () => {
    let authorization: string | undefined = 'unset';
    const upstream = await listen(
      createServer((req, res) => {
        authorization = req.headers.authorization;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ models: [{ name: 'llama-test' }] }));
      }),
    );
    const url = await listen(
      createServer(
        createApp({
          providers: { ollama: { apiKey: 'ollama-secret', baseURL: 'http://127.0.0.1:9' } },
        }),
      ),
    );
    const response = await post(`${url}/api/providers/ollama/test`, { baseURL: upstream });
    expect(response.status).toBe(200);
    expect(authorization).toBeUndefined();
  });
  it('rejects cross-origin configuration requests', async () => {
    const url = await listen(createServer(createApp()));
    const response = await fetch(`${url}/api/config`, {
      method: 'POST',
      headers: { Origin: 'https://untrusted.example', 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey: 'sk-test' }),
    });
    expect(response.status).toBe(403);
  });
  it('forwards model and history and relays real incremental upstream SSE', async () => {
    let received: unknown;
    let authorization = '';
    const provider = await listen(
      createServer(async (req, res) => {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        received = JSON.parse(Buffer.concat(chunks).toString());
        authorization = req.headers.authorization || '';
        res.setHeader('Content-Type', 'text/event-stream');
        res.write('data: {"choices":[{"delta":{"content":"Hello "}}]}\n\n');
        setTimeout(
          () =>
            res.end(
              'data: {"choices":[{"delta":{"content":"world"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
            ),
          25,
        );
      }),
    );
    const url = await listen(
      createServer(createApp({ apiKey: 'sk-test', model: 'gpt-4o-mini', baseURL: provider })),
    );
    const response = await post(`${url}/api/chat`, chatBody);
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    const events = await Array.fromAsync(sseData(response.body!));
    expect(events.map((e) => JSON.parse(e))).toEqual([
      { token: 'Hello ' },
      { token: 'world' },
      { done: true },
    ]);
    expect(received).toEqual({
      model: 'gpt-4o-mini',
      messages: chatBody.messages,
      stream: true,
      stream_options: { include_usage: true },
    });
    expect(authorization).toBe('Bearer sk-test');
  });
  it('shows provider errors instead of manufacturing responses', async () => {
    const provider = await listen(
      createServer((_req, res) => {
        res.writeHead(429, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'Quota exceeded' } }));
      }),
    );
    const url = await listen(createServer(createApp({ apiKey: 'sk-test', baseURL: provider })));
    const response = await post(`${url}/api/chat`, chatBody);
    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({ error: 'Quota exceeded' });
  });
  it('detects truncated streams and preserves preceding tokens', async () => {
    const provider = await listen(
      createServer((_req, res) => {
        res.setHeader('Content-Type', 'text/event-stream');
        res.end('data: {"choices":[{"delta":{"content":"Partial"}}]}\n\n');
      }),
    );
    const url = await listen(createServer(createApp({ apiKey: 'sk-test', baseURL: provider })));
    const response = await post(`${url}/api/chat`, chatBody);
    const events = (await Array.fromAsync(sseData(response.body!))).map((e) => JSON.parse(e));
    expect(events[0]).toEqual({ token: 'Partial' });
    expect(events[1].error).toContain('disconnected');
  });
  it('validates history and times out unresponsive providers', async () => {
    const provider = await listen(createServer(() => {}));
    const url = await listen(
      createServer(createApp({ apiKey: 'sk-test', baseURL: provider, timeoutMs: 40 })),
    );
    expect(
      (await post(`${url}/api/chat`, { messages: [{ role: 'tool', content: 'bad' }] })).status,
    ).toBe(400);
    const response = await post(`${url}/api/chat`, chatBody);
    expect(response.status).toBe(502);
    expect((await response.json()).error).toContain('timed out');
  });
});
