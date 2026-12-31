import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { CARD_COLORS } from '@/components/role-card-art';

/**
 * The top of the death and end screens: art telling what happened (your
 * fallen role, the winning side's animation), a big title, one line.
 */

export const BLOOD = '#ed4841';

export function FateHeading({
  art,
  title,
  titleColor,
  line,
}: {
  art: ReactNode;
  title: string;
  titleColor: string;
  line: string | null;
}) {
  return (
    <View style={styles.heading}>
      {art}
      <Text style={[styles.title, { color: titleColor }]}>{title}</Text>
      {line && <Text style={styles.line}>{line}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  heading: { alignItems: 'center', gap: 6, paddingHorizontal: 20 },
  title: {
    fontFamily: 'BebasNeue_400Regular',
    fontSize: 56,
    lineHeight: 58,
    letterSpacing: 2,
    textAlign: 'center',
  },
  line: {
    fontSize: 16,
    lineHeight: 22,
    color: CARD_COLORS.lilac,
    textAlign: 'center',
  },
});
