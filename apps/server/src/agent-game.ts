import {
  createRealtimeClient,
  createRoom,
  type RealtimeClient,
} from '@repo/realtime';
import {
  MIN_PLAYER_COUNT,
  type PlayerGameSnapshot,
  roomUrl,
  type ServerToClientEvents,
  type SnapshotPlayer,
} from '@repo/types';

// Plays a whole game with one agent per name (at least MIN_PLAYER_COUNT,
// default six). With no ROOM_CODE it creates a room; the first agent joins
// alone and becomes the host, then the others join and it starts the game
const serverUrl = process.env.SERVER_URL ?? 'http://localhost:3000';

const accessToken = process.env.ACCESS_TOKEN || undefined;

const roomCode =
  process.env.ROOM_CODE || (await createRoom(serverUrl, { accessToken }));

process.stderr.write(`Room ${roomCode}\n`);

const url = roomUrl(serverUrl, roomCode, accessToken);

const names =
  process.argv.slice(2).length >= MIN_PLAYER_COUNT
    ? process.argv.slice(2)
    : ['agent-1', 'agent-2', 'agent-3', 'agent-4', 'agent-5', 'agent-6'];

type Agent = {
  name: string;
  socket: RealtimeClient;
  acted: string;
  isAlive: boolean;
};

const clients: Agent[] = [];

/** How long the agents leave the debate open to the humans of their room. */
const DEBATE_MS = 120_000;

let debateTimer: NodeJS.Timeout | undefined;

/** Opens the vote for a debate without a time limit: one agent is enough. */
const endDebateLater = () => {
  clearTimeout(debateTimer);
  debateTimer = setTimeout(() => {
    clients.find((client) => client.isAlive)?.socket.emit('day:start-vote');
  }, DEBATE_MS);
};

let othersInvited = false;
let started = false;
let finished = false;

const pick = (players: SnapshotPlayer[], selfId: string) => {
  const alive = players.filter(
    (player) => player.isAlive && player.socketId !== selfId
  );

  return alive[Math.floor(Math.random() * alive.length)];
};

const act = (
  client: (typeof clients)[number],
  snapshot: PlayerGameSnapshot
) => {
  if (finished || !snapshot.pendingPrompt || !snapshot.self.socketId) return;
  const prompt = snapshot.pendingPrompt;
  const key = `${snapshot.phase}:${prompt.kind}`;

  if (client.acted === key) return;
  client.acted = key;

  const selfId = snapshot.self.socketId;
  const target = pick(snapshot.players, selfId);

  const accused = pick(
    snapshot.players.filter(({ name }) => name !== snapshot.pardonedIdiotName),
    selfId
  );

  if (prompt.kind === 'CUPID') {
    const choices = snapshot.players
      .filter((p) => p.isAlive && p.socketId !== selfId)
      .slice(0, 2);

    client.socket.emit(
      'cupid:lovers-pick',
      choices.map((p) => p.socketId)
    );
  } else if (prompt.kind === 'WEREWOLF') {
    // The same one for every werewolf, as they must agree
    const [victim] = prompt.targets;

    if (victim) client.socket.emit('werewolf:player-voted', victim.socketId);
  } else if (prompt.kind === 'DAY-VOTE') {
    if (accused) client.socket.emit('day:player-voted', accused.socketId);
  } else if (prompt.kind === 'SEER') {
    if (target) client.socket.emit('seer:picked-player', target.socketId);
  } else if (prompt.kind === 'GUARD') {
    const { targets } = prompt;
    const ward = targets[Math.floor(Math.random() * targets.length)];

    if (ward) client.socket.emit('guard:picked-player', ward.socketId);
  } else if (prompt.kind === 'WITCH-HEAL') {
    client.socket.emit('witch:skipped-heal');
  } else if (prompt.kind === 'WITCH-POISON') {
    client.socket.emit('witch:skipped-poison');
  } else if (prompt.kind === 'HUNTER') {
    const [hunted] = prompt.targets;

    if (hunted) client.socket.emit('hunter:killed-player', hunted.socketId);
  } else if (prompt.kind === 'CAPTAIN') {
    const [condemned] = prompt.targets;

    if (condemned)
      client.socket.emit('captain:picked-player', condemned.socketId);
  } else if (prompt.kind === 'SCAPEGOAT') {
    client.socket.emit(
      'scapegoat:picked-voters',
      prompt.targets.slice(0, 2).map((voter) => voter.socketId)
    );
  } else if (prompt.kind === 'LOVERS') {
    client.socket.emit('alert:lover-closed-alert');
  }
};

function startAgent(name: string) {
  const socket = createRealtimeClient(url);
  const client: Agent = { name, socket, acted: '', isAlive: true };
  /** Agents this one saw join after it. */
  let joined = 0;
  clients.push(client);
  socket.on('connect', () => {
    socket.emit('player:join', name, null, { canBeCaptain: true });
    setTimeout(() => {
      socket.emit('agent:get-state', (snapshot: PlayerGameSnapshot) => {
        process.stdout.write(
          `${JSON.stringify({ agent: name, ...snapshot })}\n`
        );
        act(client, snapshot);
      });
    }, 50);
  });

  const requestState = () =>
    socket.emit('agent:get-state', (snapshot: PlayerGameSnapshot) => {
      client.acted = '';
      process.stdout.write(`${JSON.stringify({ agent: name, ...snapshot })}\n`);

      if (snapshot.phase === 'FINISHED') finished = true;
      else act(client, snapshot);
    });

  socket.on('game:phase-changed', () => {
    clearTimeout(debateTimer);
    requestState();
  });
  socket.on('game:countdown', (phase, remainingMs) => {
    if (phase === 'DAY-DISCUSSION' && remainingMs === null) {
      endDebateLater();
    } else {
      clearTimeout(debateTimer);
    }
  });
  socket.on('alert:player-is-dead', () => {
    client.isAlive = false;
  });

  socket.on('seer:vision-result', () => {
    socket.emit('seer:closed-vision');
  });

  const promptEvents: (keyof ServerToClientEvents)[] = [
    'cupid:pick-required',
    'alert:player-is-lover',
    'seer:pick-required',
    'guard:pick-required',
    'werewolf:pick-required',
    'witch:can-heal',
    'witch:pick-poison-player',
    'hunter:pick-required',
    'captain:pick-required',
    'scapegoat:pick-required',
    'day:voting-phase-start',
  ];

  for (const promptEvent of promptEvents) {
    socket.on(promptEvent, requestState);
  }

  socket.on('game:snapshot', (snapshot: PlayerGameSnapshot) => {
    process.stdout.write(`${JSON.stringify({ agent: name, ...snapshot })}\n`);

    if (snapshot.phase === 'FINISHED') {
      finished = true;

      return;
    }

    act(client, snapshot);
  });
  socket.on('lobby:player-data', () => {
    socket.emit('lobby:get-players-list');
    socket.emit('agent:get-state', (snapshot: PlayerGameSnapshot) =>
      act(client, snapshot)
    );
  });
  const [hostName] = names;

  // Sent when joining, which makes the first agent the host
  socket.on('lobby:players-list', () => {
    if (othersInvited || name !== hostName) return;
    othersInvited = true;

    for (const other of names.slice(1)) startAgent(other);
  });
  socket.on('lobby:update-players-list', () => {
    joined += 1;

    if (started || name !== hostName || joined < names.length - 1) return;
    started = true;
    // Agents read events, they need no voice
    socket.emit('lobby:start-game', { withoutNarrator: true });
  });
  socket.on('alert:action-error', (message) => {
    client.acted = '';
    process.stderr.write(`${name}: ${message}\n`);
    setTimeout(requestState, 25);
  });
}

// SAFETY: names holds at least MIN_PLAYER_COUNT entries, so names[0] exists
startAgent(names[0] as string);

process.on('SIGINT', () => {
  for (const client of clients) client.socket.disconnect();
  process.exit(0);
});
