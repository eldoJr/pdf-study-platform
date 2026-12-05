import { Component, computed, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Icon } from '../shared/icon/icon';
import { ChallengeBase, ChallengeGame, reduceMotion, shuffled } from './game';

const PAIRS = 6;
/** How long a wrong pair stays face up before turning back over. */
const PEEK_MS = 900;

interface Tile {
  key: string;
  pair: number;
  kind: 'term' | 'definition';
  text: string;
}

/** Memory: every tile starts face down; flip two at a time to find each term and its definition. */
@Component({
  selector: 'app-memory',
  imports: [RouterLink, Icon],
  templateUrl: './memory.html',
  styleUrls: ['./game.scss', './memory.scss'],
})
export class Memory extends ChallengeBase {
  readonly game: ChallengeGame = 'memory';
  protected readonly tiles = signal<Tile[]>([]);
  protected readonly up = signal<readonly string[]>([]);
  protected readonly found = signal<ReadonlySet<number>>(new Set());
  protected readonly flips = signal(0);
  protected readonly elapsed = signal(0);
  protected readonly miss = signal(false);
  protected readonly pairs = computed(() => this.tiles().length / 2);
  protected readonly done = computed(() => this.pairs() > 0 && this.found().size === this.pairs());
  /** Two flips make one turn. */
  protected readonly turns = computed(() => Math.floor(this.flips() / 2));

  private startedAt = 0;
  private locked = false;

  constructor() {
    super();
    this.init();
  }

  protected reset(): void {
    this.stopClock();
    const picked = shuffled(this.cards).slice(0, Math.min(PAIRS, this.cards.length));
    this.tiles.set(
      shuffled(
        picked.flatMap((c, pair): Tile[] => [
          { key: `t${c.id}`, pair, kind: 'term', text: c.front },
          { key: `d${c.id}`, pair, kind: 'definition', text: c.back },
        ]),
      ),
    );
    this.up.set([]);
    this.found.set(new Set());
    this.flips.set(0);
    this.elapsed.set(0);
    this.newBest.set(false);
    this.startedAt = 0;
    this.locked = false;
    this.announcement.set('New board. Flip two tiles to find a term and its definition.');
  }

  protected isUp(t: Tile): boolean {
    return this.found().has(t.pair) || this.up().includes(t.key);
  }

  protected flip(t: Tile): void {
    if (this.locked || this.done() || this.isUp(t)) return;
    if (!this.startedAt) {
      this.startedAt = Date.now();
      this.startClock(() => this.elapsed.set(Date.now() - this.startedAt));
    }
    this.flips.update((n) => n + 1);
    const up = [...this.up(), t.key];
    this.up.set(up);
    if (up.length < 2) {
      this.announcement.set(`${t.kind === 'term' ? 'Term' : 'Definition'}: ${t.text}`);
      return;
    }
    const [a, b] = up.map((k) => this.tiles().find((x) => x.key === k)!);
    if (a.pair === b.pair) {
      this.found.update((f) => new Set(f).add(a.pair));
      this.up.set([]);
      this.announcement.set(`Pair found. ${this.pairs() - this.found().size} left.`);
      if (this.done()) this.end();
      return;
    }
    this.locked = true;
    this.miss.set(true);
    this.announcement.set(`${b.text}. Not a pair.`);
    setTimeout(() => {
      this.up.set([]);
      this.miss.set(false);
      this.locked = false;
    }, reduceMotion() ? PEEK_MS / 2 : PEEK_MS);
  }

  private end(): void {
    const elapsed = Math.max(1, Date.now() - this.startedAt);
    this.elapsed.set(elapsed);
    this.announcement.set(`Board cleared in ${this.seconds(elapsed)} seconds and ${this.turns()} turns.`);
    this.finish({ score: this.pairs(), moves: this.flips(), elapsed_ms: elapsed }, (prev) => prev.best_ms === null || elapsed < prev.best_ms);
  }
}
