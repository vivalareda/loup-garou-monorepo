import type { VillageNews } from '@repo/types';
import { describe, expect, it } from 'vitest';
import { describeTie } from '@/lib/tie-line';

const news = (changes: Partial<VillageNews>): VillageNews => ({
  nightDeaths: [],
  dayDeaths: [],
  dayVoteTie: ['Ann', 'Bob'],
  ...changes,
});

const death = (playerName: string, cause: 'LEFT_GAME' | 'DAY_VOTE') => ({
  playerId: playerName,
  playerName,
  cause,
  timestamp: new Date(),
});

describe('describeTie', () => {
  it('says nothing without a tie', () => {
    expect(describeTie(news({ dayVoteTie: [] }))).toBeNull();
  });

  it('says that nobody dies when nobody settles it', () => {
    expect(describeTie(news({}))).toBe(
      'Égalité entre Ann et Bob : personne n’est éliminé.'
    );
  });

  it('names the captain while they decide, and between whom', () => {
    expect(
      describeTie(
        news({ dayVoteTie: ['Ann', 'Bob', 'Dan'], tieCaptainName: 'Carl' })
      )
    ).toBe('Égalité entre Ann, Bob et Dan. Carl, le capitaine, décide.');
  });

  it('says that a tied captain is spared, and whether they decide', () => {
    expect(describeTie(news({ tieCaptainName: 'Ann' }))).toBe(
      'Égalité entre Ann et Bob. Ann, le capitaine, est épargné.'
    );
    expect(
      describeTie(
        news({ dayVoteTie: ['Ann', 'Bob', 'Dan'], tieCaptainName: 'Ann' })
      )
    ).toBe(
      'Égalité entre Ann, Bob et Dan. Ann, le capitaine, est épargné et décide.'
    );
  });

  it('only tells the outcome once it is settled', () => {
    expect(
      describeTie(
        news({
          tieCaptainName: 'Carl',
          dayDeaths: [death('Eve', 'LEFT_GAME'), death('Bob', 'DAY_VOTE')],
        })
      )
    ).toBe('Égalité entre Ann et Bob : Bob est éliminé.');
  });

  it('names the pardoned idiot, who is not eliminated', () => {
    expect(describeTie(news({ pardonedIdiotName: 'Bob' }))).toBe(
      'Égalité entre Ann et Bob : Bob est désigné.'
    );
  });
});
