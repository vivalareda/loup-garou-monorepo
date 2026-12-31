/**
 * All possible causes of death in the Loup-Garou game
 */
export type DeathCause =
  | 'WEREWOLVES' // Killed by werewolves during night phase
  | 'WITCH_POISON' // Poisoned by witch during night phase
  | 'DAY_VOTE' // Eliminated by village vote during day phase
  | 'SCAPEGOAT' // Paid for a tied vote in place of the tied players
  | 'HUNTER_REVENGE' // Shot by hunter when hunter dies
  | 'PARTNER_SUICIDE' // Partner dies when their lover dies
  | 'LEFT_GAME'; // Disconnected and never came back

export type DeathInfo = {
  playerId: string;
  playerName: string;
  /**
   * Left out of the night's deaths, as whether the werewolves or the witch
   * struck is secret: only the phone of the player who died gets it.
   */
  cause?: DeathCause;
  timestamp: Date;
  metadata?: {
    hunterId?: string;
    loverId?: string;
    voteCount?: number;
  };
};

export type PendingDeath = {
  playerId: string;
  cause: DeathCause;
  metadata?: DeathInfo['metadata'];
};
