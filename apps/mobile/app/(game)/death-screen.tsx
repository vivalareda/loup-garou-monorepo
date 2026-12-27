import { ScrollView, Text, View } from 'react-native';
import { Avatar, Backdrop, Banner, Eyebrow } from '@/components/ui';
import { VillageNews } from '@/components/village-news';
import { useGameStore } from '@/hooks/use-game-store';
import { usePlayerStore } from '@/hooks/use-player-store';
import { PHASES } from '@/lib/game-labels';

/** Where the dead watch the rest of the game: its phase, news, survivors. */
export default function DeathScreen() {
  const { player } = usePlayerStore();
  const { currentPhase, news, playersList } = useGameStore();

  return (
    <Backdrop variant="defeat">
      <ScrollView contentContainerClassName="flex-grow items-center justify-center gap-6 px-6 py-8">
        {player && <Avatar dead name={player.name} size={88} />}
        <View className="items-center">
          <Text className="text-center text-3xl font-bold text-blood-300">
            Vous avez été éliminé
          </Text>
          {player && (
            <Text className="mt-2 text-lg text-ink-200">{player.name}</Text>
          )}
        </View>

        <View className="items-center">
          <Eyebrow>En ce moment</Eyebrow>
          <Text className="mt-1 text-center text-base text-moon-100">
            {PHASES[currentPhase]}
          </Text>
        </View>

        {news && <VillageNews news={news} />}

        <View className="w-full gap-3 rounded-2xl border border-ink-700 bg-ink-900/80 px-4 py-3">
          <Eyebrow>Encore en vie ({playersList.length})</Eyebrow>
          <View className="flex-row flex-wrap gap-x-4 gap-y-2">
            {playersList.map((other) => (
              <View
                className="flex-row items-center gap-2"
                key={other.socketId}
              >
                <Avatar name={other.name} size={24} />
                <Text className="text-base text-ink-200">{other.name}</Text>
              </View>
            ))}
          </View>
        </View>

        <Banner tone="info">
          Vous pouvez suivre la fin de la partie — mais les morts ne parlent pas
          🤫
        </Banner>
      </ScrollView>
    </Backdrop>
  );
}
