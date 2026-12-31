import { type LobbySettings, OPTIONAL_ROLES, type Role } from '@repo/types';
import { Redirect, useRouter } from 'expo-router';
import { type ReactNode, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  CREAM,
  EntryButton,
  EntryChoice,
  EntryField,
  EntryHeading,
  EntrySwitch,
  GROUND,
  VillageSky,
} from '@/components/entry-screen';
import { Banner } from '@/components/ui';
import { useConnectionStore } from '@/hooks/use-connection-store';
import { parseLobbySettings } from '@/hooks/use-join-game';
import { useOptionsStore } from '@/hooks/use-options-store';
import { formatTimeLimit, ROLES } from '@/lib/game-labels';

const limits = (...seconds: (number | null)[]) =>
  seconds.map((value) => ({ value, label: formatTimeLimit(value) }));

const DEBATE_LIMITS = [
  { value: null, label: 'Aucune' },
  ...limits(120, 300, 600),
];

const WEREWOLF_LIMITS = limits(null, 60, 120, 300);

const asText = (count: number | null) => count?.toString() ?? '';

/**
 * One option: its name, its control on the same line or, with `below`, under
 * them, and what it does.
 */
function Option({
  label,
  hint,
  control,
  below,
}: {
  label: string;
  hint: string;
  control?: ReactNode;
  below?: ReactNode;
}) {
  return (
    <View style={styles.option}>
      <View style={styles.row}>
        <View style={styles.text}>
          <Text style={styles.label}>{label}</Text>
          <Text style={styles.hint}>{hint}</Text>
        </View>
        {control && <View style={styles.control}>{control}</View>}
      </View>
      {below}
    </View>
  );
}

/**
 * The options of a new game, for its creator only, from the name form: every
 * one has a default, so this screen can be skipped. Nothing is kept until it
 * is saved.
 */
export default function Options() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const roomCode = useConnectionStore((state) => state.roomCode);
  const { settings: saved, save } = useOptionsStore();
  const [players, setPlayers] = useState(asText(saved.expectedPlayers));
  const [werewolves, setWerewolves] = useState(asText(saved.werewolfCount));
  const [draft, setDraft] = useState(saved);
  const [error, setError] = useState<string | null>(null);

  const change = (changes: Partial<LobbySettings>) =>
    setDraft((current) => ({ ...current, ...changes }));

  const setRole = (role: Role, isOn: boolean) =>
    setDraft((current) => {
      const others = current.optionalRoles.filter((other) => other !== role);

      return { ...current, optionalRoles: isOn ? [...others, role] : others };
    });

  /** The refusal is about these numbers: it goes once one changes. */
  const edit = (setInput: (input: string) => void) => (input: string) => {
    setError(null);
    setInput(input);
  };

  const handleSave = () => {
    const parsed = parseLobbySettings(players, werewolves, draft);

    if (parsed.ok) {
      save(parsed.settings);
      router.back();
    } else {
      setError(parsed.error);
    }
  };

  if (!roomCode) {
    return <Redirect href="/" />;
  }

  return (
    <View style={styles.screen}>
      <ScrollView
        automaticallyAdjustKeyboardInsets
        bounces={false}
        keyboardShouldPersistTaps="handled"
        style={styles.fill}
      >
        <VillageSky style={styles.sky}>{null}</VillageSky>
        <View style={styles.options}>
          <EntryHeading>Options de la partie</EntryHeading>
          <Option
            control={
              <EntryField
                accessibilityLabel="Nombre de joueurs (facultatif)"
                keyboardType="number-pad"
                maxLength={2}
                onChangeText={edit(setPlayers)}
                placeholder="Libre"
                value={players}
              />
            }
            hint="Avec un nombre, la partie démarre toute seule dès que tout le monde est là."
            label="Joueurs"
          />
          <Option
            control={
              <EntryField
                accessibilityLabel="Nombre de loups-garous (facultatif)"
                keyboardType="number-pad"
                maxLength={2}
                onChangeText={edit(setWerewolves)}
                placeholder="Auto"
                value={werewolves}
              />
            }
            hint="Auto : un loup-garou pour trois joueurs."
            label="Loups-garous"
          />
          <Option
            control={
              <EntrySwitch
                accessibilityLabel="Jouer avec un capitaine"
                onChange={(hasCaptain) => change({ hasCaptain })}
                value={draft.hasCaptain}
              />
            }
            hint="Tiré au sort, il tranche les égalités."
            label="Capitaine"
          />
          <Option
            below={
              <EntryChoice
                accessibilityLabel="Durée du débat"
                choices={DEBATE_LIMITS}
                onChange={(debateSeconds) => change({ debateSeconds })}
                value={draft.debateSeconds}
              />
            }
            hint="Le temps de discuter avant que le vote s’ouvre tout seul. Sans durée, il s’ouvre dès le lever du jour."
            label="Durée du débat"
          />
          <Option
            below={
              <EntryChoice
                accessibilityLabel="Temps des loups-garous"
                choices={WEREWOLF_LIMITS}
                onChange={(werewolfSeconds) => change({ werewolfSeconds })}
                value={draft.werewolfSeconds}
              />
            }
            hint="Ensuite, la victime la plus votée est dévorée ; personne si les voix sont partagées."
            label="Temps des loups-garous"
          />
          <Option
            control={
              <EntrySwitch
                accessibilityLabel="Vibrer au début de chaque tour"
                onChange={(buzzOnTurn) => change({ buzzOnTurn })}
                value={draft.buzzOnTurn}
              />
            }
            hint="Le téléphone vibre dès que c’est à vous, et pas seulement si vous tardez."
            label="Vibrer à chaque tour"
          />
          <Option
            control={
              <EntrySwitch
                accessibilityLabel="Attendre tout le monde avant la nuit"
                onChange={(waitBeforeNight) => change({ waitBeforeNight })}
                value={draft.waitBeforeNight}
              />
            }
            hint="Après le vote, la nuit ne tombe que lorsque chaque joueur en vie se dit prêt. Sinon, elle tombe tout de suite."
            label="Attendre avant la nuit"
          />
          {OPTIONAL_ROLES.length > 0 && (
            <>
              <View>
                <EntryHeading>Rôles</EntryHeading>
                <Text style={[styles.hint, styles.centered]}>
                  Chacun prend la place d’un villageois.
                </Text>
              </View>
              {OPTIONAL_ROLES.map(({ role, rule }) => (
                <Option
                  control={
                    <EntrySwitch
                      accessibilityLabel={`Jouer avec : ${ROLES[role].label}`}
                      onChange={(isOn) => setRole(role, isOn)}
                      value={draft.optionalRoles.includes(role)}
                    />
                  }
                  hint={rule}
                  key={role}
                  label={ROLES[role].label}
                />
              ))}
            </>
          )}
        </View>
      </ScrollView>

      {/* Outside the scrolled options, so saving them is always in reach */}
      <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
        {error && <Banner tone="error">{error}</Banner>}
        <EntryButton label="Enregistrer" onPress={handleSave} />
        <EntryButton
          label="Annuler"
          onPress={() => router.back()}
          variant="text"
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: GROUND },
  fill: { flex: 1 },
  sky: { paddingTop: 0 },
  options: { paddingHorizontal: 28, paddingTop: 4, paddingBottom: 24, gap: 22 },
  option: { gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  text: { flex: 1, gap: 2 },
  control: { width: 96 },
  label: {
    fontFamily: 'BebasNeue_400Regular',
    fontSize: 22,
    letterSpacing: 1,
    color: CREAM,
  },
  hint: { fontSize: 13, lineHeight: 18, color: '#a59fbe' },
  centered: { textAlign: 'center' },
  footer: { paddingHorizontal: 28, paddingTop: 12, gap: 4 },
});
