import { DeathManager } from '@/core/death-manager';
import { Game } from '@/core/game';
import { GameRecord } from '@/core/game-record';
import { SpecialScenarios } from '@/core/special-scenarios';
import { AudioManager } from '@/segments/audio-manager';
import type { Narrator } from '@/segments/narrator';
import { SegmentsManager } from '@/segments/segments-manager';
import type { ConnectionHost } from '@/server/connection';
import { DashboardNarrator } from '@/server/dashboard-narrator';
import { EventsActions } from '@/server/events-actions';
import { GameEvents } from '@/server/server-events';

export type GameRuntimeOptions = {
  /** The transport every client connects through. */
  host: ConnectionHost;
  /**
   * Plays the narration. A `DashboardNarrator` is also wired to the
   * dashboard tab that registers as narrator over `host`.
   */
  narrator: Narrator;
  /**
   * Registers the dashboard's testing tools (`admin:*`, `admin:mock-*`),
   * which let any client advance phases, inject players or change deaths.
   * Off, those events are ignored.
   */
  adminEvents: boolean;
  /** Keeps the record of the games (see `GameRecord`); by default, nothing. */
  record?: GameRecord;
};

export type GameRuntime = {
  game: Game;
  segmentsManager: SegmentsManager;
  events: GameEvents;
  /**
   * Starts a new game in place: the same objects keep serving the
   * connected clients, so no second `connection` handler is registered.
   *
   * Work still in flight for the old game runs in its segment's fibers,
   * which the reset interrupts: a narration sequence stops at its pending
   * clip, a pending hunter pick is cancelled with its timeout, and the
   * deadline and lovers alerts never fire, so nothing leaks into the
   * new game.
   */
  reset: () => void;
};

/**
 * Builds one game and attaches its socket handlers (and the dashboard
 * narrator's, if any) to `host`. Shared by the Node entry (index.ts) and
 * the Worker's Durable Object, so it must import nothing Node-only.
 */
export function createGameRuntime({
  host,
  narrator,
  adminEvents,
  record = new GameRecord(),
}: GameRuntimeOptions): GameRuntime {
  const deathManager = new DeathManager();
  const game = new Game(host, deathManager, { record });
  const audioManager = new AudioManager(deathManager, narrator);
  const specialScenarios = new SpecialScenarios(game, audioManager);

  const segmentsManager = new SegmentsManager(
    game,
    host,
    audioManager,
    specialScenarios
  );

  const eventsActions = new EventsActions(game, segmentsManager, host);
  const events = new GameEvents(game, segmentsManager, host, eventsActions);
  events.setupSocketHandlers({ adminEvents });

  if (narrator instanceof DashboardNarrator) {
    wireDashboardNarrator(host, narrator, events);
  }

  return { game, segmentsManager, events, reset: () => events.resetGame() };
}

/**
 * Forwards the narrator events of every client to the dashboard narrator,
 * and tells the lobby whether it has one.
 */
function wireDashboardNarrator(
  host: ConnectionHost,
  narrator: DashboardNarrator,
  events: GameEvents
) {
  events.setHasNarrator(narrator.isAttached);

  host.on('connection', (connection) => {
    connection.on('narrator:register', () => {
      narrator.attach(connection.id);
      events.setHasNarrator(narrator.isAttached);
    });
    connection.on('narrator:done', (clipId) =>
      narrator.complete(connection.id, clipId)
    );
    connection.on('disconnect', () => {
      narrator.detach(connection.id);
      events.setHasNarrator(narrator.isAttached);
    });
  });
}
