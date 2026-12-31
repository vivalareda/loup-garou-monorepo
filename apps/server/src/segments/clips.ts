/**
 * Every clip the game plays, as `<moment>/<what the narrator says>`: the
 * path, without extension, under `packages/narrator/audio/`. To change
 * a recording, replace its file; to add one, add its name here. In
 * development the server refuses to run without one of these files.
 */
export const CLIPS = [
  // Each nightfall
  'night/village-falls-asleep',

  // First night only
  'cupid/wakes-up',
  'cupid/falls-asleep',
  'lovers/wake-up',
  'lovers/fall-asleep',

  'seer/wakes-up',
  'seer/falls-asleep',
  // Only with the optional role
  'guard/wakes-up',
  'guard/falls-asleep',
  'werewolves/wake-up',
  'werewolves/fall-asleep',

  // Only while the witch has the healing potion, and there is a victim
  'witch/wakes-up-to-a-victim',
  // Before the witch may poison someone, still awake from healing or not
  'witch/has-a-potion-left',
  'witch/wakes-up-with-a-potion-left',
  'witch/falls-asleep',

  // Opens every dawn; one of the next clips then tells the night
  'dawn/village-wakes-up',
  'dawn/nobody-died',
  'dawn/someone-died',
  // The same for two deaths, and for three or more
  'dawn/two-died',
  'dawn/many-died',
  'dawn/victim-had-a-lover',
  'dawn/hunter-and-lover-died',
  // After either: the couple are not the only dead of the night
  'dawn/someone-else-died',
  // After whatever told the night's deaths: the hunter may shoot
  'dawn/hunter-takes-last-shot',
  // After `victim-had-a-lover`: the lover is the hunter, who may shoot
  'dawn/grieving-lover-is-hunter',
  // After the shot, when it takes a second lover along at dawn
  'dawn/hunter-shot-a-lover',
  // After any other shot, by night or by day
  'hunter/fires',

  // Who the dead were, once everyone who falls has fallen: alone, tied by love
  // or by the hunter's shot, or just several (see death-story.ts)
  'reveal/villager',
  'reveal/werewolf',
  'reveal/seer',
  'reveal/hunter',
  'reveal/cupid',
  'reveal/witch',
  // Only with the optional roles
  'reveal/elder',
  'reveal/guard',
  'reveal/scapegoat',
  'reveal/village-idiot',
  // The same once the village has pardoned them: everyone knew who they were
  'reveal/pardoned-idiot',
  'reveal/lovers',
  'reveal/hunter-and-target',
  'reveal/hunter-lover-and-target',
  'reveal/hunter-target-and-lover',
  'reveal/several',

  // Only when the room gives the debate a time limit
  'day/debate-begins',
  // Instead of `debate-begins`, when the hunter died at night
  'day/debate-begins-after-hunter',
  // Right before the vote opens: at dawn, or once the debate's time is up
  'day/vote-begins',
  'day/village-has-voted',
  // After `village-has-voted`: the table says who was voted out
  'day/someone-is-condemned',
  // Instead of `village-has-voted`, when the vote ended in a tie and there is a
  // captain: they choose who dies
  'day/captain-breaks-the-tie',
  // The same when they are tied themself. Then either the only other tied
  // player dies, or they choose among the others
  'day/captain-is-spared',
  // Instead of `someone-is-condemned`, after a vote or the captain's choice:
  // the condemned is the village idiot, who lives on. Turns their card over
  'day/idiot-is-pardoned',
  // Instead of all of these, when the scapegoat dies for the tied players: their
  // card turns over meanwhile, and they choose who votes tomorrow
  'day/scapegoat-pays',
  // The day after, once `debate-begins` or `vote-begins` was said
  'day/only-the-chosen-vote',
  // Instead of all of these, when nobody settles a tie or nobody may vote
  'day/nobody-is-executed',
  // After the vote, or someone leaving: their lover dies of grief
  'day/victim-had-a-lover',
  // The hunter is dead and may shoot: voted out, or dying of grief
  'day/hunter-takes-last-shot',
  'day/grieving-lover-is-hunter',

  // By day or at dawn, right after the cards of the dead: the village, the
  // witch or the hunter killed the Ancien
  'elder/powers-are-lost',

  'end/villagers-won',
  'end/werewolves-won',
  'end/lovers-won',

  // See SHORT_CLIPS
  'night/village-falls-asleep-short',
  'seer/wakes-up-short',
  'seer/falls-asleep-short',
  'guard/wakes-up-short',
  'guard/falls-asleep-short',
  'werewolves/wake-up-short',
  'werewolves/fall-asleep-short',
  'witch/wakes-up-to-a-victim-short',
  'witch/has-a-potion-left-short',
  'day/debate-begins-short',
] as const;

export type Clip = (typeof CLIPS)[number];

/**
 * What the narrator says instead once the first night and day are over:
 * everyone knows these lines by then, and waits for them with their eyes
 * closed. Whatever tells a death is left out, to stay dramatic every time.
 */
export const SHORT_CLIPS: Partial<Record<Clip, Clip>> = {
  'night/village-falls-asleep': 'night/village-falls-asleep-short',
  'seer/wakes-up': 'seer/wakes-up-short',
  'seer/falls-asleep': 'seer/falls-asleep-short',
  'guard/wakes-up': 'guard/wakes-up-short',
  'guard/falls-asleep': 'guard/falls-asleep-short',
  'werewolves/wake-up': 'werewolves/wake-up-short',
  'werewolves/fall-asleep': 'werewolves/fall-asleep-short',
  'witch/wakes-up-to-a-victim': 'witch/wakes-up-to-a-victim-short',
  'witch/has-a-potion-left': 'witch/has-a-potion-left-short',
  'day/debate-begins': 'day/debate-begins-short',
};
