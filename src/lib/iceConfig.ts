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

export async function resolveIceConfig(
  endpointOverride?: string,
  timeoutMs = 4500
): Promise<ResolvedIceConfig> {
  const endpoint = (
    endpointOverride ?? (import.meta.env.VITE_TURN_TOKEN_ENDPOINT as string | undefined) ?? ''
  ).trim();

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

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { Accept: 'application/json' },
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

    const payload = (await response.json()) as { iceServers?: unknown };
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

    return {
      rtcConfig: {
        iceServers: [...baseServers, ...validServers],
        iceCandidatePoolSize: 4,
      },
      hasTurn,
    };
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
