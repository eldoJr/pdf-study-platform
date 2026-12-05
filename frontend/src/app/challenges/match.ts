import { Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { Icon } from '../shared/icon/icon';
import { Flashcard, FlashcardSetDetail } from '../study/models';
import { StudyService } from '../study/study.service';

interface Tile {
  key: string;
  pair: number;
  kind: 'term' | 'definition';
  text: string;
}

const PAIRS = 6;

function shuffled<T>(list: T[]): T[] {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/** Match: pair every term with its definition against the clock. Plays on one flashcard set. */
@Component({
  selector: 'app-match',
  imports: [RouterLink, Icon],
  templateUrl: './match.html',
  styleUrl: './match.scss',
})
export class Match {
  private readonly study = inject(StudyService);
  private readonly id = toSignal(inject(ActivatedRoute).paramMap.pipe(map((p) => Number(p.get('id')))), { initialValue: NaN });

  protected readonly set = signal<FlashcardSetDetail | null>(null);
  protected readonly state = signal<'loading' | 'ready' | 'missing' | 'error'>('loading');
  protected readonly tiles = signal<Tile[]>([]);
  protected readonly matched = signal<ReadonlySet<number>>(new Set());
  protected readonly picked = signal<Tile | null>(null);
  protected readonly wrong = signal<ReadonlySet<string>>(new Set());
  protected readonly misses = signal(0);
  protected readonly elapsed = signal(0);
  protected readonly best = signal<number | null>(null);
  protected readonly newBest = signal(false);
  protected readonly announcement = signal('');

  protected readonly pairs = computed(() => this.tiles().length / 2);
  protected readonly done = computed(() => this.pairs() > 0 && this.matched().size === this.pairs());
  protected readonly seconds = (ms: number) => (ms / 1000).toFixed(1);

  private timer: ReturnType<typeof setInterval> | null = null;
  private startedAt = 0;
  private locked = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stopTimer());
    this.load();
  }

  protected load(): void {
    const id = this.id();
    if (!Number.isInteger(id)) {
      this.state.set('missing');
      return;
    }
    this.state.set('loading');
    this.study.flashcardSet(id).subscribe({
      next: (set) => {
        this.set.set(set);
        if (set.cards.length < 3) {
          this.state.set('missing');
          return;
        }
        this.study.matchBest(set.id).subscribe({
          next: ({ best_ms }) => this.best.set(best_ms),
          error: () => this.best.set(this.readBest(set.id)),
        });
        this.deal();
        this.state.set('ready');
      },
      error: () => this.state.set('error'),
    });
  }

  /** Start a fresh round with a random sample of the set. */
  protected deal(): void {
    const set = this.set();
    if (!set) return;
    this.stopTimer();
    const sample: Flashcard[] = shuffled(set.cards).slice(0, PAIRS);
    this.tiles.set(
      shuffled(
        sample.flatMap((card, pair): Tile[] => [
          { key: `t${card.id}`, pair, kind: 'term', text: card.front },
          { key: `d${card.id}`, pair, kind: 'definition', text: card.back },
        ]),
      ),
    );
    this.matched.set(new Set());
    this.picked.set(null);
    this.wrong.set(new Set());
    this.misses.set(0);
    this.elapsed.set(0);
    this.newBest.set(false);
    this.locked = false;
    this.startedAt = 0;
    this.announcement.set('New round. Match each term with its definition.');
  }

  protected pick(tile: Tile): void {
    if (this.locked || this.done() || this.matched().has(tile.pair)) return;
    if (!this.startedAt) this.startTimer();
    const first = this.picked();
    if (!first || first.kind === tile.kind) {
      this.picked.set(first?.key === tile.key ? null : tile);
      return;
    }
    // Two different kinds are showing: check the pair.
    if (first.pair === tile.pair) {
      this.matched.update((m) => new Set(m).add(tile.pair));
      this.picked.set(null);
      this.announcement.set(`Matched. ${this.pairs() - this.matched().size} left.`);
      if (this.done()) this.finish();
    } else {
      this.misses.update((n) => n + 1);
      this.wrong.set(new Set([first.key, tile.key]));
      this.picked.set(null);
      this.locked = true;
      this.announcement.set('Not a match. Try again.');
      setTimeout(() => {
        this.wrong.set(new Set());
        this.locked = false;
      }, 600);
    }
  }

  protected isPicked(tile: Tile): boolean {
    return this.picked()?.key === tile.key;
  }

  private startTimer(): void {
    this.startedAt = Date.now();
    this.timer = setInterval(() => this.elapsed.set(Date.now() - this.startedAt), 100);
  }

  private stopTimer(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private finish(): void {
    this.stopTimer();
    const total = Date.now() - this.startedAt + this.misses() * 2000; // each miss adds a 2 second penalty
    this.elapsed.set(total);
    const set = this.set();
    const previous = this.best();
    if (set && (previous === null || total < previous)) {
      this.best.set(total);
      this.newBest.set(previous !== null);
    }
    if (set) {
      this.study.saveMatchResult(set.id, total, this.misses()).subscribe();
    }
    this.announcement.set(`Done in ${this.seconds(total)} seconds with ${this.misses()} misses.`);
  }

  private readBest(id: number): number | null {
    try {
      const raw = localStorage.getItem(`match-best-${id}`);
      const value = raw === null ? NaN : Number(raw);
      return Number.isFinite(value) ? value : null;
    } catch {
      return null;
    }
  }
}
