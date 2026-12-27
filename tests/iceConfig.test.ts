import { afterEach, describe, expect, it, vi } from 'vitest';
const challenge = vi.hoisted(() => vi.fn<() => Promise<string>>());
vi.mock('../src/lib/turnstile', () => ({ requestTurnstileToken: challenge }));
const url = 'https://relay.example/turn';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  challenge.mockReset();
});
describe('protected client ICE configuration', () => {
  it('skips both verification and the broker when direct-only is requested', async () => {
    vi.resetModules();
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', 'public-key');
    vi.stubEnv('VITE_TURN_TOKEN_ENDPOINT', url);
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const { resolveIceConfig } = await import('../src/lib/iceConfig');
    const direct = await resolveIceConfig('');
    expect(direct.hasTurn).toBe(false);
    expect(direct.rtcConfig.iceServers?.length).toBeGreaterThan(0);
    expect(challenge).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('coalesces concurrent requests, sends the challenge, and caches temporary credentials in memory', async () => {
    vi.resetModules();
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', 'public-key');
    challenge.mockResolvedValue('one-time-token');
    const fetchMock = vi.fn(async () => Response.json({
      ttl: 10800, iceServers: [{ urls: ['turn:turn.cloudflare.com:3478'], username: 'user', credential: 'password' }],
    }));
    vi.stubGlobal('fetch', fetchMock);
    const { resolveIceConfig } = await import('../src/lib/iceConfig');
    const [first, second] = await Promise.all([resolveIceConfig(url), resolveIceConfig(url)]);
    expect(first.hasTurn).toBe(true);
    expect(first.rtcConfig.iceCandidatePoolSize).toBe(0);
    expect(second).toEqual(first);
    expect(await resolveIceConfig(url)).toEqual(first);
    expect(challenge).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(url, expect.objectContaining({ method: 'POST',
      credentials: 'omit', cache: 'no-store', body: '{"token":"one-time-token"}' }));
  });
  it('falls back to direct STUN if verification fails, without requesting credentials', async () => {
    vi.resetModules();
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', 'public-key');
    challenge.mockRejectedValue(new Error('Challenge failed'));
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const { resolveIceConfig } = await import('../src/lib/iceConfig');
    expect((await resolveIceConfig(url)).hasTurn).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('falls back cleanly when the broker rate limits requests', async () => {
    vi.resetModules();
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', 'public-key');
    challenge.mockResolvedValue('one-time-token');
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 429 })));
    const { resolveIceConfig } = await import('../src/lib/iceConfig');
    const result = await resolveIceConfig(url);
    expect(result.hasTurn).toBe(false);
    expect(result.turnError).toContain('rate limit exceeded');
  });
});
