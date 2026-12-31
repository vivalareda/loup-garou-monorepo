import { readdirSync } from 'node:fs';
import { sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CLIPS } from '@/segments/clips';
import type { Narrator } from '@/segments/narrator';

// Local-only by design: the clips live in the narrator package, which the
// dashboard and the TV app ship to the players' screens; a Node server on the
// same checkout reads them from there. Resolved from this file so it doesn't
// depend on the cwd
export const AUDIO_DIR = fileURLToPath(
  new URL('../../../../packages/narrator/audio/', import.meta.url)
);

/** Those of `clips` that have no file, capital letters included. */
export function findMissingClips(
  clips: readonly string[],
  audioDir = AUDIO_DIR
) {
  // Listed rather than looked up: macOS and Windows would find `Wakes-up.mp3`
  // for `wakes-up.mp3`, which then goes missing on Linux and Cloudflare
  const files = new Set(
    readdirSync(audioDir, { encoding: 'utf8', recursive: true }).map((file) =>
      file.split(sep).join('/')
    )
  );

  return clips.filter((clip) => !files.has(`${clip}.mp3`));
}

/**
 * For development: a missing or misnamed clip stops the server, at boot or
 * when it is about to play, instead of leaving a silence nobody notices.
 */
export function crashOnMissingClips(narrator: Narrator, audioDir = AUDIO_DIR) {
  const check = (clips: readonly string[]) => {
    const missing = findMissingClips(clips, audioDir);

    if (missing.length > 0) {
      console.error(
        `\nMissing narration clips in ${audioDir}:\n${missing
          .map((clip) => `  - ${clip}.mp3`)
          .join('\n')}\n`
      );
      process.exit(1);
    }
  };

  check(CLIPS);
  const play = narrator.play.bind(narrator);

  narrator.play = (clip, roles) => {
    check([clip]);

    return play(clip, roles);
  };
}
