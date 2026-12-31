import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { env, exports } from 'cloudflare:workers';
import {
  type ClientToServerEvents,
  encodeFrame,
  type EventFrame,
  type LobbySettings,
  type PongFrame,
  type RoomInfo,
  parseServerFrame,
  roomUrl,
  type ServerFrame,
} from '@repo/types';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GameRuntime } from '@/game-runtime';
import type { WebSocketHost } from '@/server/websocket-host';
import worker from '../src/index';

const ORIGIN = 'http://game.test';
const WS_SCHEME = /^ws/;
const open: Client[] = [];

/** A raw WebSocket client of one room, recording every frame it gets. */
class Client {
  readonly frames: ServerFrame[] = [];
  private readonly waiters: (() => void)[] = [];
  private readonly socket: WebSocket;

  constructor(socket: WebSocket) {
    this.socket = socket;
    socket.addEventListener('message', (message) => {
      const frame = parseServerFrame(String(message.data));

      if (!frame) {
        throw new Error(`Malformed server frame: ${String(message.data)}`);
      }

      this.frames.push(frame);

      for (const wake of this.waiters.splice(0)) {
        wake();
      }
    });
  }

  emit(event: keyof ClientToServerEvents, ...args: unknown[]) {
    this.socket.send(encodeFrame({ event, args }));
  }

  ping(n: number) {
    this.socket.send(JSON.stringify({ ping: n }));
  }

  events() {
    return this.frames.flatMap((frame) =>
      'event' in frame ? [frame.event] : []
    );
  }

  /** The first frame matching `match`, waiting up to 2s for it. */
  async next<F extends ServerFrame>(
    match: (frame: ServerFrame) => frame is F
  ): Promise<F> {
    const deadline = Date.now() + 2000;

    while (Date.now() < deadline) {
      const found = this.frames.find(match);

      if (found) {
        return found;
      }

      await new Promise<void>((resolve) => {
        this.waiters.push(resolve);
        setTimeout(resolve, 50);
      });
    }

    throw new Error(`No matching frame; got ${JSON.stringify(this.frames)}`);
  }

  event(name: string) {
    return this.next(
      (frame): frame is EventFrame => 'event' in frame && frame.event === name
    );
  }

  /** The first heartbeat reply. */
  pong() {
    return this.next((frame): frame is PongFrame => 'pong' in frame);
  }

  close() {
    this.socket.close(1000);
  }
}

function request(path: string, init?: RequestInit) {
  return exports.default.fetch(`${ORIGIN}${path}`, init);
}

const upgrade = { headers: { Upgrade: 'websocket' } };

/** The code of a room API answer. */
async function readCode(response: Response) {
  // SAFETY: the Worker answers the room API with a RoomInfo (src/index.ts)
  const { code } = (await response.json()) as RoomInfo;

  return code;
}

/** Creates a room through the API and returns its code. */
async function newRoom() {
  const response = await request('/rooms', { method: 'POST' });
  expect(response.status).toBe(201);
  const code = await readCode(response);

  return code;
}

async function connect(code: string, upgraded?: Response) {
  const response = upgraded ?? (await request(`/room/${code}`, upgrade));
  const socket = response.webSocket;

  if (response.status !== 101 || !socket) {
    throw new Error(`Upgrade failed with ${response.status}`);
  }

  socket.accept();
  const client = new Client(socket);
  open.push(client);

  return client;
}

/** Lets in-flight frames land before asserting that nothing arrived. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 200));

type Room = { host: WebSocketHost; runtime: GameRuntime };

const roomStub = (code: string) =>
  env.GAME_ROOM.get(env.GAME_ROOM.idFromName(code));

/** Runs `inspect` inside a room's Durable Object, on its game. */
function inRoom<R>(code: string, inspect: (room: Room) => R) {
  return runInDurableObject(roomStub(code), (instance) => {
    // The game is private to the Durable Object; only tests reach in
    const room = instance['room'];

    if (!room) {
      throw new Error(`Room ${code} has no game`);
    }

    return inspect(room);
  });
}

/** Waits until the room has seen every client socket close. */
async function emptied(code: string) {
  for (let attempt = 0; attempt < 40; attempt++) {
    if ((await inRoom(code, (room) => room.host.size)) === 0) {
      return;
    }

    await new Promise((resolve) => setTimeout(resolve, 50));
  }

  throw new Error(`Room ${code} still has sockets`);
}

/** Four players join a room, and its host starts the game, unnarrated. */
async function startGame(code: string) {
  const players = await Promise.all(
    ['A', 'B', 'C', 'D'].map(() => connect(code))
  );

  for (const [index, player] of players.entries()) {
    player.emit('player:join', `Player ${index + 1}`);
    await player.event('lobby:player-data');
  }

  players[0]?.emit('lobby:start-game', { withoutNarrator: true });

  for (const player of players) {
    await player.event('player:role-assigned');
  }

  return players;
}

/** Lets the werewolves win at once. */
function finishGame(code: string) {
  return inRoom(code, ({ runtime }) => {
    for (const player of runtime.game.getAlivePlayers()) {
      if (player.getRole() !== 'WEREWOLF') {
        player.kill();
      }
    }

    return runtime.segmentsManager.isGameOver();
  });
}

afterEach(() => {
  for (const client of open.splice(0)) {
    client.close();
  }
});

const GENERATED_CODE = /^[2-9A-HJKMNP-TV-Z]{8}$/;

describe('routing', () => {
  it.each(['/room/bad!code', '/room/', `/room/${'x'.repeat(65)}`, '/room/a/b'])(
    'rejects the room path %s with 400',
    async (path) => {
      const response = await request(path, {
        headers: { Upgrade: 'websocket' },
      });

      expect(response.status).toBe(400);
    }
  );

  it('rejects a bad code in the room API with 400', async () => {
    const response = await request('/rooms/bad!code');
    expect(response.status).toBe(400);
  });

  it('answers 426 to a room request that is not a WebSocket upgrade', async () => {
    const response = await request('/room/TEST');
    expect(response.status).toBe(426);
    expect(response.headers.get('Upgrade')).toBe('websocket');
  });

  it('accepts a trailing slash and answers the app-level heartbeat', async () => {
    const client = await connect(`${await newRoom()}/`);
    client.ping(7);
    expect(await client.pong()).toEqual({ pong: 7 });
  });
});

describe('creating and finding rooms', () => {
  it('creates rooms with short, distinct, unambiguous codes', async () => {
    const codes = await Promise.all(Array.from({ length: 10 }, newRoom));

    for (const code of codes) {
      expect(code).toMatch(GENERATED_CODE);
    }

    expect(new Set(codes).size).toBe(codes.length);
  });

  it('finds a created room, whatever the case of its code', async () => {
    const code = await newRoom();

    for (const asTyped of [code, code.toLowerCase()]) {
      const response = await request(`/rooms/${asTyped}`);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ code });
    }
  });

  it('answers 404 for a code that was never created', async () => {
    const response = await request('/rooms/NEVERMADE');
    expect(response.status).toBe(404);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
  });

  it('refuses sockets to a code that was never created', async () => {
    const response = await request('/room/NOSUCHROOM', upgrade);
    expect(response.status).toBe(404);
  });

  it('lets the room API be read from another origin', async () => {
    const response = await request('/rooms', { method: 'POST' });
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
  });
});

describe('rooms', () => {
  it('sends lobby events to a joining client and its room', async () => {
    const code = await newRoom();
    const alice = await connect(code);
    const bob = await connect(code);

    alice.emit('player:join', 'Alice');
    const data = await alice.event('lobby:player-data');
    expect(data.args[0]).toMatchObject({ name: 'Alice' });
    const update = await bob.event('lobby:update-players-list');
    expect(update.args[0]).toMatchObject({ name: 'Alice' });
  });

  it('isolates rooms from each other', async () => {
    const [redCode, blueCode] = await Promise.all([newRoom(), newRoom()]);
    const red = await connect(redCode);
    const redWatcher = await connect(redCode);
    const blue = await connect(blueCode);

    red.emit('player:join', 'Alice');
    await redWatcher.event('lobby:update-players-list');

    // The same name is free in another room, and nothing crosses over
    blue.emit('player:join', 'Alice');
    await blue.event('lobby:player-data');
    await settle();
    expect(blue.events()).toEqual(['lobby:player-data']);
    expect(redWatcher.events()).toEqual(['lobby:update-players-list']);
  });

  it('starts only the room whose host asked', async () => {
    const [waitingCode, playingCode] = await Promise.all([
      newRoom(),
      newRoom(),
    ]);

    const host = await connect(waitingCode);
    host.emit('player:join', 'Host');
    await host.event('lobby:player-data');

    await startGame(playingCode);
    expect(
      await inRoom(waitingCode, ({ runtime }) => ({
        started: runtime.segmentsManager.hasStarted(),
        players: runtime.game.getPlayerList().size,
      }))
    ).toEqual({ started: false, players: 1 });
  });

  it('treats room codes case-insensitively', async () => {
    const code = await newRoom();
    const lower = await connect(code.toLowerCase());
    const upper = await connect(code);

    lower.emit('player:join', 'Alice');
    await lower.event('lobby:player-data');
    upper.emit('player:join', 'alice');
    const rejected = await upper.event('lobby:join-rejected');
    expect(rejected.args).toEqual(['Name already taken']);
  });

  it('starts the game once the room is full', async () => {
    const code = await newRoom();
    await startGame(code);
    expect(
      await inRoom(code, ({ runtime }) => runtime.segmentsManager.hasStarted())
    ).toBe(true);
  });

  it('holds a full room until a narrator registers', async () => {
    const code = await newRoom();

    const hasStarted = () =>
      inRoom(code, ({ runtime }) => runtime.segmentsManager.hasStarted());

    for (const name of ['A', 'B', 'C', 'D']) {
      const player = await connect(code);
      player.emit('player:join', name, {
        expectedPlayers: 4,
        werewolfCount: null,
      });
      await player.event('lobby:player-data');
    }

    expect(await hasStarted()).toBe(false);

    const tv = await connect(code);
    tv.emit('narrator:register');
    await tv.event('narrator:play');
    expect(await hasStarted()).toBe(true);
  });

  it('ignores admin events by default', async () => {
    const code = await newRoom();
    const [player] = await startGame(code);
    const dashboard = await connect(code);
    dashboard.emit('admin:next-segment');
    dashboard.emit('admin:mock-hunter-event');
    await settle();
    expect(
      await inRoom(code, ({ runtime }) =>
        runtime.segmentsManager.getCurrentSegmentType()
      )
    ).toBe('CUPID');
    expect(player?.events()).not.toContain('alert:action-error');
  });
});

/** Calls the Worker directly, so a test can pick its env (ACCESS_TOKEN). */
const fetchWith = (
  url: string,
  workerEnv: Env & { ACCESS_TOKEN?: string },
  init: { method?: string; headers?: Record<string, string> } = upgrade
) => worker.fetch(new Request(url, init), workerEnv);

/** The http URL of room `code`, with `token` when given. */
const httpRoomUrl = (code: string, token?: string) =>
  roomUrl(ORIGIN, code, token).replace(WS_SCHEME, 'http');

describe('admission', () => {
  it('refuses connections over MAX_CONNECTIONS_PER_ROOM with 503', async () => {
    const code = await newRoom();
    await Promise.all(Array.from({ length: 6 }, () => connect(code)));
    const response = await request(`/room/${code}`, upgrade);
    expect(response.status).toBe(503);
  });

  const withToken = { ...env, ACCESS_TOKEN: 's3cret' };

  it.each([
    ['missing', undefined],
    ['wrong', 'guess'],
    ['longer', 's3cret-and-more'],
  ])('answers 401 to a %s token', async (_, token) => {
    const code = await newRoom();
    const query = token ? `?token=${token}` : '';

    const responses = await Promise.all([
      fetchWith(httpRoomUrl(code, token), withToken),
      fetchWith(`${ORIGIN}/rooms${query}`, withToken, { method: 'POST' }),
      fetchWith(`${ORIGIN}/rooms/${code}${query}`, withToken, {}),
    ]);

    expect(responses.map((response) => response.status)).toEqual([
      401, 401, 401,
    ]);
  });

  it('creates, finds and connects with the right token', async () => {
    const created = await fetchWith(`${ORIGIN}/rooms?token=s3cret`, withToken, {
      method: 'POST',
    });

    const code = await readCode(created);

    const found = await fetchWith(
      `${ORIGIN}/rooms/${code}?token=s3cret`,
      withToken,
      {}
    );

    expect(found.status).toBe(200);

    const client = await connect(
      code,
      await fetchWith(httpRoomUrl(code, 's3cret'), withToken)
    );

    client.ping(1);
    expect(await client.pong()).toEqual({ pong: 1 });
  });

  it('is open when no token is configured', async () => {
    const code = await newRoom();
    const response = await fetchWith(httpRoomUrl(code), { ...env });
    expect(response.status).toBe(101);
    await connect(code, response);
  });
});

describe('room lifecycle', () => {
  it('leaves no deadline running once the game is finished', async () => {
    const code = await newRoom();
    await startGame(code);
    expect(
      await inRoom(code, ({ runtime }) =>
        runtime.segmentsManager.getRemainingDeadlineMs()
      )
    ).not.toBeNull();
    expect(await finishGame(code)).toBe(true);
    expect(
      await inRoom(code, ({ runtime }) =>
        runtime.segmentsManager.getRemainingDeadlineMs()
      )
    ).toBeNull();
  });

  it('keeps the seat of a host who left alone to share the code', async () => {
    const code = await newRoom();
    const alice = await connect(code);
    alice.emit('player:join', 'Alice');
    await alice.event('lobby:player-data');
    alice.close();
    await emptied(code);

    const again = await connect(code);
    again.emit('player:join', 'Alice');
    const snapshot = await again.event('game:snapshot');
    expect(snapshot.args[0]).toMatchObject({
      phase: 'LOBBY',
      self: { name: 'Alice' },
    });
  });

  it('resets a finished game its last client left', async () => {
    const code = await newRoom();
    const players = await startGame(code);
    await finishGame(code);

    for (const player of players) {
      player.close();
    }

    await emptied(code);
    expect(
      await inRoom(code, ({ runtime }) => ({
        started: runtime.segmentsManager.hasStarted(),
        players: runtime.game.getPlayerList().size,
      }))
    ).toEqual({ started: false, players: 0 });

    const fresh = await connect(code);
    fresh.emit('player:join', 'Newcomer');
    await fresh.event('lobby:player-data');
  });

  it('keeps a game in progress for its players to come back', async () => {
    const code = await newRoom();
    const players = await startGame(code);

    for (const player of players) {
      player.close();
    }

    await emptied(code);
    expect(
      await inRoom(code, ({ runtime }) => ({
        started: runtime.segmentsManager.hasStarted(),
        players: runtime.game.getPlayerList().size,
      }))
    ).toEqual({ started: true, players: 4 });

    const back = await connect(code);
    back.emit('player:join', 'Player 1');
    await back.event('game:snapshot');
  });
});

/** The settings that start a room by itself with its fourth player. */
const FOUR_PLAYERS = { expectedPlayers: 4, werewolfCount: null };

/** Four players join a narrated room, which starts by itself. */
async function joinAll(
  code: string,
  settings: LobbySettings | null = FOUR_PLAYERS
) {
  const players: Client[] = [];

  for (const name of ['A', 'B', 'C', 'D']) {
    const player = await connect(code);
    player.emit('player:join', name, settings);
    await player.event('lobby:player-data');
    players.push(player);
  }

  return players;
}

/** The end screen's only button: each phone gives up its room. */
function quitAll(players: Client[]) {
  for (const player of players) {
    player.emit('lobby:leave');
    player.close();
  }
}

const hasStarted = (code: string) =>
  inRoom(code, ({ runtime }) => runtime.segmentsManager.hasStarted());

describe('playing again', () => {
  it('lets players who quit play a new room at once, the narrator with its code', async () => {
    const first = await newRoom();
    const players = await startGame(first);
    await finishGame(first);
    quitAll(players);

    const second = await newRoom();
    const again = await joinAll(second);
    expect(await hasStarted(second)).toBe(false);
    const tv = await connect(second);
    tv.emit('narrator:register');

    for (const player of again) {
      await player.event('player:role-assigned');
    }
  });

  it('keeps the narrator when everyone quits and joins the same code again', async () => {
    const code = await newRoom();
    const tv = await connect(code);
    tv.emit('narrator:register');
    const players = await joinAll(code);

    for (const player of players) {
      await player.event('player:role-assigned');
    }

    await finishGame(code);
    quitAll(players);
    await expect
      .poll(() =>
        inRoom(code, ({ runtime }) => runtime.game.isAnyoneConnected())
      )
      .toBe(false);

    // Nobody created the room this time, so its host starts it by hand
    const again = await joinAll(code, null);
    expect(await hasStarted(code)).toBe(false);
    again[0]?.emit('lobby:start-game');

    for (const player of again) {
      await player.event('player:role-assigned');
    }

    expect(tv.events()).toContain('narrator:play');
  });
});

/** The time limits a room's game was started with. */
const limits = (code: string) =>
  inRoom(code, ({ runtime }) => runtime.segmentsManager.getTimeLimits());

describe('time limits', () => {
  it('leaves the debate and the werewolves without one by default', async () => {
    const code = await newRoom();
    await startGame(code);
    expect(await limits(code)).toEqual({ debateMs: null, werewolfMs: null });
    // The configuration must not override what a room chooses
    expect(env).not.toHaveProperty('DAY_DISCUSSION_MS');
    expect(env).not.toHaveProperty('DAY_VOTE_DELAY_MS');
    expect(env).not.toHaveProperty('WEREWOLF_TIMEOUT_MS');
  });

  it('gives the game what the creator chose', async () => {
    const code = await newRoom();
    const tv = await connect(code);
    tv.emit('narrator:register');

    const [player] = await joinAll(code, {
      ...FOUR_PLAYERS,
      debateSeconds: 300,
      werewolfSeconds: 60,
    });

    await player?.event('player:role-assigned');
    expect(await limits(code)).toEqual({
      debateMs: 300_000,
      werewolfMs: 60_000,
    });
  });
});

const LOG_TOKEN = 'log-s3cret';

/** Asks for the log of a room's games, with `token` when given. */
const requestLog = (
  code: string,
  token?: string,
  workerEnv: Env & { LOG_TOKEN?: string } = { ...env, LOG_TOKEN }
) =>
  worker.fetch(
    new Request(`${ORIGIN}/rooms/${code}/log`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    }),
    workerEnv
  );

const readLog = async (code: string) =>
  (await requestLog(code, LOG_TOKEN)).text();

describe('room logs', () => {
  it('tells its owner what is happening in a game', async () => {
    const code = await newRoom();
    const [player] = await startGame(code);
    const joined = await player?.event('lobby:player-data');

    const [, sessionToken] =
      /"sessionToken":"([^"]+)"/.exec(JSON.stringify(joined)) ?? [];

    const log = await readLog(code);

    expect(log).toContain('ROOM OPENS');
    expect(log).toMatch(/sends player:join \["Player 1"\]/);
    expect(log).toContain('Player 1 sends lobby:start-game');
    expect(log).toMatch(/roles dealt, alive: \["Player 1 \([A-Z]+\)"/);
    expect(sessionToken).toBeDefined();
    expect(log).not.toContain(sessionToken);
  });

  it('is closed to anyone else, players included', async () => {
    const code = await newRoom();
    await startGame(code);

    const responses = await Promise.all([
      requestLog(code),
      requestLog(code, 'guess'),
      requestLog(code, 'undefined', { ...env }),
      requestLog(code, '', { ...env, LOG_TOKEN: '' }),
      request(`/rooms/${code}/log`),
    ]);

    for (const response of responses) {
      expect(response.status).toBe(401);
      expect(await response.text()).not.toContain('Player');
    }
  });

  it('answers 404 for a room without any', async () => {
    expect((await requestLog('NEVERMADE', LOG_TOKEN)).status).toBe(404);
    expect((await requestLog(await newRoom(), LOG_TOKEN)).status).toBe(404);
  });

  it('keeps every game played in the room, in order', async () => {
    const code = await newRoom();
    const [player] = await startGame(code);
    await finishGame(code);
    player?.emit('game:restart');
    await player?.event('game:restarted');
    player?.emit('player:join', 'Someone new');
    await settle();

    const log = await readLog(code);
    expect(log.indexOf('GAME STARTS')).toBeLessThan(log.indexOf('GAME OVER'));
    expect(log.indexOf('GAME OVER')).toBeLessThan(log.indexOf('NEW LOBBY'));
    expect(log.indexOf('NEW LOBBY')).toBeLessThan(log.indexOf('Someone new'));
  });

  it('outlives the room, for a time', async () => {
    const code = await newRoom();

    for (const player of await startGame(code)) {
      player.close();
    }

    await emptied(code);
    await finishGame(code);
    expect(await runDurableObjectAlarm(roomStub(code))).toBe(true);
    expect(await isFound(code)).toBe(false);
    expect(await readLog(code)).toContain('GAME OVER');

    expect(await runDurableObjectAlarm(roomStub(code))).toBe(true);
    expect((await requestLog(code, LOG_TOKEN)).status).toBe(404);
  });

  it('stores a flood of lines in parts, as a value has a maximum size', async () => {
    const code = await newRoom();
    await runInDurableObject(roomStub(code), async (instance, state) => {
      for (let sent = 0; sent < 3000; sent += 1) {
        instance['log'].write('x'.repeat(1000));
      }

      const lines = (await instance.readLog()).split('\n');
      expect(lines).toHaveLength(3000);
      const parts = await state.storage.list<string>({ prefix: 'log:' });
      const sizes = [...parts.values()].map((part) => part.length);
      expect(Math.max(...sizes)).toBeLessThan(510_000);
    });
  });

  it('never stops a game when it cannot be stored', async () => {
    const code = await newRoom();
    const [player] = await startGame(code);
    await runInDurableObject(roomStub(code), (instance, state) => {
      vi.spyOn(state.storage, 'put').mockRejectedValue(new Error('full'));
      instance['log'].flush();
    });

    player?.emit('lobby:start-game');
    const refused = await player?.event('alert:action-error');
    expect(refused?.args).toEqual(['Game already started']);
    vi.restoreAllMocks();
  });
});

/** Whether the room API still finds room `code`. */
const isFound = async (code: string) =>
  (await request(`/rooms/${code}`)).status === 200;

describe('room expiry', () => {
  it('deletes a room nobody joined', async () => {
    const code = await newRoom();
    expect(await runDurableObjectAlarm(roomStub(code))).toBe(true);
    expect(await isFound(code)).toBe(false);
    expect((await request(`/room/${code}`, upgrade)).status).toBe(404);
  });

  it('deletes a room once its last client left', async () => {
    const code = await newRoom();
    const alice = await connect(code);
    alice.emit('player:join', 'Alice');
    await alice.event('lobby:player-data');
    alice.close();
    await emptied(code);

    expect(await runDurableObjectAlarm(roomStub(code))).toBe(true);
    expect(await isFound(code)).toBe(false);
  });

  it('keeps a room someone is connected to', async () => {
    const code = await newRoom();
    await connect(code);
    await runDurableObjectAlarm(roomStub(code));
    expect(await isFound(code)).toBe(true);
  });

  it('keeps a game in progress until it ends', async () => {
    const code = await newRoom();
    const players = await startGame(code);

    for (const player of players) {
      player.close();
    }

    await emptied(code);

    await runDurableObjectAlarm(roomStub(code));
    expect(await isFound(code)).toBe(true);
    // Still waiting: the check was rescheduled
    await finishGame(code);
    expect(await runDurableObjectAlarm(roomStub(code))).toBe(true);
    expect(await isFound(code)).toBe(false);
  });
});
