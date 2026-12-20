/** Cloudflare Worker: the only server-side component; never logs tokens or credentials. */
export const ORIGIN = 'https://peerwatch.vercel.app';
export const HOSTNAME = 'peerwatch.vercel.app';
export const ACTION = 'peerwatch_turn';
export const TTL_SECONDS = 10800;
const MAX_BODY_BYTES = 4096;
interface Env {
  TURNSTILE_SECRET: string;
  CF_TURN_KEY_ID: string;
  CF_TURN_API_TOKEN: string;
  TURN_RATE_LIMITER: { limit(options: { key: string }): Promise<{ success: boolean }> };
}
type UpstreamFetch = typeof fetch;

async function readToken(request: Request): Promise<string | null> {
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('content-type') ?? '')) return null;
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_BYTES || !request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let length = 0;
  let body = '';
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      length += chunk.value.byteLength;
      if (length > MAX_BODY_BYTES) {
        await reader.cancel();
        return null;
      }
      body += decoder.decode(chunk.value, { stream: true });
    }
    body += decoder.decode();
    const data: unknown = JSON.parse(body);
    if (!data || typeof data !== 'object' || !('token' in data) || typeof data.token !== 'string') return null;
    return data.token.length > 0 && data.token.length <= 2048 ? data.token : null;
  } catch { return null; }
  finally { reader.releaseLock(); }
}

export async function handleTurnRequest(request: Request, env: Env, upstream: UpstreamFetch = fetch): Promise<Response> {
  const allowed = request.headers.get('origin') === ORIGIN;
  const headers = new Headers({
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json',
    'Vary': 'Origin',
    'X-Content-Type-Options': 'nosniff',
  });
  if (allowed) {
    headers.set('Access-Control-Allow-Origin', ORIGIN);
    headers.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    headers.set('Access-Control-Allow-Headers', 'Content-Type');
  }
  const error = (status: number, message: string) =>
    new Response(JSON.stringify({ error: message }), { status, headers });
  if (!allowed) return error(403, 'Forbidden');
  if (new URL(request.url).pathname !== '/turn') return error(404, 'Not found');
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (request.method !== 'POST') return error(405, 'Method not allowed');
  const ip = request.headers.get('CF-Connecting-IP');
  if (!ip || !env.TURN_RATE_LIMITER || !env.TURNSTILE_SECRET || !env.CF_TURN_KEY_ID || !env.CF_TURN_API_TOKEN) {
    return error(503, 'Relay temporarily unavailable');
  }
  try {
    // Cloudflare's rate limiter is per location and approximate, not a global spending cap.
    if (!(await env.TURN_RATE_LIMITER.limit({ key: ip })).success) {
      headers.set('Retry-After', '60');
      return error(429, 'Rate limit exceeded');
    }
    const token = await readToken(request);
    if (!token) return error(400, 'Challenge token required');
    const verify = await upstream('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret: env.TURNSTILE_SECRET, response: token, remoteip: ip }),
      signal: AbortSignal.timeout(5000),
    });
    if (!verify.ok) return error(503, 'Challenge temporarily unavailable');
    const verdict = await verify.json() as { success?: boolean; hostname?: string; action?: string };
    // Origin is spoofable: only a successful, one-time token for this hostname/action grants access.
    if (verdict.success !== true || verdict.hostname !== HOSTNAME || verdict.action !== ACTION) {
      return error(403, 'Challenge failed');
    }
    const response = await upstream(
      `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(env.CF_TURN_KEY_ID)}/credentials/generate-ice-servers`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${env.CF_TURN_API_TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ttl: TTL_SECONDS }),
        signal: AbortSignal.timeout(5000),
      },
    );
    if (!response.ok) return error(503, 'Relay temporarily unavailable');
    const data = await response.json() as { iceServers?: Array<{ urls: string | string[]; username?: string; credential?: string }> };
    if (!Array.isArray(data.iceServers)) return error(503, 'Invalid relay response');
    // Browsers block TURN port 53. Return only Cloudflare's relay URLs and usable credentials.
    const iceServers = data.iceServers.flatMap(server => {
      const urls = (Array.isArray(server.urls) ? server.urls : [server.urls]).filter(
        url => typeof url === 'string' && /^turns?:turn\.cloudflare\.com(?::(?:3478|443|5349|80))?(?:\?transport=(?:udp|tcp))?$/i.test(url)
      );
      if (!urls.length || typeof server.username !== 'string' || !server.username ||
          typeof server.credential !== 'string' || !server.credential) return [];
      return [{ urls: urls.slice(0, 6), username: server.username, credential: server.credential }];
    });
    if (!iceServers.length) return error(503, 'No usable relay credentials');
    return new Response(JSON.stringify({ iceServers, ttl: TTL_SECONDS }), { headers });
  } catch {
    return error(503, 'Relay temporarily unavailable');
  }
}

export default { fetch: (request: Request, env: Env) => handleTurnRequest(request, env) };
