import type {
  PlayerListItem,
  WerewolvesVoters,
  WerewolvesVoteState,
} from '@repo/types';
import { useCallback, useEffect, useState } from 'react';
import { useMockPlayerStore } from '@/store/mock-players';

type WerewolfVotingModalProps = {
  isOpen: boolean;
  onClose: () => void;
  playersList: PlayerListItem[];
  currentPlayerName: string;
};

export function WerewolfVotingModal({
  isOpen,
  onClose,
  playersList,
  currentPlayerName,
}: WerewolfVotingModalProps) {
  const { players, activePlayerId } = useMockPlayerStore();
  const [votes, setVotes] = useState<WerewolvesVoteState>({});
  const [voters, setVoters] = useState<WerewolvesVoters>({});
  const [playerVote, setPlayerVote] = useState('');
  const [isVotingComplete, setIsVotingComplete] = useState(false);

  // Get the current active player's socket
  const activePlayer = activePlayerId ? players.get(activePlayerId) : null;
  const socket = activePlayer?.socket;

  useEffect(() => {
    if (!(socket && isOpen)) {
      return;
    }

    const handleVotesUpdate = (
      currentVotes: WerewolvesVoteState,
      currentVoters: WerewolvesVoters = {}
    ) => {
      setVotes(currentVotes);
      setVoters(currentVoters);
    };

    const handleVotingComplete = () => {
      setIsVotingComplete(true);
    };

    socket.on('werewolf:current-votes', handleVotesUpdate);
    socket.on('werewolf:voting-complete', handleVotingComplete);

    return () => {
      socket.off('werewolf:current-votes', handleVotesUpdate);
      socket.off('werewolf:voting-complete', handleVotingComplete);
    };
  }, [socket, isOpen]);

  // A new vote replaces the previous one
  const sendVote = (targetPlayerSocketId: string) => {
    setPlayerVote(targetPlayerSocketId);
    socket?.emit('werewolf:player-voted', targetPlayerSocketId);
  };

  const resetVoting = useCallback(() => {
    setIsVotingComplete(false);
    setPlayerVote('');
    setVotes({});
    setVoters({});
  }, []);

  if (!isOpen) {
    return null;
  }

  if (!(activePlayer && socket)) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50">
        <div className="mx-4 w-full max-w-md rounded-lg bg-white p-6">
          <div className="text-center">
            <p className="text-red-600">
              No active player selected or player not connected
            </p>
            <button
              className="mt-4 rounded bg-gray-500 px-4 py-2 text-white hover:bg-gray-600"
              onClick={onClose}
              type="button"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Filter out werewolves (for now, we'll assume current player is werewolf and others can be targets)
  const availableTargets = playersList.filter(
    (player) => player.name !== currentPlayerName
  );

  const handleVote = (playerName: string) => {
    // Find the target player's socket ID
    const targetPlayer = playersList.find((p) => p.name === playerName);

    if (!targetPlayer) {
      console.error(`Player ${playerName} not found in players list`);

      return;
    }

    sendVote(targetPlayer.socketId);
  };

  const handleClose = () => {
    resetVoting();
    onClose();
  };

  const totalVotes = Object.values(votes).reduce(
    (sum, count) => sum + count,
    0
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50">
      <div className="mx-4 w-full max-w-md rounded-lg bg-white p-6">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-xl font-bold text-red-800">🐺 Werewolf Voting</h2>
          <button
            className="text-xl font-bold text-gray-500 hover:text-gray-700"
            onClick={handleClose}
            type="button"
          >
            ×
          </button>
        </div>

        {isVotingComplete ? (
          <div className="py-4 text-center">
            <h3 className="mb-2 text-lg font-semibold text-green-600">
              ✅ Voting Complete!
            </h3>
            <p className="text-gray-700">
              The voting has concluded. Check the server logs for results.
            </p>
            <button
              className="mt-4 rounded bg-blue-500 px-4 py-2 text-white hover:bg-blue-600"
              onClick={handleClose}
              type="button"
            >
              Close
            </button>
          </div>
        ) : (
          <>
            <p className="mb-4 text-gray-600">
              Choose a player to eliminate. Current votes: {totalVotes}
            </p>

            {playerVote && (
              <div className="mb-4 rounded border border-yellow-300 bg-yellow-100 p-2">
                <p className="text-sm text-yellow-800">
                  Your current vote:{' '}
                  <span className="font-bold">
                    {playersList.find((p) => p.socketId === playerVote)?.name ||
                      'Unknown'}
                  </span>
                </p>
                <p className="text-xs text-yellow-600">
                  Click another player to change your vote
                </p>
              </div>
            )}

            <div className="mb-4 space-y-2">
              {availableTargets.map((player) => {
                const voteCount = votes[player.socketId] || 0;
                const isSelected = playerVote === player.socketId;

                return (
                  <button
                    className={`flex w-full items-center justify-between rounded border p-3 text-left transition-colors${
                      isSelected
                        ? 'bg-red-100 border-red-300 border-2'
                        : 'bg-gray-50 border-gray-200 hover:bg-gray-100'
                    }`}
                    key={player.socketId}
                    onClick={() => handleVote(player.name)}
                    type="button"
                  >
                    <span className="min-w-0">
                      <span className="font-medium">{player.name}</span>
                      <span className="block text-xs text-gray-600">
                        {voters[player.socketId]?.join(', ')}
                      </span>
                    </span>
                    <div className="flex items-center gap-2">
                      {voteCount > 0 && (
                        <span className="rounded-full bg-red-500 px-2 py-1 text-xs text-white">
                          {voteCount} vote{voteCount !== 1 ? 's' : ''}
                        </span>
                      )}
                      {isSelected && (
                        <span className="font-bold text-red-600">✓</span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>

            {Object.keys(votes).length > 0 && (
              <div className="border-t pt-4">
                <h4 className="mb-2 font-semibold text-gray-700">
                  Current Vote Tally:
                </h4>
                <div className="space-y-1 text-sm">
                  {Object.entries(votes)
                    // oxlint-disable-next-line unicorn/no-array-sort -- sorts the fresh array Object.entries() just built; toSorted() is missing from Safari 15, which the dashboard still targets
                    .sort(([, a], [, b]) => b - a)
                    .map(([socketId, count]) => (
                      <div className="flex justify-between" key={socketId}>
                        <span>
                          {playersList.find((p) => p.socketId === socketId)
                            ?.name ?? 'Unknown'}
                        </span>
                        <span className="font-medium">
                          {count} vote{count !== 1 ? 's' : ''}
                        </span>
                      </div>
                    ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
