import { describe, expect, it } from 'vitest';
import {
  base64UrlToBytes,
  buildInviteUrl,
  createRoomCredentials,
  deriveRoomId,
  encodeRoomFragment,
  generateRoomSecret,
  generateVisualCode,
  inviteRequestsRelay,
  parseRoomInvite,
  SECRET_BYTE_LENGTH,
  VISUAL_CODE_ALPHABET,
  VISUAL_CODE_LENGTH,
} from '../src/lib/roomSecret';

describe('roomSecret', () => {
  it('generates 128-bit base64url secrets with full 16-byte entropy', () => {
    const s1 = generateRoomSecret();
    const s2 = generateRoomSecret();

    expect(s1).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(s2).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(s1).not.toBe(s2);
    expect(base64UrlToBytes(s1).byteLength).toBe(SECRET_BYTE_LENGTH);
  });

  it('generates 4-character visual codes excluding ambiguous characters (0/O/1/I/L)', () => {
    const forbidden = /[0O1IL]/;
    for (let i = 0; i < 60; i += 1) {
      const code = generateVisualCode();
      expect(code).toHaveLength(VISUAL_CODE_LENGTH);
      expect(forbidden.test(code)).toBe(false);
      for (const ch of code) {
        expect(VISUAL_CODE_ALPHABET.includes(ch)).toBe(true);
      }
    }
  });

  it('encodes and decodes URL fragments and full invite URLs losslessly', async () => {
    const creds = await createRoomCredentials();
    expect(creds.fragment).toBe(encodeRoomFragment(creds.visualCode, creds.secret));
    expect(creds.roomId).toMatch(/^[0-9a-f]{64}$/);

    const fullUrl = buildInviteUrl(creds, 'https://peerwatch.example/app');
    expect(fullUrl).toBe(`https://peerwatch.example/app#${creds.visualCode}.${creds.secret}`);

    const parsedFromUrl = await parseRoomInvite(fullUrl);
    expect(parsedFromUrl).toEqual(creds);

    const parsedFromFragment = await parseRoomInvite(creds.fragment);
    expect(parsedFromFragment).toEqual(creds);

    const parsedBare = await parseRoomInvite(`${creds.visualCode.toLowerCase()}.${creds.secret}`);
    expect(parsedBare).toEqual(creds);
  });

  it('honors a relay preference in a pasted full invite without treating fragments as URL commands', () => {
    expect(inviteRequestsRelay('https://peerwatch.example/?relay=1#K7X2.secret')).toBe(true);
    expect(inviteRequestsRelay('https://peerwatch.example/#K7X2.secret?relay=1')).toBe(false);
    expect(inviteRequestsRelay('#K7X2.secret')).toBe(false);
  });

  it('rejects 4-char codes without a 128-bit secret or malformed fragments', async () => {
    expect(await parseRoomInvite('K7X2')).toBeNull();
    expect(await parseRoomInvite('#K7X2')).toBeNull();
    expect(await parseRoomInvite('#K7X2.shortsecret')).toBeNull();
    expect(await parseRoomInvite('#0O1I.AAAAAAAAAAAAAAAAAAAAAA')).toBeNull();
    expect(await parseRoomInvite('')).toBeNull();
  });

  it('derives deterministic SHA-256 room IDs from the secret only', async () => {
    const secret = generateRoomSecret();
    const idA = await deriveRoomId(secret);
    const idB = await deriveRoomId(secret);
    const otherId = await deriveRoomId(generateRoomSecret());

    expect(idA).toBe(idB);
    expect(idA).not.toBe(otherId);
    expect(idA).toHaveLength(64);
  });
});
