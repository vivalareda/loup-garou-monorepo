import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { useMockPlayerStore } from '@/store/mock-players';

type DayVoteModalProps = {
  playerId: string;
};

export const DayVoteModal = ({ playerId }: DayVoteModalProps) => {
  const { players, voteDayPlayer, closeDayVoteModal } = useMockPlayerStore();
  const player = players.get(playerId);

  if (!player?.showDayVoteModal) {
    return null;
  }

  // The room's living players, real phones included, but the pardoned idiot
  const alivePlayers = player.playersList.filter(
    (p) => p.name !== player.name && p.name !== player.pardonedIdiotName
  );

  return (
    <Modal isOpen onClose={() => closeDayVoteModal(playerId)}>
      <div className="space-y-4">
        <h2 className="text-xl font-bold">Day Vote - {player.name}</h2>
        <p className="text-gray-600">Vote to eliminate a player:</p>

        <div className="space-y-2">
          {alivePlayers.length === 0 ? (
            <p className="text-gray-500">No other players to vote for</p>
          ) : (
            alivePlayers.map((p) => (
              <Button
                className="w-full justify-start"
                key={p.socketId}
                onClick={() => voteDayPlayer(playerId, p.socketId)}
                variant="outline"
              >
                Vote {p.name}
              </Button>
            ))
          )}
        </div>
      </div>
    </Modal>
  );
};
