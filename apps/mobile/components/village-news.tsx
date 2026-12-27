import type { DeathInfo, VillageNews as News } from '@repo/types';
import { Text, View } from 'react-native';
import { Eyebrow } from '@/components/ui';
import { DEATH_CAUSES } from '@/lib/game-labels';

function Deaths({ deaths }: { deaths: DeathInfo[] }) {
  return deaths.map((death) => (
    <Text className="text-base text-ink-200" key={death.playerId}>
      <Text className="font-bold text-moon-100">{death.playerName}</Text>{' '}
      {DEATH_CAUSES[death.cause]}
    </Text>
  ));
}

/** What the village was last told: the night's deaths, then the vote's. */
export function VillageNews({ news }: { news: News }) {
  const { nightDeaths, dayDeaths, dayVoteTie } = news;

  return (
    <View className="w-full gap-1 rounded-2xl border border-ink-700 bg-ink-900/80 px-4 py-3">
      <Eyebrow>La nuit</Eyebrow>
      {nightDeaths.length > 0 ? (
        <Deaths deaths={nightDeaths} />
      ) : (
        <Text className="text-base text-ink-200">Personne n'est mort.</Text>
      )}
      {(dayDeaths.length > 0 || dayVoteTie.length > 0) && (
        <Eyebrow className="mt-2">Le jour</Eyebrow>
      )}
      {dayVoteTie.length > 0 && (
        <Text className="text-base text-ink-200">
          Égalité entre {dayVoteTie.join(', ')} : personne n'est éliminé.
        </Text>
      )}
      <Deaths deaths={dayDeaths} />
    </View>
  );
}
