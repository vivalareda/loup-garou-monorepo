import { StyleSheet, Text, View } from 'react-native';
import { EbonyButton } from '@/components/ebony-button';
import { CARD_COLORS } from '@/components/role-card-art';
import { VillageNotice } from '@/components/village-notice';
import { listNames } from '@/lib/tie-line';

/**
 * The day is over, and the night waits until every living player is ready:
 * the button that says so, then who is still talking. Part of the screen and
 * not a modal: nobody is in a hurry to answer.
 */
export function NightWait({
  waitsFor,
  ownName,
  onReady,
}: {
  waitsFor: readonly string[];
  ownName: string;
  onReady: () => void;
}) {
  if (!waitsFor.includes(ownName)) {
    return waitsFor.length > 0 ? (
      <VillageNotice
        lines={[`La nuit attend encore ${listNames(waitsFor)}.`]}
      />
    ) : null;
  }

  return (
    <View style={styles.ask}>
      <Text style={styles.hint}>
        Prenez le temps d’en parler. La nuit tombera quand tout le monde sera
        prêt.
      </Text>
      <EbonyButton label="Aller dormir" onPress={onReady} />
    </View>
  );
}

const styles = StyleSheet.create({
  ask: { gap: 12 },
  hint: {
    fontSize: 15,
    lineHeight: 21,
    color: CARD_COLORS.lilac,
    textAlign: 'center',
  },
});
