import { Component, computed, HostListener, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Icon } from '../shared/icon/icon';
import { Flashcard } from '../study/models';
import { ChallengeBase, ChallengeGame, reduceMotion, shuffled } from './game';

const ROUND_MS = 45_000;

interface Statement {
  card: Flashcard;
  /** The definition shown: the card's own, or another card's. */
  shown: string;
  isTrue: boolean;
}

/** Blitz: 45 seconds of quick true-or-false calls on whether a definition belongs to a term. */
@Component({
  selector: 'app-blitz',
  imports: [RouterLink, Icon],
  templateUrl: './blitz.html',
  styleUrls: ['./game.scss', './blitz.scss'],
})
export class Blitz extends ChallengeBase {
  readonly game: ChallengeGame = 'blitz';
  protected readonly roundMs = ROUND_MS;
  protected readonly phase = signal<'intro' | 'play' | 'done'>('intro');
  protected readonly left = signal(ROUND_MS);
  protected readonly score = signal(0);
  protected readonly streak = signal(0);
  protected readonly bestStreak = signal(0);
  protected readonly answered = signal(0);
  /** Counts questions shown, so each new one is drawn fresh. */
  protected readonly turn = signal(0);
  protected readonly statement = signal<Statement | null>(null);
  protected readonly flash = signal<'right' | 'wrong' | null>(null);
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
    this.flash.set(null);
    this.statement.set(null);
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
    this.announcement.set('Go! True or false?');
  }

  private next(): void {
    this.turn.update((n) => n + 1);
    if (!this.deck.length) this.deck = shuffled(this.cards);
    const card = this.deck.pop()!;
    const others = this.cards.filter((c) => c.back !== card.back);
    const isTrue = !others.length || Math.random() < 0.5;
    const shown = isTrue ? card.back : others[Math.floor(Math.random() * others.length)].back;
    this.statement.set({ card, shown, isTrue });
    this.flash.set(null);
    this.busy = false;
  }

  protected answer(saysTrue: boolean): void {
    const s = this.statement();
    if (!s || this.busy || this.phase() !== 'play') return;
    this.busy = true;
    const right = saysTrue === s.isTrue;
    this.answered.update((n) => n + 1);
    this.flash.set(right ? 'right' : 'wrong');
    if (right) {
      this.score.update((n) => n + 1);
      this.streak.update((n) => n + 1);
      this.bestStreak.update((n) => Math.max(n, this.streak()));
    } else {
      this.streak.set(0);
    }
    this.announcement.set(right ? `Right. ${this.score()} so far.` : `Wrong, it was ${s.isTrue ? 'true' : 'false'}.`);
    setTimeout(() => this.phase() === 'play' && this.next(), reduceMotion() ? 120 : right ? 220 : 650);
  }

  private end(): void {
    if (this.phase() !== 'play') return;
    this.phase.set('done');
    this.left.set(0);
    this.announcement.set(`Time! ${this.score()} right out of ${this.answered()}.`);
    this.finish(
      { score: this.score(), streak: this.bestStreak(), moves: this.answered(), elapsed_ms: Math.max(1, Date.now() - this.startedAt) },
      (prev) => this.score() > (prev.best_score ?? 0),
    );
  }

  /** Right arrow or T says true, left arrow or F says false. */
  @HostListener('document:keydown', ['$event'])
  protected onKey(event: KeyboardEvent): void {
    if (this.phase() !== 'play' || event.altKey || event.ctrlKey || event.metaKey || (event.target as HTMLElement)?.closest('input, textarea, dialog[open]')) return;
    const key = event.key.toLowerCase();
    if (key === 'arrowright' || key === 't') {
      event.preventDefault();
      this.answer(true);
    } else if (key === 'arrowleft' || key === 'f') {
      event.preventDefault();
      this.answer(false);
    }
  }
}
