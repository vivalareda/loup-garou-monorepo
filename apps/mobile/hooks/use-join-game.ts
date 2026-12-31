import {
  isPlayerCount,
  type LobbySettings,
  MAX_PLAYER_COUNT,
  maxWerewolfCount,
  MIN_PLAYER_COUNT,
  type Player,
} from '@repo/types';
import type { RealtimeClient } from '@repo/realtime';

/** Server rejection reasons, translated for the join screen. */
const JOIN_REJECTION_MESSAGES = new Map([
  ['Invalid name', 'Entrez un nom valide.'],
  ['Name already taken', 'Ce nom est déjà pris.'],
  ['Player already joined', 'Vous avez déjà rejoint la partie.'],
  ['Game is full', 'La partie est complète.'],
  ['Game already started', 'La partie a déjà commencé.'],
]);

export function translateJoinRejection(reason: string) {
  return (
    JOIN_REJECTION_MESSAGES.get(reason) ?? 'Impossible de rejoindre la partie.'
  );
}

/** A typed number; null when left empty, NaN when it is no number. */
function parseOptionalNumber(input: string) {
  const trimmed = input.trim();

  return trimmed ? Number(trimmed) : null;
}

/** The creator's settings, or the message to show about them. */
export type ParsedSettings =
  | { ok: true; settings: Required<LobbySettings> }
  | { ok: false; error: string };

/** The creator's `options`, with their two optional numbers read as typed. */
export function parseLobbySettings(
  playersInput: string,
  werewolvesInput: string,
  options: Required<LobbySettings>
): ParsedSettings {
  const expectedPlayers = parseOptionalNumber(playersInput);
  const werewolfCount = parseOptionalNumber(werewolvesInput);

  if (expectedPlayers !== null && !isPlayerCount(expectedPlayers)) {
    return {
      ok: false,
      error: `Entrez entre ${MIN_PLAYER_COUNT} et ${MAX_PLAYER_COUNT} joueurs, ou laissez vide.`,
    };
  }

  if (werewolfCount !== null) {
    const players = expectedPlayers ?? MAX_PLAYER_COUNT;
    const most = maxWerewolfCount(players);

    if (!Number.isInteger(werewolfCount) || werewolfCount < 1) {
      return {
        ok: false,
        error: 'Entrez au moins 1 loup-garou, ou laissez vide.',
      };
    }

    if (werewolfCount > most) {
      return {
        ok: false,
        error: `À ${players} joueurs, ${most} ${most > 1 ? 'loups-garous' : 'loup-garou'} au maximum.`,
      };
    }
  }

  return { ok: true, settings: { ...options, expectedPlayers, werewolfCount } };
}

/**
 * Trim and submit the player's name. Returns false (and emits nothing)
 * when the name is empty — the caller shows the validation message.
 * `settings` come from the lobby's creator only.
 */
export function submitJoin(
  socket: RealtimeClient,
  name: string,
  settings: LobbySettings | null = null
) {
  const trimmedName = name.trim();

  if (!trimmedName) {
    return false;
  }

  socket.emit('player:join', trimmedName, settings, { canBeCaptain: true });

  return true;
}

/**
 * Registers the join-response listeners and returns their cleanup.
 * Persistent `on` listeners (not `once`): a rejected join followed by a
 * retry must not stack a stale success handler per tap.
 */
export function registerJoinListeners(
  socket: RealtimeClient,
  handlers: {
    onJoined: (player: Player) => void;
    onRejected: (message: string) => void;
  }
) {
  const onPlayerData = (player: Player) => {
    handlers.onJoined(player);
  };

  const onRejection = (reason: string) => {
    handlers.onRejected(translateJoinRejection(reason));
  };

  socket.on('lobby:player-data', onPlayerData);
  socket.on('lobby:join-rejected', onRejection);

  return () => {
    socket.off('lobby:player-data', onPlayerData);
    socket.off('lobby:join-rejected', onRejection);
  };
}
