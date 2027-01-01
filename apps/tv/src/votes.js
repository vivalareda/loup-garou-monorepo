/** How a vote lands, and how the accused make room for each other. */
const LAND = { duration: 450, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' };
const MOVE = { duration: 400, easing: 'cubic-bezier(0.77, 0, 0.175, 1)' };

/** How much of the picture's height the board may take, above the lantern. */
const TALLEST = 0.84;

/** Beyond this many players, only how many of them are waited for. */
const NAMED = 4;

const names = new Intl.ListFormat('fr', { type: 'conjunction' });

function element(tag, className, text = '') {
  const made = document.createElement(tag);
  made.className = className;
  made.textContent = text;

  return made;
}

/** The accused with their voters: the most accused first, then the earliest. */
function byTarget(votes) {
  const accused = new Map();

  for (const { voterName, targetName } of votes) {
    const voters = accused.get(targetName) ?? [];
    accused.set(targetName, [...voters, voterName]);
  }

  // oxlint-disable-next-line unicorn/no-array-sort -- an older TV has no toSorted, and the array is ours
  return [...accused].sort(([, a], [, b]) => b.length - a.length);
}

function describeWait(awaited) {
  if (awaited.length === 0) return '';

  return awaited.length > NAMED
    ? `Encore ${awaited.length} votes attendus`
    : `On attend ${names.format(awaited)}`;
}

/** Who votes against whom, next to the narrator, as the votes come in. */
export class VoteBoard {
  /** @param {HTMLElement} panel */
  constructor(panel) {
    this.panel = panel;
    this.list = panel.querySelector('ol');
    this.wait = panel.querySelector('p');
    this.board = null;
    this.covered = false;
    /** The line of each accused, by name. */
    this.lines = new Map();
    addEventListener('resize', () => this.fit());
  }

  /**
   * @param {import('@repo/types').VoteBoard | null} board all the votes so
   *   far, or null once they are old news
   */
  show(board) {
    const before = new Map(
      this.board?.votes.map((vote) => [vote.voterName, vote.targetName])
    );

    this.board = board;
    this.toggle();

    // Left as it was while it fades away
    if (!board) return;
    const tops = this.tops();

    const accused = byTarget(board.votes);
    const most = accused[0]?.[1].length;
    const landed = [];

    this.lines = new Map(
      accused.map(([target, voters]) => {
        const line = this.lines.get(target) ?? element('li', '');
        const heading = element('div', 'accused');
        const count = element('b', '', String(voters.length));
        heading.append(element('span', '', target), count);
        const row = element('div', 'voters');

        for (const voter of voters) {
          const name = element('span', '', voter);
          row.append(name);

          if (before.get(voter) !== target) landed.push(name, count);
        }

        line.classList.toggle('most', voters.length === most);
        line.replaceChildren(heading, row);

        return [target, line];
      })
    );

    this.list.replaceChildren(...this.lines.values());
    this.wait.textContent = describeWait(board.awaitedNames);
    this.fit();
    this.slide(tops);

    for (const one of new Set(landed)) {
      one.animate(
        [
          { opacity: 0, transform: 'scale(1.5)', color: '#ffc061' },
          { opacity: 1, transform: 'none', color: '#ffc061', offset: 0.6 },
          {},
        ],
        LAND
      );
    }
  }

  tops() {
    return new Map(
      [...this.lines].map(([target, line]) => [
        target,
        line.getBoundingClientRect().top,
      ])
    );
  }

  /** From where each line was to where it now is. */
  slide(before) {
    for (const line of this.lines.values()) {
      for (const animation of line.getAnimations()) animation.cancel();
    }

    for (const [target, top] of this.tops()) {
      const from = before.get(target);
      const line = this.lines.get(target);

      if (from === undefined) {
        line.animate([{ opacity: 0 }, {}], LAND);
      } else if (Math.abs(from - top) > 1) {
        line.animate(
          [{ transform: `translateY(${from - top}px)` }, { transform: 'none' }],
          MOVE
        );
      }
    }
  }

  /** With many accused, shorter lines, then smaller letters. */
  fit() {
    const fits = (isTight, size) => {
      this.panel.classList.toggle('tight', isTight);
      this.panel.style.setProperty('--size', size);

      return this.panel.offsetHeight <= innerHeight * TALLEST;
    };

    if (fits(false, 1)) return;

    for (let size = 1; size > 0.3 && !fits(true, size); size -= 0.06);
  }

  /** Leaves the picture to the narrator, who is showing something else. */
  cover(covered) {
    if (this.covered === covered) return;
    this.covered = covered;
    this.toggle();
  }

  toggle() {
    this.panel.classList.toggle('shown', this.board !== null && !this.covered);
  }
}
