// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { ACTION, HOSTNAME, ORIGIN, TTL_SECONDS, handleTurnRequest } from '../cloudflare/turn-worker';

const endpoint = 'https://example.workers.dev/turn';
function setup() {
  const limiter = vi.fn(async () => ({ success: true }));
  const env = { TURNSTILE_SECRET: 'test-site-secret', CF_TURN_KEY_ID: 'test-key',
    CF_TURN_API_TOKEN: 'test-api-secret', TURN_RATE_LIMITER: { limit: limiter } };
  const upstream = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ success: true, hostname: HOSTNAME, action: ACTION }))
    .mockResolvedValueOnce(Response.json({ iceServers: [{
      urls: ['turn:turn.cloudflare.com:3478?transport=udp', 'turn:turn.cloudflare.com:53?transport=udp', 'turns:turn.cloudflare.com:443?transport=tcp', 'turn:other.invalid:3478'],
      username: 'temporary-user', credential: 'temporary-password',
    }] }));
  const makeRequest = (method = 'POST', body = JSON.stringify({ token: 'valid-one-time-token' }), origin = ORIGIN) =>
    new Request(endpoint, { method, headers: { origin, 'content-type': 'application/json',
      'CF-Connecting-IP': '192.0.2.42' }, ...(method === 'POST' ? { body } : {}) });
  return { limiter, env, upstream, makeRequest };
}
describe('TURN credential Worker', () => {
  it('denies alternate origins and non-POST, handles CORS preflight safely', async () => {
    const { env, upstream, makeRequest } = setup();
    expect((await handleTurnRequest(makeRequest('POST', '{}', 'https://other.test'), env, upstream)).status).toBe(403);
    expect((await handleTurnRequest(makeRequest('GET'), env, upstream)).status).toBe(405);
    const preflight = await handleTurnRequest(makeRequest('OPTIONS'), env, upstream);
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('access-control-allow-origin')).toBe(ORIGIN);
    expect(preflight.headers.get('access-control-allow-headers')).toBe('Content-Type');
    expect(upstream).not.toHaveBeenCalled();
  });
  it.each(['{}', '{"token":""}', '{"token":1}', '{"token":"' + 'a'.repeat(2049) + '"}', 'x'.repeat(5000)])('rejects malformed token bodies', async (body) => {
    const { env, upstream, makeRequest } = setup();
    expect((await handleTurnRequest(makeRequest('POST', body), env, upstream)).status).toBe(400);
    expect(upstream).not.toHaveBeenCalled();
  });
  it('rate limits before external calls and fails closed if secrets are absent', async () => {
    const { env, upstream, makeRequest, limiter } = setup();
    limiter.mockResolvedValueOnce({ success: false });
    const response = await handleTurnRequest(makeRequest(), env, upstream);
    expect(response.status).toBe(429);
    expect(response.headers.get('retry-after')).toBe('60');
    expect(limiter).toHaveBeenCalledWith({ key: '192.0.2.42' });
    expect((await handleTurnRequest(makeRequest(), { ...env, TURNSTILE_SECRET: '' }, upstream)).status).toBe(503);
    expect(upstream).not.toHaveBeenCalled();
  });
  it.each([
    { success: false, hostname: HOSTNAME, action: ACTION },
    { success: true, hostname: 'wrong.example', action: ACTION },
    { success: true, hostname: HOSTNAME, action: 'wrong' },
  ])('rejects failed, replayed or incorrectly scoped challenges', async verdict => {
    const { env, upstream, makeRequest } = setup();
    upstream.mockReset().mockResolvedValueOnce(Response.json(verdict));
    expect((await handleTurnRequest(makeRequest(), env, upstream)).status).toBe(403);
    expect(upstream).toHaveBeenCalledTimes(1);
  });
  it('issues only short-lived credentials, filters unsafe URLs, never returns permanent secrets', async () => {
    const { env, upstream, makeRequest } = setup();
    const response = await handleTurnRequest(makeRequest(), env, upstream);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(upstream).toHaveBeenCalledTimes(2);
    expect(upstream.mock.calls[0][0]).toBe('https://challenges.cloudflare.com/turnstile/v0/siteverify');
    expect(JSON.parse(String(upstream.mock.calls[0][1]?.body))).toEqual({ secret: env.TURNSTILE_SECRET, response: 'valid-one-time-token', remoteip: '192.0.2.42' });
    expect(JSON.parse(String(upstream.mock.calls[1][1]?.body))).toEqual({ ttl: TTL_SECONDS });
    expect(await response.json()).toEqual({ ttl: TTL_SECONDS, iceServers: [{
      urls: ['turn:turn.cloudflare.com:3478?transport=udp','turns:turn.cloudflare.com:443?transport=tcp'],
      username: 'temporary-user', credential: 'temporary-password',
    }] });
  });
  it('does not leak upstream failures or mint tokens if verification is unavailable', async () => {
    const { env, upstream, makeRequest } = setup();
    upstream.mockReset().mockRejectedValueOnce(new Error('secret upstream failure'));
    const response = await handleTurnRequest(makeRequest(), env, upstream);
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain('secret');
    expect(upstream).toHaveBeenCalledTimes(1);
  });
});
