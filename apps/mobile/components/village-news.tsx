import type { DeathInfo, VillageNews } from '@repo/types';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { CARD_COLORS } from '@/components/role-card-art';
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
  const { nightDeaths, dayDeaths, dayVotes, fallenElderName } = news;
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
        <Deaths deaths={nightDeaths} when="night" />
      )}
      {tie && <Text style={styles.tie}>{tie}</Text>}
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
