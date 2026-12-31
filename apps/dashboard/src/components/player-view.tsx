import { isGamePlayer, type Role } from '@repo/types';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { useMockPlayerStore } from '@/store/mock-players';
import { DayVoteModal } from './day-vote-modal';
import { HunterVoteModal } from './hunter-vote-modal';
import { ScapegoatChoice } from './scapegoat-choice';
import { WerewolfSimulationModal } from './werewolf-simulation-modal';
import { WerewolfVotingModal } from './werewolf-voting-modal';
import { WitchHealModal } from './witch-heal-modal';
import { WitchPoisonModal } from './witch-poison-modal';

const ROLE_BADGE_CLASSES: Record<Role, string> = {
  WEREWOLF: 'bg-red-100 text-red-800',
  WITCH: 'bg-purple-100 text-purple-800',
  SEER: 'bg-blue-100 text-blue-800',
  HUNTER: 'bg-orange-100 text-orange-800',
  SCAPEGOAT: 'bg-lime-100 text-lime-800',
  CUPID: 'bg-pink-100 text-pink-800',
  VILLAGER: 'bg-green-100 text-green-800',
  ELDER: 'bg-lime-100 text-lime-800',
  GUARD: 'bg-sky-100 text-sky-800',
  VILLAGE_IDIOT: 'bg-lime-100 text-lime-800',
};

function getStatusClassName(
  status: 'waiting' | 'in-game' | 'disconnected'
): string {
  if (status === 'in-game') {
    return 'bg-green-100 text-green-800';
  }

  if (status === 'waiting') {
    return 'bg-yellow-100 text-yellow-800';
  }

  return 'bg-gray-100 text-gray-600';
}

export function PlayerView() {
  const [isWerewolfVotingOpen, setIsWerewolfVotingOpen] = useState(false);

  const [isWerewolfSimulationOpen, setIsWerewolfSimulationOpen] =
    useState(false);

  const {
    players,
    activePlayerId,
    connectPlayer,
    disconnectPlayer,
    sendLoverClosedAlert,
    toggleLoverSelection,
    sendLoverSelection,
    assignWerewolfRole,
    assignWitchRole,
    simulateAllWerewolfVotes,
    // Witch actions from store
    healPlayer,
    skipHeal,
    poisonPlayer,
    skipPoison,
    closeHealModal,
    closePoisonModal,
    // Day vote actions from store
    simulateAllDayVotes,
    pickSeerTarget,
    protectAsGuard,
    settleTieAsCaptain,
    chooseTomorrowsVoters,
    getReadyForNight,
  } = useMockPlayerStore();

  const activePlayer = activePlayerId ? players.get(activePlayerId) : null;

  if (!activePlayer) {
    return (
      <div className="flex flex-1 items-center justify-center bg-gray-50">
        <div className="text-center text-gray-500">
          <div className="mb-4 text-6xl">🎮</div>
          <h2 className="mb-2 text-xl font-semibold">No Player Selected</h2>
          <p>Select a player from the sidebar to view their state</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 bg-gray-50 overflow-y-auto">
      <div className="mx-auto max-w-5xl p-6">
        <div className="mb-6 rounded-lg border border-gray-200 bg-white p-6 shadow-sm">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h1 className="text-2xl font-bold text-gray-800">
                {activePlayer.name}
              </h1>
              <div className="mt-1 flex items-center gap-2">
                <span
                  className={`rounded px-2 py-1 text-xs font-medium${getStatusClassName(activePlayer.status)}`}
                >
                  {activePlayer.status}
                </span>
                <span
                  className={`rounded px-2 py-1 text-xs font-medium${
                    activePlayer.isConnected
                      ? 'bg-green-100 text-green-800'
                      : 'bg-red-100 text-red-800'
                  }`}
                >
                  {activePlayer.isConnected ? 'Connected' : 'Disconnected'}
                </span>
                {activePlayer.isLover && (
                  <span className="rounded bg-red-100 px-2 py-1 text-xs font-medium text-red-800">
                    💕 Lover
                  </span>
                )}
                {activePlayer.isCaptain && (
                  <span className="rounded bg-amber-100 px-2 py-1 text-xs font-medium text-amber-800">
                    ⭐ Captain
                  </span>
                )}
                {activePlayer.isCupid && (
                  <span className="rounded bg-pink-100 px-2 py-1 text-xs font-medium text-pink-800">
                    💘 Cupid
                  </span>
                )}
                {activePlayer.player &&
                  isGamePlayer(activePlayer.player) &&
                  !activePlayer.player.isAlive && (
                    <span className="rounded bg-gray-100 px-2 py-1 text-xs font-medium text-gray-800">
                      💀 Dead
                    </span>
                  )}
              </div>
            </div>
            <div className="flex gap-2">
              {activePlayer.isConnected ? (
                <Button
                  onClick={() => disconnectPlayer(activePlayer.id)}
                  variant="outline"
                >
                  Disconnect
                </Button>
              ) : (
                <Button onClick={() => connectPlayer(activePlayer.id)}>
                  Connect
                </Button>
              )}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Player Data */}
          <div className="rounded-lg border border-gray-200 bg-white p-5 shadow-sm">
            <h2 className="mb-3 text-base font-semibold text-gray-800">
              Player Data
            </h2>
            <div className="space-y-2.5">
              <div>
                <div className="text-xs font-medium text-gray-500">Name</div>
                <div className="text-sm text-gray-800">{activePlayer.name}</div>
              </div>
              <div>
                <div className="text-xs font-medium text-gray-500">
                  Socket ID
                </div>
                <div className="font-mono text-xs text-gray-700 break-all">
                  {activePlayer.player?.socketId ||
                    (activePlayer.isConnected ? 'Not joined' : 'Not connected')}
                </div>
              </div>
              {activePlayer.player && (
                <>
                  <details className="mt-2">
                    <summary className="cursor-pointer text-xs font-medium text-gray-500 hover:text-gray-700">
                      Player Object (JSON)
                    </summary>
                    <pre className="mt-2 rounded bg-gray-50 p-2 text-xs overflow-x-auto max-h-40 overflow-y-auto">
                      {JSON.stringify(activePlayer.player, null, 2)}
                    </pre>
                  </details>
                  {activePlayer.player && isGamePlayer(activePlayer.player) && (
                    <div>
                      <div className="text-xs font-medium text-gray-500">
                        Role
                      </div>
                      <div className="text-base font-bold text-blue-600">
                        {activePlayer.player.role}
                      </div>

                      {/* Death status indicator */}
                      <div className="mt-2">
                        <div className="text-xs font-medium text-gray-500">
                          Status
                        </div>
                        <div
                          className={`text-sm font-bold ${
                            activePlayer.player.isAlive
                              ? 'text-green-600'
                              : 'text-red-600'
                          }`}
                        >
                          {activePlayer.player.isAlive ? (
                            <>
                              <span className="mr-2">💚</span>
                              Alive
                            </>
                          ) : (
                            <>
                              <span className="mr-2">💀</span>
                              Dead
                            </>
                          )}
                        </div>
                      </div>
                      {/* Test button for werewolf role */}
                      <div className="mt-3 flex gap-2">
                        {activePlayer.player.role !== 'WEREWOLF' && (
                          <Button
                            className="bg-red-600 text-xs hover:bg-red-700"
                            onClick={() => assignWerewolfRole(activePlayer.id)}
                            size="sm"
                          >
                            🧪 Werewolf Role
                          </Button>
                        )}
                        {/* Test button for witch role */}
                        {activePlayer.player.role !== 'WITCH' && (
                          <Button
                            className="bg-purple-600 text-xs hover:bg-purple-700"
                            onClick={() => assignWitchRole(activePlayer.id)}
                            size="sm"
                          >
                            🧪 Witch Role
                          </Button>
                        )}
                      </div>
                    </div>
                  )}
                </>
              )}
              {activePlayer.isLover && (
                <div>
                  <div className="text-xs font-medium text-gray-500">
                    Lover Status
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-lg">💕</span>
                    <span className="font-medium text-red-600">
                      In love with {activePlayer.loverName}
                    </span>
                  </div>
                  {activePlayer.canCloseLoverAlert && (
                    <Button
                      className="mt-2"
                      onClick={() => sendLoverClosedAlert(activePlayer.id)}
                      size="sm"
                    >
                      Close Lover Alert
                    </Button>
                  )}
                </div>
              )}
              {activePlayer.isCupid && activePlayer.canSelectLovers && (
                <div>
                  <div className="text-xs font-medium text-gray-500 mb-2">
                    Cupid - Select Two Lovers
                  </div>
                  <div className="mt-2 space-y-1.5 max-h-48 overflow-y-auto">
                    {activePlayer.playersList
                      .filter((player) => player.name !== activePlayer.name)
                      .map((player) => (
                        <button
                          className={`flex w-full items-center gap-2 rounded p-2 text-left transition-colors text-sm ${
                            activePlayer.selectedLovers.includes(player.name)
                              ? 'bg-pink-100 border-2 border-pink-300'
                              : 'bg-gray-50 hover:bg-gray-100 border-2 border-transparent'
                          }`}
                          key={player.socketId}
                          onClick={() =>
                            toggleLoverSelection(activePlayer.id, player.name)
                          }
                          type="button"
                        >
                          <span className="text-gray-600">
                            {activePlayer.selectedLovers.includes(player.name)
                              ? '💘'
                              : '👤'}
                          </span>
                          <span className="text-gray-800">{player.name}</span>
                          {activePlayer.selectedLovers.includes(
                            player.name
                          ) && (
                            <span className="text-xs font-medium text-pink-600">
                              Selected
                            </span>
                          )}
                        </button>
                      ))}
                  </div>
                  <div className="mt-3 space-y-2">
                    <Button
                      className="w-full bg-pink-600 hover:bg-pink-700"
                      disabled={activePlayer.selectedLovers.length !== 2}
                      onClick={() => sendLoverSelection(activePlayer.id)}
                      size="sm"
                    >
                      Confirm Lover Selection (
                      {activePlayer.selectedLovers.length}/2)
                    </Button>
                    {activePlayer.selectedLovers.length > 0 && (
                      <div className="text-xs text-gray-600 text-center">
                        Selected: {activePlayer.selectedLovers.join(', ')}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {activePlayer.canPickSeerTarget && (
                <div>
                  <div className="mb-2 text-xs font-medium text-gray-500">
                    Seer - Look at one player's role
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {activePlayer.playersList
                      .filter((player) => player.name !== activePlayer.name)
                      .map((player) => (
                        <Button
                          key={player.socketId}
                          onClick={() =>
                            pickSeerTarget(activePlayer.id, player.socketId)
                          }
                          size="sm"
                          variant="outline"
                        >
                          🔮 {player.name}
                        </Button>
                      ))}
                  </div>
                </div>
              )}
              {activePlayer.guardTargets.length > 0 && (
                <div>
                  <div className="mb-2 text-xs font-medium text-gray-500">
                    Guard - Protect one player tonight
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {activePlayer.guardTargets.map((target) => (
                      <Button
                        key={target.socketId}
                        onClick={() =>
                          protectAsGuard(activePlayer.id, target.socketId)
                        }
                        size="sm"
                        variant="outline"
                      >
                        🛡️ {target.name}
                      </Button>
                    ))}
                  </div>
                </div>
              )}
              {activePlayer.captainTargets.length > 0 && (
                <div>
                  <div className="mb-2 text-xs font-medium text-gray-500">
                    Captain - Settle the tie
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {activePlayer.captainTargets.map((target) => (
                      <Button
                        key={target.socketId}
                        onClick={() =>
                          settleTieAsCaptain(activePlayer.id, target.socketId)
                        }
                        size="sm"
                        variant="outline"
                      >
                        ⭐ {target.name}
                      </Button>
                    ))}
                  </div>
                </div>
              )}
              {activePlayer.scapegoatTargets.length > 0 && (
                <ScapegoatChoice
                  key={activePlayer.id}
                  onChoose={(voterIds) =>
                    chooseTomorrowsVoters(activePlayer.id, voterIds)
                  }
                  targets={activePlayer.scapegoatTargets}
                />
              )}
              {activePlayer.isNightWaiting && (
                <Button
                  onClick={() => getReadyForNight(activePlayer.id)}
                  size="sm"
                  variant="outline"
                >
                  🌙 Ready for the night
                </Button>
              )}
              {activePlayer.seerVision && (
                <div className="text-sm text-gray-800">
                  🔮 {activePlayer.seerVision.playerName} is{' '}
                  {activePlayer.seerVision.role}
                </div>
              )}

              {/* Werewolf Voting Section */}
              {activePlayer.status === 'in-game' &&
                activePlayer.player &&
                isGamePlayer(activePlayer.player) &&
                activePlayer.player.role === 'WEREWOLF' && (
                  <div className="border-t pt-3">
                    <h3 className="mb-2 text-sm font-semibold text-red-800">
                      🐺 Werewolf Actions
                    </h3>
                    <p className="mb-2 text-xs text-gray-600">
                      Vote to eliminate a villager during the night phase.
                    </p>
                    {activePlayer.player.isAlive ? (
                      <Button
                        className="w-full bg-red-600 hover:bg-red-700"
                        onClick={() => setIsWerewolfVotingOpen(true)}
                        size="sm"
                      >
                        Open Werewolf Voting
                      </Button>
                    ) : (
                      <div className="rounded bg-gray-100 p-2">
                        <p className="text-xs text-gray-600">
                          💀 Dead players cannot participate in werewolf voting
                        </p>
                      </div>
                    )}
                  </div>
                )}

              {/* Witch Actions Section */}
              {activePlayer.status === 'in-game' &&
                activePlayer.player &&
                isGamePlayer(activePlayer.player) &&
                activePlayer.player.role === 'WITCH' && (
                  <div className="border-t pt-3">
                    <h3 className="mb-2 text-sm font-semibold text-purple-800">
                      🧙 Witch Actions
                    </h3>
                    <p className="mb-2 text-xs text-gray-600">
                      Use your potions to heal or poison players during the
                      night phase.
                    </p>
                    {activePlayer.player.isAlive ? (
                      <div className="rounded bg-purple-50 p-2">
                        <p className="text-xs text-purple-800">
                          Witch modals will appear automatically when the server
                          prompts you.
                        </p>
                        <p className="mt-1 text-xs text-purple-600">
                          Heal: Save werewolf victim • Poison: Eliminate any
                          player
                        </p>
                      </div>
                    ) : (
                      <div className="rounded bg-gray-100 p-2">
                        <p className="text-xs text-gray-600">
                          💀 Dead players cannot use witch potions
                        </p>
                      </div>
                    )}
                  </div>
                )}

              {/* Hunter Actions Section */}
              {activePlayer.status === 'in-game' &&
                activePlayer.player &&
                isGamePlayer(activePlayer.player) &&
                activePlayer.player.role === 'HUNTER' && (
                  <div className="border-t pt-3">
                    <h3 className="mb-2 text-sm font-semibold text-orange-800">
                      🎯 Hunter Actions
                    </h3>
                    <p className="mb-2 text-xs text-gray-600">
                      When you die, you may take one player with you to the
                      grave.
                    </p>
                    {activePlayer.player.isAlive ? (
                      <div className="rounded bg-orange-50 p-2">
                        <p className="text-xs text-orange-800">
                          The hunter modal will appear automatically when you
                          die.
                        </p>
                        <p className="mt-1 text-xs text-orange-600">
                          You'll have 18 seconds to choose your revenge target.
                        </p>
                      </div>
                    ) : (
                      <div className="rounded bg-gray-100 p-2">
                        <p className="text-xs text-gray-600">
                          💀 Hunter's revenge has been used
                        </p>
                      </div>
                    )}
                  </div>
                )}
            </div>
          </div>

          {/* Players List */}
          <div className="rounded-lg border border-gray-200 bg-white p-5 shadow-sm">
            <h2 className="mb-3 text-base font-semibold text-gray-800">
              {activePlayer.status === 'in-game'
                ? `Players in Game (${activePlayer.playersList.length})`
                : `Players in Waiting Room (${activePlayer.playersList.length})`}
            </h2>
            {activePlayer.playersList.length === 0 ? (
              <div className="py-4 text-center text-sm text-gray-500">
                No players in room
              </div>
            ) : (
              <div className="space-y-1.5 max-h-96 overflow-y-auto">
                {activePlayer.playersList.map((player) => {
                  // Find the mock player to get role information
                  const mockPlayerWithRole = Array.from(players.values()).find(
                    (mockPlayer) => mockPlayer.name === player.name
                  );

                  const playerRole =
                    mockPlayerWithRole?.player &&
                    isGamePlayer(mockPlayerWithRole.player)
                      ? mockPlayerWithRole.player.role
                      : null;

                  const isPlayerAlive =
                    mockPlayerWithRole?.player &&
                    isGamePlayer(mockPlayerWithRole.player)
                      ? mockPlayerWithRole.player.isAlive
                      : true;

                  return (
                    <div
                      className={`flex items-center gap-2 rounded p-2 text-sm ${
                        isPlayerAlive ? 'bg-gray-50' : 'bg-red-50 opacity-75'
                      }`}
                      key={player.socketId}
                    >
                      <span className="text-base">
                        {isPlayerAlive ? '👤' : '💀'}
                      </span>
                      <span
                        className={`flex-1 ${isPlayerAlive ? 'text-gray-800' : 'text-gray-500 line-through'}`}
                      >
                        {player.name}
                      </span>

                      <div className="flex items-center gap-1 flex-wrap">
                        {/* Role badge */}
                        {activePlayer.status === 'in-game' && playerRole && (
                          <span
                            className={`rounded px-1.5 py-0.5 text-xs font-medium ${ROLE_BADGE_CLASSES[playerRole]}`}
                          >
                            {playerRole}
                          </span>
                        )}

                        {/* You badge */}
                        {player.name === activePlayer.name && (
                          <span className="rounded bg-blue-100 px-1.5 py-0.5 text-xs text-blue-800">
                            You
                          </span>
                        )}

                        {/* Death status */}
                        {!isPlayerAlive && (
                          <span className="rounded bg-gray-100 px-1.5 py-0.5 text-xs text-gray-600">
                            Dead
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Werewolf Simulation Section */}
        <div className="mt-4 rounded-lg border border-gray-200 bg-white p-5 shadow-sm">
          <h2 className="mb-3 text-base font-semibold text-gray-800">
            🧪 Test Simulation
          </h2>
          <div className="space-y-3">
            <div>
              <h3 className="mb-1.5 text-sm font-medium text-gray-700">
                Werewolf Voting Simulation
              </h3>
              <p className="mb-2 text-xs text-gray-600">
                Simulate all werewolves in the game voting for a single target
                player. This will send votes from every player with the WEREWOLF
                role.
              </p>
              <Button
                className="bg-purple-600 hover:bg-purple-700"
                onClick={() => setIsWerewolfSimulationOpen(true)}
                size="sm"
              >
                🐺 Simulate All Werewolf Votes
              </Button>
            </div>

            <div>
              <h3 className="mb-1.5 text-sm font-medium text-gray-700">
                Day Vote Simulation
              </h3>
              <p className="mb-2 text-xs text-gray-600">
                Simulate all alive players voting for a single target player
                during the day phase.
              </p>
              {activePlayer.playersList.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {activePlayer.playersList.map((player) => (
                    <Button
                      className="bg-orange-600 hover:bg-orange-700 text-xs"
                      key={player.socketId}
                      onClick={() => simulateAllDayVotes(player.name)}
                      size="sm"
                    >
                      ☀️ {player.name}
                    </Button>
                  ))}
                </div>
              )}
              {activePlayer.player &&
                isGamePlayer(activePlayer.player) &&
                !activePlayer.player.isAlive && (
                  <div className="rounded bg-gray-100 p-2">
                    <p className="text-xs text-gray-600">
                      💀 Dead players cannot participate in day voting
                      simulation
                    </p>
                  </div>
                )}
            </div>
          </div>
        </div>

        {/* Socket Events Log */}
        <div className="mt-4 rounded-lg border border-gray-200 bg-white p-5 shadow-sm">
          <h2 className="mb-3 text-base font-semibold text-gray-800">
            Socket Events
          </h2>
          <div className="py-6 text-center text-sm text-gray-500">
            Socket events will be logged here in future iterations
          </div>
        </div>
      </div>

      {/* Werewolf Voting Modal */}
      <WerewolfVotingModal
        currentPlayerName={activePlayer.name}
        isOpen={isWerewolfVotingOpen}
        onClose={() => setIsWerewolfVotingOpen(false)}
        playersList={activePlayer.playersList}
      />

      {/* Werewolf Simulation Modal */}
      <WerewolfSimulationModal
        currentPlayerName={activePlayer.name}
        isOpen={isWerewolfSimulationOpen}
        onClose={() => setIsWerewolfSimulationOpen(false)}
        onSimulateVotes={simulateAllWerewolfVotes}
        playersList={activePlayer.playersList}
      />

      {/* Witch Heal Modal */}
      <WitchHealModal
        isOpen={Boolean(
          activePlayer.showHealModal &&
          activePlayer.player &&
          isGamePlayer(activePlayer.player) &&
          activePlayer.player.isAlive
        )}
        onClose={() => closeHealModal(activePlayer.id)}
        onHeal={() => healPlayer(activePlayer.id)}
        onSkip={() => skipHeal(activePlayer.id)}
        playersList={activePlayer.playersList}
        werewolfVictimId={activePlayer.werewolfVictimId}
      />

      {/* Witch Poison Modal */}
      <WitchPoisonModal
        currentPlayerName={activePlayer.name}
        isOpen={Boolean(
          activePlayer.showPoisonModal &&
          activePlayer.player &&
          isGamePlayer(activePlayer.player) &&
          activePlayer.player.isAlive
        )}
        onClose={() => closePoisonModal(activePlayer.id)}
        onPoison={(targetPlayerId: string) =>
          poisonPlayer(activePlayer.id, targetPlayerId)
        }
        onSkip={() => skipPoison(activePlayer.id)}
        playersList={activePlayer.playersList}
      />

      {/* Hunter Modal - Show when hunter needs to pick revenge target */}
      <HunterVoteModal playerId={activePlayer.id} />

      {/* Day Vote Modal - Only show if player is alive */}
      {activePlayer.player &&
        isGamePlayer(activePlayer.player) &&
        activePlayer.player.isAlive && (
          <DayVoteModal playerId={activePlayer.id} />
        )}
    </div>
  );
}
