import { getRoleDescription, type Role } from '@repo/types';
import { useEffect } from 'react';
import {
  BackHandler,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  CREAM,
  EntryButton,
  EntryHeading,
  GROUND,
  VillageSky,
} from '@/components/entry-screen';
import { RoleIcon } from '@/components/role-icons';
import { ELDER_NOTES, GUIDE_ROLES, ROLES } from '@/lib/game-labels';

/** One role: its badge, its name and what its card says. */
function GuideRole({ role }: { role: Role }) {
  return (
    <View accessible style={styles.role}>
      <RoleIcon name={role} size={64} />
      <View style={styles.text}>
        <Text style={styles.name}>{ROLES[role].label}</Text>
        <Text style={styles.description}>{getRoleDescription(role)}</Text>
        {role === 'ELDER' && (
          <Text style={[styles.description, styles.note]}>
            {ELDER_NOTES.spareLife}
          </Text>
        )}
      </View>
    </View>
  );
}

/**
 * Every role of the game, to read out before starting. A screen shows it in
 * its own place rather than as a route: the server may start the game at any
 * moment, and the waiting room must still be the one replaced by it.
 */
export function RolesGuide({ onClose }: { onClose: () => void }) {
  const insets = useSafeAreaInsets();

  // Android's back button closes the guide, not the screen it stands in for
  useEffect(() => {
    if (Platform.OS !== 'android') {
      return;
    }

    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        onClose();

        return true;
      }
    );

    return () => subscription.remove();
  }, [onClose]);

  return (
    <View style={styles.screen}>
      <ScrollView bounces={false} style={styles.fill}>
        <VillageSky style={styles.sky}>{null}</VillageSky>
        <View style={styles.roles}>
          <EntryHeading>Les rôles</EntryHeading>
          {GUIDE_ROLES.usual.map((role) => (
            <GuideRole key={role} role={role} />
          ))}
          <View style={styles.optional}>
            <EntryHeading>Rôles en plus</EntryHeading>
            <Text style={styles.hint}>
              Seulement si le créateur de la partie les a choisis.
            </Text>
          </View>
          {GUIDE_ROLES.optional.map((role) => (
            <GuideRole key={role} role={role} />
          ))}
        </View>
      </ScrollView>

      {/* Outside the scrolled roles, so the way back is always in reach */}
      <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
        <EntryButton label="Retour" onPress={onClose} variant="outline" />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: GROUND },
  fill: { flex: 1 },
  sky: { paddingTop: 0 },
  roles: { paddingHorizontal: 28, paddingTop: 4, paddingBottom: 24, gap: 12 },
  role: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#4d4966',
    backgroundColor: '#23213c',
  },
  text: { flex: 1, gap: 2 },
  name: {
    fontFamily: 'BebasNeue_400Regular',
    fontSize: 24,
    letterSpacing: 1,
    color: CREAM,
  },
  description: { fontSize: 15, lineHeight: 21, color: '#c7c0da' },
  note: { fontStyle: 'italic' },
  optional: { marginTop: 16 },
  hint: { fontSize: 13, lineHeight: 18, color: '#a59fbe', textAlign: 'center' },
  footer: { paddingHorizontal: 28, paddingTop: 12 },
});
