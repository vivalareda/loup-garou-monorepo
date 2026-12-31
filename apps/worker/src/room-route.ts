import { isRoomCode, parseRoomsRequest } from '@repo/types';

const ROOM_PREFIX = '/room/';
const TRAILING_SLASH = /\/$/;
const LOG_PATH = /^\/rooms\/([^/]+)\/log$/;

export type Route =
  /** `/room/<code>`: a WebSocket into that room's game. */
  | { kind: 'socket'; code: string }
  /** `POST /rooms`: create a room. */
  | { kind: 'create' }
  /** `GET /rooms/<code>`: does that room exist? */
  | { kind: 'find'; code: string }
  /** `GET /rooms/<code>/log`: what happened in its games, for the owner. */
  | { kind: 'log'; code: string }
  | { kind: 'bad-code' }
  /** Anything else: the dashboard's static files. */
  | { kind: 'other' };

/**
 * Classifies a request. Rooms are keyed by the upper-cased code, so
 * `abcd` and `ABCD` are the same room. The code rules are the clients'
 * own (`isRoomCode`, what `roomUrl` accepts), so every URL a client
 * builds reaches a room.
 */
export function routeRequest(method: string, pathname: string): Route {
  const call = parseRoomsRequest(method, pathname);

  if (call) {
    return call.kind === 'find'
      ? { kind: 'find', code: call.code.toUpperCase() }
      : call;
  }

  const logCode = LOG_PATH.exec(pathname)?.[1];

  if (method === 'GET' && logCode !== undefined) {
    return isRoomCode(logCode)
      ? { kind: 'log', code: logCode.toUpperCase() }
      : { kind: 'bad-code' };
  }

  if (!pathname.startsWith(ROOM_PREFIX)) {
    return { kind: 'other' };
  }

  const code = pathname.slice(ROOM_PREFIX.length).replace(TRAILING_SLASH, '');

  if (!isRoomCode(code)) {
    return { kind: 'bad-code' };
  }

  return { kind: 'socket', code: code.toUpperCase() };
}

/** True for a WebSocket upgrade request. */
export function isWebSocketUpgrade(request: Request) {
  return request.headers.get('Upgrade')?.toLowerCase() === 'websocket';
}

/** 426 for a plain request where only a WebSocket upgrade is served. */
export function upgradeRequired() {
  return new Response('Expected a WebSocket upgrade', {
    status: 426,
    headers: { Upgrade: 'websocket' },
  });
}
