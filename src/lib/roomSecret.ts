import type { RoomCredentials } from '../types';

export const VISUAL_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const VISUAL_CODE_LENGTH = 4;
export const SECRET_BYTE_LENGTH = 16; // 128-bit cryptographic secret

const BASE64URL_SECRET_REGEX = /^[A-Za-z0-9_-]{22}$/;
const VISUAL_CODE_REGEX = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{4}$/;

export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function base64UrlToBytes(input: string): Uint8Array {
  const padded = input
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(Math.ceil(input.length / 4) * 4, '=');
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function generateVisualCode(): string {
  const alphabetLen = VISUAL_CODE_ALPHABET.length;
  const maxUnbiased = Math.floor(256 / alphabetLen) * alphabetLen;
  const chars: string[] = [];
  const buf = new Uint8Array(16);

  while (chars.length < VISUAL_CODE_LENGTH) {
    crypto.getRandomValues(buf);
    for (let i = 0; i < buf.length && chars.length < VISUAL_CODE_LENGTH; i += 1) {
      if (buf[i] < maxUnbiased) {
        chars.push(VISUAL_CODE_ALPHABET[buf[i] % alphabetLen]);
      }
    }
  }

  return chars.join('');
}

export function generateRoomSecret(): string {
  const bytes = new Uint8Array(SECRET_BYTE_LENGTH);
  crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

export async function deriveRoomId(secret: string): Promise<string> {
  const data = new TextEncoder().encode(`peerwatch-v2:${secret}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  const bytes = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export function encodeRoomFragment(visualCode: string, secret: string): string {
  return `#${visualCode.toUpperCase()}.${secret}`;
}

export async function createRoomCredentials(): Promise<RoomCredentials> {
  const visualCode = generateVisualCode();
  const secret = generateRoomSecret();
  const roomId = await deriveRoomId(secret);
  const fragment = encodeRoomFragment(visualCode, secret);
  return { visualCode, secret, roomId, fragment };
}

export async function parseRoomInvite(input: string): Promise<RoomCredentials | null> {
  const trimmed = input.trim();
  if (!trimmed) return null;

  let fragmentPart = trimmed;
  const hashIndex = trimmed.indexOf('#');
  if (hashIndex !== -1) {
    fragmentPart = trimmed.slice(hashIndex + 1);
  }

  const dotIndex = fragmentPart.indexOf('.');
  if (dotIndex === -1) return null;

  const visualCode = fragmentPart.slice(0, dotIndex).toUpperCase();
  const secret = fragmentPart.slice(dotIndex + 1);

  if (!VISUAL_CODE_REGEX.test(visualCode) || !BASE64URL_SECRET_REGEX.test(secret)) {
    return null;
  }

  try {
    const decoded = base64UrlToBytes(secret);
    if (decoded.byteLength !== SECRET_BYTE_LENGTH) {
      return null;
    }
  } catch {
    return null;
  }

  const roomId = await deriveRoomId(secret);
  return {
    visualCode,
    secret,
    roomId,
    fragment: encodeRoomFragment(visualCode, secret),
  };
}

export function buildInviteUrl(credentials: RoomCredentials, baseUrl?: string): string {
  const base =
    baseUrl ??
    `${window.location.origin}${window.location.pathname}${window.location.search}`;
  const cleanBase = base.split('#')[0];
  return `${cleanBase}${credentials.fragment}`;
}

// Only honor the explicit relay flag in an invite; never navigate to a pasted URL.
export function inviteRequestsRelay(input: string): boolean {
  try {
    const url = new URL(input.trim());
    return (url.protocol === 'https:' || url.protocol === 'http:') &&
      url.searchParams.get('relay') === '1';
  } catch {
    return false;
  }
}

export function setRelayPreference(enabled: boolean): void {
  const url = new URL(window.location.href);
  if (enabled) url.searchParams.set('relay', '1');
  else url.searchParams.delete('relay');
  window.history.replaceState(null, '', url.pathname + url.search + url.hash);
}
