import dgram from 'node:dgram';
import { WebSocketServer } from 'ws';

const wsPort = Number(process.env.NOSTR_RELAY_PORT || 4175);
const stunPort = Number(process.env.STUN_PORT || 34780);

// 1. Minimal RFC 5389 UDP STUN server so loopback-only CI/sandbox containers gather real srflx ICE candidates
const stun = dgram.createSocket('udp4');
stun.on('message', (msg, rinfo) => {
  if (msg.length < 20 || msg.readUInt16BE(0) !== 0x0001) return;
  const resp = Buffer.alloc(32);
  resp.writeUInt16BE(0x0101, 0); // Binding Success Response
  resp.writeUInt16BE(12, 2); // Message Length
  msg.copy(resp, 4, 4, 20); // Magic Cookie + Transaction ID
  resp.writeUInt16BE(0x0020, 20); // XOR-MAPPED-ADDRESS
  resp.writeUInt16BE(8, 22);
  resp.writeUInt8(0, 24);
  resp.writeUInt8(1, 25); // IPv4
  resp.writeUInt16BE(rinfo.port ^ 0x2112, 26);
  const parts = rinfo.address.split('.').map(Number);
  const ipInt = ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
  resp.writeUInt32BE((ipInt ^ 0x2112a442) >>> 0, 28);
  stun.send(resp, rinfo.port, rinfo.address);
});
stun.bind(stunPort, '127.0.0.1', () => {
  console.log(`Local RFC 5389 STUN server listening on udp://127.0.0.1:${stunPort}`);
});

// 2. Minimal NIP-01 Nostr Relay WebSocket server for deterministic E2E signaling
const wss = new WebSocketServer({ port: wsPort, host: '127.0.0.1' });

/** @type {Map<import('ws').WebSocket, Map<string, Array<Record<string, unknown>>>>} */
const subscriptions = new Map();
/** @type {Array<{ event: Record<string, unknown>; receivedAt: number }>} */
const recentEvents = [];
const EVENT_RETENTION_MS = 60_000;

function pruneEvents() {
  const cutoff = Date.now() - EVENT_RETENTION_MS;
  while (recentEvents.length > 0 && recentEvents[0].receivedAt < cutoff) {
    recentEvents.shift();
  }
}

function matchesFilter(event, filter) {
  if (!filter || typeof filter !== 'object') return true;
  if (Array.isArray(filter.kinds) && !filter.kinds.includes(event.kind)) {
    return false;
  }
  if (typeof filter.since === 'number' && typeof event.created_at === 'number') {
    if (event.created_at < filter.since - 5) return false;
  }
  for (const [key, val] of Object.entries(filter)) {
    if (key.startsWith('#') && Array.isArray(val)) {
      const tagName = key.slice(1);
      const eventTags = Array.isArray(event.tags) ? event.tags : [];
      const matched = eventTags.some(
        (t) => Array.isArray(t) && t[0] === tagName && val.includes(t[1])
      );
      if (!matched) return false;
    }
  }
  return true;
}

wss.on('connection', (ws) => {
  const clientSubs = new Map();
  subscriptions.set(ws, clientSubs);

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (!Array.isArray(msg) || msg.length < 2) return;

    const [type, ...rest] = msg;
    if (type === 'REQ') {
      const [subId, ...filters] = rest;
      if (typeof subId === 'string') {
        clientSubs.set(subId, filters);
        pruneEvents();
        for (const { event } of recentEvents) {
          if (filters.length === 0 || filters.some((f) => matchesFilter(event, f))) {
            ws.send(JSON.stringify(['EVENT', subId, event]));
          }
        }
        ws.send(JSON.stringify(['EOSE', subId]));
      }
    } else if (type === 'CLOSE') {
      const [subId] = rest;
      if (typeof subId === 'string') {
        clientSubs.delete(subId);
      }
    } else if (type === 'EVENT') {
      const [event] = rest;
      if (!event || typeof event !== 'object') return;
      pruneEvents();
      recentEvents.push({ event, receivedAt: Date.now() });
      ws.send(JSON.stringify(['OK', event.id ?? '', true, '']));

      for (const [peerWs, subs] of subscriptions.entries()) {
        if (peerWs.readyState !== 1) continue;
        for (const [subId, filters] of subs.entries()) {
          if (filters.length === 0 || filters.some((f) => matchesFilter(event, f))) {
            peerWs.send(JSON.stringify(['EVENT', subId, event]));
          }
        }
      }
    }
  });

  ws.on('close', () => {
    subscriptions.delete(ws);
  });
});

console.log(`Local NIP-01 Nostr relay listening on ws://127.0.0.1:${wsPort}`);
