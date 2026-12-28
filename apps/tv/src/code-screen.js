import { isRoomCode, normalizeRoomCode } from '@repo/types';

/** What room codes are made of (see the Worker's room-code.ts). */
const ROWS = ['23456789AB', 'CDEFGHJKMN', 'PQRSTVWXYZ'];
const LENGTH = 8;

/** "K7MQ-3XPD", as the phones show it. */
export function readable(code) {
  return code.length === LENGTH ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
}

function button(label, onClick, className = '') {
  const element = document.createElement('button');
  element.textContent = label;
  element.className = className;
  element.addEventListener('click', onClick);

  return element;
}

/** Where a game's code is typed, with the remote or a keyboard. */
export class CodeScreen {
  /**
   * @param {HTMLElement} element
   * @param {object} on
   * @param {(code: string) => Promise<string | undefined>} on.join returns what went wrong, if anything
   * @param {() => void} on.tryVoice
   */
  constructor(element, on) {
    this.element = element;
    this.on = on;
    this.code = '';
    this.busy = false;
    this.slots = element.querySelector('#slots');
    this.message = element.querySelector('#message');
    this.rows = ROWS.map((row) =>
      [...row].map((c) => button(c, () => this.type(c)))
    );
    this.resume = button('', () => this.join(this.lastCode), 'wide');
    this.rows.push([
      button('Effacer', () => this.erase(), 'wide'),
      this.resume,
      button('Tester la voix', on.tryVoice, 'wide'),
    ]);

    for (const row of this.rows) {
      const line = document.createElement('div');
      line.append(...row);
      element.querySelector('#keys').append(line);
    }
  }

  get lastCode() {
    return localStorage.getItem('room') ?? '';
  }

  get isOpen() {
    return !this.element.hidden;
  }

  open(message = '') {
    this.code = '';
    this.element.hidden = false;
    this.show(message);
    this.resume.hidden = !this.lastCode;
    this.resume.textContent = `Reprendre ${readable(this.lastCode)}`;
    (this.lastCode ? this.resume : this.rows[0][0]).focus();
  }

  close() {
    this.element.hidden = true;
  }

  show(message = 'Entrez le code affiché sur le téléphone de l’hôte') {
    this.message.textContent =
      message || 'Entrez le code affiché sur le téléphone de l’hôte';
    this.slots.replaceChildren(
      ...Array.from({ length: LENGTH }, (_, i) => {
        const slot = document.createElement('span');
        slot.textContent = this.code[i] ?? '';
        slot.classList.toggle('next', i === this.code.length);

        return slot;
      })
    );
  }

  type(character) {
    if (this.busy || this.code.length === LENGTH) return;
    this.code += character;
    this.show();

    if (this.code.length === LENGTH) this.join(this.code);
  }

  erase() {
    if (this.busy) return;
    this.code = this.code.slice(0, -1);
    this.show();
  }

  async join(input) {
    const code = normalizeRoomCode(input);

    if (this.busy || !isRoomCode(code)) return;
    this.busy = true;
    this.show(`Recherche de la partie ${readable(code)}…`);

    try {
      const problem = await this.on.join(code);

      if (problem) {
        this.code = '';
        this.show(problem);
      } else {
        localStorage.setItem('room', code);
      }
    } finally {
      this.busy = false;
    }
  }

  /** Arrows move between the keys; letters and digits can be typed directly. */
  key(event) {
    const rows = this.rows.map((row) => row.filter((key) => !key.hidden));
    const y = rows.findIndex((row) => row.includes(document.activeElement));
    const letter = event.key.toUpperCase();

    if (event.key.startsWith('Arrow')) {
      event.preventDefault();

      if (y < 0) {
        rows[0][0].focus();

        return;
      }

      const row = rows[y];
      const x = row.indexOf(document.activeElement);

      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        const step = event.key === 'ArrowLeft' ? -1 : 1;
        row[(x + step + row.length) % row.length].focus();
      } else {
        const to =
          rows[
            (y + (event.key === 'ArrowUp' ? -1 : 1) + rows.length) % rows.length
          ];

        // The key right above or below, whatever the rows' lengths
        to[Math.round((x / (row.length - 1 || 1)) * (to.length - 1))].focus();
      }
    } else if (event.key === 'Backspace') {
      event.preventDefault();
      this.erase();
    } else if (letter.length === 1 && ROWS.join('').includes(letter)) {
      this.type(letter);
    }
  }
}
