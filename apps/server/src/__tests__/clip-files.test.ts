import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CLIPS } from '@/segments/clips';
import type { Narrator } from '@/segments/narrator';
import { crashOnMissingClips, findMissingClips } from '@/server/clip-files';

it('has a recording for every clip the game plays', () => {
  expect(findMissingClips(CLIPS)).toEqual([]);
});

describe('in development', () => {
  let audioDir: string;
  let narrator: Narrator;
  let played: string[];

  const fileOf = (clip: string) => join(audioDir, `${clip}.mp3`);

  beforeEach(() => {
    audioDir = mkdtempSync(join(tmpdir(), 'clips-'));

    for (const clip of CLIPS) {
      mkdirSync(join(fileOf(clip), '..'), { recursive: true });
      writeFileSync(fileOf(clip), '');
    }

    played = [];
    narrator = {
      play: async (clip) => {
        played.push(clip);
      },
    };
    vi.spyOn(console, 'error').mockReturnValue();
    vi.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('exited');
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(audioDir, { recursive: true });
  });

  it('plays on when every clip is there', async () => {
    crashOnMissingClips(narrator, audioDir);
    await narrator.play('Intro');

    expect(played).toEqual(['Intro']);
  });

  it('refuses to start with a misnamed clip, and says which', () => {
    rmSync(fileOf('Seer/Seer-1'));
    writeFileSync(fileOf('Seer/seer-1'), '');

    expect(() => crashOnMissingClips(narrator, audioDir)).toThrow('exited');
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining('Seer/Seer-1.mp3')
    );
  });

  it('stops when a clip disappears while the server runs', () => {
    crashOnMissingClips(narrator, audioDir);
    rmSync(fileOf('Intro'));

    expect(() => narrator.play('Intro')).toThrow('exited');
    expect(played).toEqual([]);
  });
});
