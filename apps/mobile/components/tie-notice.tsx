import { StyleSheet, Text, View } from 'react-native';
import { CARD_COLORS } from '@/components/role-card-art';

/**
 * How the day's tied vote ends (see `describeTie`). It is part of the screen
 * and not a modal, so a prompt always opens above it.
 */
export function TieNotice({ tie }: { tie: string }) {
  return (
    <View accessibilityLiveRegion="polite" style={styles.panel}>
      <Text style={styles.tie}>{tie}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#4d4966',
    backgroundColor: 'rgba(23, 22, 41, 0.85)',
  },
  tie: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '600',
    color: CARD_COLORS.cream,
    textAlign: 'center',
  },
});
