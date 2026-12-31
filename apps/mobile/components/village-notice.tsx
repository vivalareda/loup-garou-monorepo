import { StyleSheet, Text, View } from 'react-native';
import { CARD_COLORS } from '@/components/role-card-art';

/**
 * What the day changes for the village (see `describeNews`). It is part of the
 * screen and not a modal, so a prompt always opens above it.
 */
export function VillageNotice({ lines }: { lines: readonly string[] }) {
  return (
    <View accessibilityLiveRegion="polite" style={styles.panel}>
      {lines.map((line) => (
        <Text key={line} style={styles.line}>
          {line}
        </Text>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#4d4966',
    backgroundColor: 'rgba(23, 22, 41, 0.85)',
  },
  line: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '600',
    color: CARD_COLORS.cream,
    textAlign: 'center',
  },
});
