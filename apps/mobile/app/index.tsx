import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Keyboard, StyleSheet, Text, View } from 'react-native';
import {
  EntryButton,
  EntryField,
  EntryScreen,
} from '@/components/entry-screen';
import { RolesGuide } from '@/components/roles-guide';
import { Banner } from '@/components/ui';
import type { RoomEntry } from '@/hooks/room';
import { useConnectionStore } from '@/hooks/use-connection-store';
import { rooms } from '@/utils/rooms';

/**
 * The first screen: create a private room, or join one with the code its
 * creator shared. Either way the app connects to that room and moves on
 * to its name form (join.tsx).
 */
export default function RoomScreen() {
  const router = useRouter();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'create' | 'join' | null>(null);
  const [isGuideOpen, setIsGuideOpen] = useState(false);
  const { recoveryFailed, setRecoveryFailed } = useConnectionStore();

  const enter = async (
    kind: 'create' | 'join',
    attempt: () => Promise<RoomEntry>
  ) => {
    if (busy) {
      return;
    }

    Keyboard.dismiss();
    setRecoveryFailed(false);
    setError(null);
    setBusy(kind);
    const entry = await attempt();
    setBusy(null);

    if (entry.ok) {
      // Only the creator is asked how many players to expect
      router.push(kind === 'create' ? '/join?creator=1' : '/join');
    } else {
      setError(entry.error);
    }
  };

  const joinByCode = () => enter('join', () => rooms.joinByCode(code));

  if (isGuideOpen) {
    return <RolesGuide onClose={() => setIsGuideOpen(false)} />;
  }

  return (
    <EntryScreen>
      {recoveryFailed && (
        <Banner tone="warning">
          Cette partie n'existe plus — créez-en une autre.
        </Banner>
      )}
      {error && <Banner tone="error">{error}</Banner>}

      <EntryButton
        disabled={busy !== null}
        label={busy === 'create' ? 'Création…' : 'Créer une partie'}
        onPress={() => enter('create', () => rooms.createAndEnter())}
      />

      <View style={styles.divider}>
        <View style={styles.rule} />
        <Text style={styles.dividerLabel}>ou rejoindre avec un code</Text>
        <View style={styles.rule} />
      </View>

      <EntryField
        accessibilityLabel="Code de la partie"
        autoCapitalize="characters"
        autoCorrect={false}
        onChangeText={setCode}
        onSubmitEditing={joinByCode}
        placeholder="ABCD-2345"
        returnKeyType="go"
        style={styles.code}
        value={code}
      />
      <EntryButton
        disabled={busy !== null || code.trim() === ''}
        label={busy === 'join' ? 'Connexion…' : 'Rejoindre'}
        onPress={joinByCode}
        variant="outline"
      />
      <EntryButton
        disabled={busy !== null}
        label="Voir les rôles"
        onPress={() => {
          Keyboard.dismiss();
          setIsGuideOpen(true);
        }}
        variant="text"
      />
    </EntryScreen>
  );
}

const styles = StyleSheet.create({
  divider: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginVertical: 10,
  },
  rule: { flex: 1, height: 1, backgroundColor: '#3c3855' },
  dividerLabel: { fontSize: 14, color: '#c7c0da' },
  // A code reads as letters to copy, not a name
  code: {
    fontFamily: 'BebasNeue_400Regular',
    fontSize: 28,
    fontWeight: 'normal',
    letterSpacing: 5,
  },
});
