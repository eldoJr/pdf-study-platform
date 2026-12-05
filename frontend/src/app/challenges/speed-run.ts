import { Component, computed, HostListener, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Icon } from '../shared/icon/icon';
import { Flashcard } from '../study/models';
import { ChallengeBase, ChallengeGame, reduceMotion, shuffled } from './game';

const ROUND_MS = 60_000;
const PENALTY_MS = 3_000;
const OPTIONS = 4;

interface Question {
  card: Flashcard;
  options: string[];
  answer: number;
}

/**
 * Speed run: 60 seconds to pick the right definition for as many terms as possible.
 * Each right answer grows the streak; a wrong one resets it and costs three seconds.
 */
@Component({
  selector: 'app-speed-run',
  imports: [RouterLink, Icon],
  templateUrl: './speed-run.html',
  styleUrls: ['./game.scss', './speed-run.scss'],
})
export class SpeedRun extends ChallengeBase {
  readonly game: ChallengeGame = 'speed';
  protected readonly roundMs = ROUND_MS;
  protected readonly phase = signal<'intro' | 'play' | 'done'>('intro');
  protected readonly left = signal(ROUND_MS);
  protected readonly score = signal(0);
  protected readonly streak = signal(0);
  protected readonly bestStreak = signal(0);
  protected readonly answered = signal(0);
  /** Counts questions shown, so each new one is drawn fresh. */
  protected readonly turn = signal(0);
  protected readonly question = signal<Question | null>(null);
  /** The option just picked, shown green or red for a moment before the next card. */
  protected readonly picked = signal<{ index: number; right: boolean } | null>(null);
  protected readonly penalty = signal(false);
  protected readonly low = computed(() => this.left() <= 10_000);
  protected readonly accuracy = computed(() => (this.answered() ? Math.round((100 * this.score()) / this.answered()) : 0));

  private deck: Flashcard[] = [];
  private deadline = 0;
  private startedAt = 0;
  private busy = false;

  constructor() {
    super();
    this.init();
  }

  protected reset(): void {
    this.stopClock();
    this.phase.set('intro');
    this.left.set(ROUND_MS);
    this.score.set(0);
    this.streak.set(0);
    this.bestStreak.set(0);
    this.answered.set(0);
    this.picked.set(null);
    this.question.set(null);
    this.newBest.set(false);
    this.deck = [];
  }

  protected start(): void {
    this.reset();
    this.phase.set('play');
    this.startedAt = Date.now();
    this.deadline = this.startedAt + ROUND_MS;
    this.next();
    this.startClock(() => {
      const left = Math.max(0, this.deadline - Date.now());
      this.left.set(left);
      if (left === 0) this.end();
    });
    this.announcement.set('Go! Pick the right definition.');
  }

  private next(): void {
    this.turn.update((n) => n + 1);
    if (!this.deck.length) this.deck = shuffled(this.cards);
    const card = this.deck.pop()!;
    const others = shuffled(this.cards.filter((c) => c.id !== card.id && c.back !== card.back).map((c) => c.back));
    const options = shuffled([card.back, ...[...new Set(others)].slice(0, OPTIONS - 1)]);
    this.question.set({ card, options, answer: options.indexOf(card.back) });
    this.picked.set(null);
    this.busy = false;
  }

  protected choose(index: number): void {
    const q = this.question();
    if (!q || this.busy || this.phase() !== 'play') return;
    this.busy = true;
    const right = index === q.answer;
    this.answered.update((n) => n + 1);
    this.picked.set({ index, right });
    if (right) {
      this.score.update((n) => n + 1);
      this.streak.update((n) => n + 1);
      this.bestStreak.update((n) => Math.max(n, this.streak()));
      this.announcement.set(`Right. Streak ${this.streak()}.`);
    } else {
      this.streak.set(0);
      this.deadline -= PENALTY_MS;
      this.penalty.set(true);
      setTimeout(() => this.penalty.set(false), 700);
      this.announcement.set(`Not quite. The answer was: ${q.card.back}. Minus 3 seconds.`);
    }
    // Keep a wrong answer on screen a little longer so the right one can be read.
    setTimeout(() => this.phase() === 'play' && this.next(), reduceMotion() ? 150 : right ? 280 : 900);
  }

  private end(): void {
    if (this.phase() !== 'play') return;
    this.phase.set('done');
    this.left.set(0);
    this.announcement.set(`Time! ${this.score()} right, best streak ${this.bestStreak()}.`);
    this.finish(
      { score: this.score(), streak: this.bestStreak(), moves: this.answered(), elapsed_ms: Math.max(1, Date.now() - this.startedAt) },
      (prev) => this.score() > (prev.best_score ?? 0),
    );
  }

  /** Keys 1 to 4 pick an option; Enter or Space starts a round. */
  @HostListener('document:keydown', ['$event'])
  protected onKey(event: KeyboardEvent): void {
    if (event.altKey || event.ctrlKey || event.metaKey || (event.target as HTMLElement)?.closest('input, textarea, dialog[open]')) return;
    if (this.phase() === 'play' && /^[1-4]$/.test(event.key)) {
      event.preventDefault();
      this.choose(Number(event.key) - 1);
    }
  }
}
