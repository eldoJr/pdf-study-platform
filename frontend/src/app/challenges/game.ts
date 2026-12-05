import { DestroyRef, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { map } from 'rxjs';
import { Flashcard, FlashcardSetDetail } from '../study/models';
import { StudyService } from '../study/study.service';

/** What the three newer challenges share: loading a set, a clock, results and personal bests. */
export type ChallengeGame = 'speed' | 'memory' | 'blitz';

export interface ChallengeResultIn {
  score: number;
  streak?: number;
  moves?: number;
  elapsed_ms: number;
}

export interface ChallengeBest {
  rounds: number;
  best_score: number | null;
  best_streak: number | null;
  best_ms: number | null;
  best_moves: number | null;
}

/** Fewest cards each game needs to make sense. */
export const MIN_CARDS: Record<ChallengeGame | 'match', number> = { match: 3, memory: 3, speed: 4, blitz: 2 };

export function shuffled<T>(list: readonly T[]): T[] {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Base for a challenge page. Subclasses call `init()` in their constructor and implement `reset()`.
 * Loads the set from the route, keeps the personal best, and saves each finished round.
 */
export abstract class ChallengeBase {
  protected readonly study = inject(StudyService);
  private readonly setId = toSignal(inject(ActivatedRoute).paramMap.pipe(map((p) => Number(p.get('id')))), { initialValue: NaN });

  abstract readonly game: ChallengeGame;
  protected readonly set = signal<FlashcardSetDetail | null>(null);
  protected readonly state = signal<'loading' | 'ready' | 'missing' | 'error'>('loading');
  protected readonly best = signal<ChallengeBest | null>(null);
  /** Set when the round just finished beats the previous best. */
  protected readonly newBest = signal(false);
  protected readonly saveFailed = signal(false);
  protected readonly announcement = signal('');

  private timer: ReturnType<typeof setInterval> | null = null;

  protected init(): void {
    inject(DestroyRef).onDestroy(() => this.stopClock());
    this.load();
  }

  protected load(): void {
    const id = this.setId();
    if (!Number.isInteger(id)) {
      this.state.set('missing');
      return;
    }
    this.state.set('loading');
    this.study.flashcardSet(id).subscribe({
      next: (set) => {
        this.set.set(set);
        if (set.cards.length < MIN_CARDS[this.game]) {
          this.state.set('missing');
          return;
        }
        this.refreshBest();
        this.reset();
        this.state.set('ready');
      },
      error: () => this.state.set('error'),
    });
  }

  /** Start a fresh round. */
  protected abstract reset(): void;

  protected get cards(): Flashcard[] {
    return this.set()?.cards ?? [];
  }

  /** Runs `tick` every 100 ms until `stopClock()`. */
  protected startClock(tick: () => void): void {
    this.stopClock();
    this.timer = setInterval(tick, 100);
  }

  protected stopClock(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Save a finished round. `better` decides, from the previous best, whether this one is a record. */
  protected finish(result: ChallengeResultIn, better: (previous: ChallengeBest) => boolean): void {
    this.stopClock();
    const set = this.set();
    const previous = this.best();
    this.newBest.set(!!previous && previous.rounds > 0 && better(previous));
    this.saveFailed.set(false);
    if (!set) return;
    this.study.saveChallengeResult(set.id, this.game, result).subscribe({
      next: () => this.refreshBest(),
      error: () => this.saveFailed.set(true),
    });
  }

  private refreshBest(): void {
    const set = this.set();
    if (set) this.study.challengeBest(set.id, this.game).subscribe({ next: (b) => this.best.set(b), error: () => undefined });
  }

  protected seconds(ms: number): string {
    return (Math.max(0, ms) / 1000).toFixed(1);
  }
}
