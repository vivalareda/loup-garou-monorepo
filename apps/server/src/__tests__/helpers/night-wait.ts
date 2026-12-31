import type { Game } from '@/core/game';
import type { EventsActions } from '@/server/events-actions';

/** The village has talked enough: every living player is ready to sleep. */
export function endTheTalk(game: Game, eventsActions: EventsActions) {
  for (const player of game.getAlivePlayers()) {
    eventsActions.submitReadyForNight(player);
  }
}
