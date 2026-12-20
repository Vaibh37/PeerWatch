import { requestTurnstileToken } from './turnstile';

export const DEFAULT_STUN_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:stun.l.google.com:19302' },
];

const MAX_RETURNED_ICE_SERVERS = 8;
const ALLOWED_ICE_SCHEME_REGEX = /^(stuns?|turns?):/i;

export interface ResolvedIceConfig {
  rtcConfig: RTCConfiguration;
  hasTurn: boolean;
  turnError?: string;
}

function isAllowedTurnEndpointUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'https:') return true;
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function isValidIceServer(entry: unknown): entry is RTCIceServer {
  if (!entry || typeof entry !== 'object') return false;
  const candidate = entry as Record<string, unknown>;
  const urls = candidate.urls;

  const list = typeof urls === 'string' ? [urls] : urls;
  if (!Array.isArray(list) || list.length === 0 || list.length > 6 ||
      !list.every((u) => typeof u === 'string' && u.length <= 512 &&
        ALLOWED_ICE_SCHEME_REGEX.test(u))) return false;
  if (list.some((u: string) => /^turns?:/i.test(u))) {
    if (typeof candidate.username !== 'string' || !candidate.username ||
        typeof candidate.credential !== 'string' || !candidate.credential) return false;
  }
  return true;
}

function containsTurnUrl(server: RTCIceServer): boolean {
  const list = Array.isArray(server.urls) ? server.urls : [server.urls];
  return list.some((u) => /^turns?:/i.test(u));
}

// In-memory only; coalesce concurrent opens (including React effect replay) and reuse
// unexpired credentials during reconnects. No TURN password is persisted.
let cached: { endpoint: string; sitekey: string; value: ResolvedIceConfig; expiresAt: number } | null = null;
let pending: { key: string; promise: Promise<ResolvedIceConfig> } | null = null;

export function resolveIceConfig(
  endpointOverride?: string,
  timeoutMs = 12000,
): Promise<ResolvedIceConfig> {
  const endpoint = (endpointOverride ?? import.meta.env.VITE_TURN_TOKEN_ENDPOINT ?? '').trim();
  const sitekey = (import.meta.env.VITE_TURNSTILE_SITE_KEY ?? '').trim();
  if (cached && cached.endpoint === endpoint && cached.sitekey === sitekey && Date.now() < cached.expiresAt) {
    return Promise.resolve(cached.value);
  }
  const key = JSON.stringify([endpoint, sitekey]);
  if (pending?.key === key) return pending.promise;
  const promise = fetchIceConfig(endpoint, sitekey, timeoutMs).finally(() => {
    if (pending?.promise === promise) pending = null;
  });
  pending = { key, promise };
  return promise;
}

async function fetchIceConfig(
  endpoint: string,
  sitekey: string,
  timeoutMs: number
): Promise<ResolvedIceConfig> {

  const customStun = (
    (import.meta.env.VITE_STUN_URL as string | undefined) ?? ''
  ).trim();
  const baseServers: RTCIceServer[] =
    customStun && /^stuns?:/i.test(customStun)
      ? [{ urls: customStun }]
      : [...DEFAULT_STUN_SERVERS];

  if (!endpoint) {
    return {
      rtcConfig: {
        iceServers: baseServers,
        iceCandidatePoolSize: 4,
      },
      hasTurn: false,
    };
  }

  if (!isAllowedTurnEndpointUrl(endpoint)) {
    return {
      rtcConfig: { iceServers: baseServers, iceCandidatePoolSize: 4 },
      hasTurn: false,
      turnError: 'TURN token endpoint must use HTTPS (or localhost for local development)',
    };
  }

  let token: string | undefined;
  if (sitekey) {
    try { token = await requestTurnstileToken(sitekey); }
    catch (error) {
      return { rtcConfig: { iceServers: baseServers, iceCandidatePoolSize: 4 },
        hasTurn: false, turnError: error instanceof Error ? error.message : 'Relay verification unavailable' };
    }
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { Accept: 'application/json', ...(token ? { 'Content-Type': 'application/json' } : {}) },
      ...(token ? { body: JSON.stringify({ token }) } : {}),
      credentials: 'omit',
      signal: controller.signal,
      cache: 'no-store',
    });

    if (response.status === 429) {
      return {
        rtcConfig: { iceServers: baseServers, iceCandidatePoolSize: 4 },
        hasTurn: false,
        turnError: 'TURN credential endpoint rate limit exceeded — falling back to direct STUN',
      };
    }

    if (!response.ok) {
      return {
        rtcConfig: { iceServers: baseServers, iceCandidatePoolSize: 4 },
        hasTurn: false,
        turnError: `TURN token endpoint returned HTTP ${response.status}`,
      };
    }

    const payload = (await response.json()) as { iceServers?: unknown; ttl?: unknown };
    if (!Array.isArray(payload.iceServers)) {
      return {
        rtcConfig: { iceServers: baseServers, iceCandidatePoolSize: 4 },
        hasTurn: false,
        turnError: 'TURN token response missing iceServers array',
      };
    }

    const validServers = payload.iceServers
      .filter(isValidIceServer)
      .slice(0, MAX_RETURNED_ICE_SERVERS)
      .map(({ urls, username, credential }) => ({ urls, username, credential }));
    const hasTurn = validServers.some(containsTurnUrl);

    const result: ResolvedIceConfig = {
      rtcConfig: {
        iceServers: [...baseServers, ...validServers],
        iceCandidatePoolSize: hasTurn ? 0 : 4,
      },
      hasTurn,
    };
    if (hasTurn && typeof payload.ttl === 'number' && Number.isFinite(payload.ttl) && payload.ttl > 600) {
      cached = { endpoint, sitekey, value: result,
        expiresAt: Date.now() + (Math.min(payload.ttl, 10800) - 300) * 1000 };
    }
    return result;
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unable to fetch short-lived TURN credentials';
    return {
      rtcConfig: { iceServers: baseServers, iceCandidatePoolSize: 4 },
      hasTurn: false,
      turnError: message,
    };
  } finally {
    clearTimeout(timer);
  }
}
