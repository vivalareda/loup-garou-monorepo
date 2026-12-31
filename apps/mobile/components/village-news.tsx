import type { DeathInfo, VillageNews } from '@repo/types';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { CARD_COLORS } from '@/components/role-card-art';
import { RoleIcon } from '@/components/role-icons';
import { useGameStore } from '@/hooks/use-game-store';
import { usePlayerStore } from '@/hooks/use-player-store';
import { describeTie, listNames } from '@/lib/tie-line';
import { cannotVote, describeVoteLimit } from '@/lib/vote-limit';
import {
  deathsTitle,
  describePowerLoss,
  tallyVotes,
  type VoteTally,
} from '@/lib/village-news';

/**
 * What the village was told today, the same on every phone, living or dead:
 * who died in the night, then, once the vote is closed, who voted for whom
 * and who died of it. It is part of the screen and not a modal, so a prompt
 * always opens above it.
 */

function Deaths({
  deaths,
  when,
}: {
  deaths: readonly DeathInfo[];
  when: 'night' | 'day';
}) {
  return (
    <View>
      <Text style={styles.title}>{deathsTitle(deaths.length, when)}</Text>
      {deaths.length > 0 && (
        <Text style={styles.names}>
          {listNames(deaths.map((death) => death.playerName))}
        </Text>
      )}
    </View>
  );
}

function Tally({ targetName, voterNames }: VoteTally) {
  return (
    <View accessible style={styles.tally}>
      <View style={styles.accused}>
        <Text style={styles.accusedName}>{targetName}</Text>
        <Text style={styles.count}>
          {voterNames.length} {voterNames.length > 1 ? 'votes' : 'vote'}
        </Text>
      </View>
      <Text style={styles.voters}>{voterNames.join(', ')}</Text>
    </View>
  );
}

/** The vote's outcome when it condemned the village idiot, who lives on. */
function IdiotPardoned({ name }: { name: string }) {
  return (
    <View style={styles.pardon}>
      <RoleIcon name="VILLAGE_IDIOT" size={72} />
      <Text style={styles.title}>Gracié par le village</Text>
      <Text style={styles.names}>{name}</Text>
      <Text style={styles.pardonRule}>
        L’Idiot du village reste en jeu, mais ne vote plus.
      </Text>
    </View>
  );
}

/**
 * Why the vote of a later day goes on without them, while they live. One short
 * line, for the card to keep its room on a small phone.
 */
function KnownIdiot() {
  const { pardonedIdiotName, playersList } = useGameStore();
  const { player, isAlive } = usePlayerStore();
  const isSelf = player?.name === pardonedIdiotName;

  const isKnown = isSelf
    ? isAlive
    : playersList.some(({ name }) => name === pardonedIdiotName);

  return (
    isKnown && (
      <View style={styles.knownIdiot}>
        <RoleIcon name="VILLAGE_IDIOT" size={24} />
        <Text style={styles.knownIdiotText}>
          {isSelf ? 'Vous ne votez plus' : `${pardonedIdiotName} ne vote plus`}
        </Text>
      </View>
    )
  );
}

/**
 * As high as its lines. When a big village's votes don't fit in the height
 * left on the screen, they scroll, with their outcome always in view below.
 * `readerName` is the living player reading them, told if they may not vote.
 */
export function VillageNewsPanel({
  news,
  readerName,
}: {
  news: VillageNews;
  readerName?: string;
}) {
  const {
    nightDeaths,
    dayDeaths,
    dayVotes,
    fallenElderName,
    pardonedIdiotName,
  } = news;

  const tie = describeTie(news);
  const voteLimit = describeVoteLimit(news);

  return (
    <View
      accessibilityLiveRegion="polite"
      style={[styles.panel, dayVotes && styles.votePanel]}
    >
      {dayVotes ? (
        <>
          <Text style={styles.title}>
            {dayVotes.length > 0 ? 'Le village a voté' : 'Personne n’a voté'}
          </Text>
          <ScrollView
            contentContainerStyle={styles.tallies}
            style={styles.scroll}
          >
            {tallyVotes(dayVotes).map((tally) => (
              <Tally key={tally.targetName} {...tally} />
            ))}
          </ScrollView>
        </>
      ) : (
        <>
          <Deaths deaths={nightDeaths} when="night" />
          <KnownIdiot />
        </>
      )}
      {tie && <Text style={styles.tie}>{tie}</Text>}
      {pardonedIdiotName && <IdiotPardoned name={pardonedIdiotName} />}
      {dayDeaths.length > 0 && <Deaths deaths={dayDeaths} when="day" />}
      {fallenElderName && (
        <Text style={styles.tie}>{describePowerLoss(fallenElderName)}</Text>
      )}
      {voteLimit && <Text style={styles.tie}>{voteLimit}</Text>}
      {readerName !== undefined && cannotVote(news, readerName) && (
        <Text style={styles.title}>Vous ne votez pas aujourd’hui</Text>
      )}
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
  votePanel: { flexShrink: 1, gap: 12, paddingVertical: 16 },
  scroll: { flexGrow: 0, flexShrink: 1 },
  title: {
    fontFamily: 'BebasNeue_400Regular',
    fontSize: 18,
    letterSpacing: 1.2,
    color: CARD_COLORS.lilac,
    textAlign: 'center',
  },
  names: {
    fontFamily: 'BebasNeue_400Regular',
    fontSize: 26,
    lineHeight: 30,
    letterSpacing: 1.2,
    color: CARD_COLORS.cream,
    textAlign: 'center',
  },
  pardon: { alignItems: 'center' },
  pardonRule: {
    fontSize: 15,
    lineHeight: 21,
    color: CARD_COLORS.lilac,
    textAlign: 'center',
  },
  knownIdiot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  knownIdiotText: {
    flexShrink: 1,
    fontSize: 14,
    lineHeight: 20,
    color: CARD_COLORS.lilac,
  },
  tallies: { gap: 14 },
  tally: { gap: 2 },
  accused: { flexDirection: 'row', alignItems: 'baseline', gap: 12 },
  accusedName: {
    flex: 1,
    // On web, a long name would otherwise not break, and squeeze the count
    minWidth: 0,
    fontFamily: 'BebasNeue_400Regular',
    fontSize: 24,
    letterSpacing: 1.2,
    color: CARD_COLORS.cream,
  },
  count: {
    flexShrink: 0,
    fontFamily: 'BebasNeue_400Regular',
    fontSize: 18,
    letterSpacing: 1,
    color: CARD_COLORS.cream,
  },
  voters: { fontSize: 15, lineHeight: 21, color: CARD_COLORS.lilac },
  tie: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '600',
    color: CARD_COLORS.cream,
    textAlign: 'center',
  },
});
