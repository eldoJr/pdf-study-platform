import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, ElementRef, HostListener, inject, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { Icon } from '../shared/icon/icon';
import { Flashcard, FlashcardSetDetail, pageRangeLabel } from '../study/models';
import { StudyService } from '../study/study.service';
import { AiOrb } from '../shared/ai-orb/ai-orb';

const SWIPE_DISTANCE = 110;
const EXIT_MS = 240;

/**
 * Study a set. Cards you mark "Got it" are saved as known and leave the round; cards you mark
 * "Still learning" go to the back of the line, so the round only ends when every card is known.
 */
@Component({
  selector: 'app-flashcard-study',
  imports: [AiOrb, RouterLink, Icon],
  templateUrl: './flashcard-study.html',
  styleUrl: './flashcard-study.scss',
})
export class FlashcardStudy {
  private readonly study = inject(StudyService);
  private readonly cardButton = viewChild<ElementRef<HTMLButtonElement>>('cardBtn');

  private readonly id = toSignal(inject(ActivatedRoute).paramMap.pipe(map((p) => Number(p.get('id')))), { initialValue: NaN });

  protected readonly set = signal<FlashcardSetDetail | null>(null);
  protected readonly state = signal<'loading' | 'ready' | 'missing' | 'error'>('loading');
  protected readonly cards = signal<Flashcard[]>([]);
  protected readonly queue = signal<Flashcard[]>([]);
  protected readonly flipped = signal(false);
  protected readonly saveError = signal(false);
  protected readonly announcement = signal('');
  /** Cards marked "Still learning" during this session. */
  protected readonly again = signal(0);
  /** Horizontal drag distance in px while swiping the card. */
  protected readonly dx = signal(0);
  protected readonly dragging = signal(false);
  /** Set while the card flies off after a decision, before the next card appears. */
  protected readonly exit = signal<'left' | 'right' | null>(null);
  /** -1 (full "still learning") to 1 (full "got it"), used to tint the swipe hints. */
  protected readonly lean = computed(() => Math.max(-1, Math.min(1, this.dx() / SWIPE_DISTANCE)));
  protected readonly segments = computed(() => this.cards().map((c) => ({ id: c.id, known: c.known })));
  protected readonly range = pageRangeLabel;

  protected readonly current = computed(() => this.queue()[0] ?? null);
  protected readonly total = computed(() => this.cards().length);
  protected readonly known = computed(() => this.cards().filter((c) => c.known).length);
  protected readonly percent = computed(() => (this.total() ? Math.round((100 * this.known()) / this.total()) : 0));
  protected readonly finished = computed(() => this.total() > 0 && this.queue().length === 0);

  constructor() {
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
        this.cards.set(set.cards);
        this.queue.set(set.cards.filter((c) => !c.known));
        this.state.set('ready');
        this.focusCard();
      },
      error: (err: HttpErrorResponse) => this.state.set(err.status === 404 ? 'missing' : 'error'),
    });
  }

  protected flip(): void {
    if (this.moved) {
      this.moved = false; // the click that ends a swipe is not a flip
      return;
    }
    if (!this.current() || this.exit()) return;
    this.flipped.update((f) => !f);
    this.announcement.set(this.flipped() ? `Answer: ${this.current()!.back}` : `Question: ${this.current()!.front}`);
  }

  /** Decide the current card. The card flies off first (unless motion is reduced), then the round moves on. */
  protected mark(known: boolean): void {
    if (!this.current() || !this.flipped() || this.exit()) return;
    this.exit.set(known ? 'right' : 'left');
    const wait = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : EXIT_MS;
    setTimeout(() => this.commit(known), wait);
  }

  private commit(known: boolean): void {
    const card = this.current();
    if (!card) return;
    this.saveError.set(false);
    this.study.markCard(card.id, known).subscribe({ error: () => this.saveError.set(true) });
    this.cards.update((cards) => cards.map((c) => (c.id === card.id ? { ...c, known } : c)));
    this.queue.update(([first, ...rest]) => (known ? rest : [...rest, { ...first, known }]));
    if (!known) this.again.update((n) => n + 1);
    this.flipped.set(false);
    this.dx.set(0);
    this.exit.set(null);
    this.announcement.set(
      this.finished() ? 'You have learned every card.' : `${known ? 'Marked as known' : 'Will show again'}. ${this.queue().length} left this round.`,
    );
    this.focusCard();
  }

  // ---- swipe (only once the answer is showing; a plain tap still flips) ----
  private startX = 0;
  private moved = false;

  protected onPointerDown(event: PointerEvent): void {
    if (!this.flipped() || this.exit() || (event.pointerType === 'mouse' && event.button !== 0)) return;
    this.startX = event.clientX;
    this.moved = false;
    this.dragging.set(true);
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  }

  protected onPointerMove(event: PointerEvent): void {
    if (!this.dragging()) return;
    const dx = event.clientX - this.startX;
    if (Math.abs(dx) > 6) this.moved = true;
    this.dx.set(dx);
  }

  protected onPointerEnd(): void {
    if (!this.dragging()) return;
    this.dragging.set(false);
    const dx = this.dx();
    if (Math.abs(dx) >= SWIPE_DISTANCE) this.mark(dx > 0);
    else this.dx.set(0);
  }

  protected shuffle(): void {
    this.queue.update((q) => {
      const copy = [...q];
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy;
    });
    this.flipped.set(false);
    this.announcement.set('Cards shuffled.');
  }

  /** Start over: every card becomes unknown again. */
  protected restart(): void {
    const set = this.set();
    if (!set) return;
    this.study.resetFlashcardSet(set.id).subscribe({
      next: (fresh) => {
        this.cards.set(fresh.cards);
        this.queue.set(fresh.cards);
        this.again.set(0);
        this.flipped.set(false);
        this.saveError.set(false);
        this.announcement.set('Progress reset. Starting again.');
        this.focusCard();
      },
      error: () => this.saveError.set(true),
    });
  }

  /** Arrow keys mark the card once its answer is showing. */
  @HostListener('document:keydown', ['$event'])
  protected onKey(event: KeyboardEvent): void {
    const target = event.target as HTMLElement | null;
    if (event.altKey || event.ctrlKey || event.metaKey || target?.closest('input, textarea, select, dialog[open]')) return;
    if (event.key === 'ArrowRight' && this.flipped()) {
      event.preventDefault();
      this.mark(true);
    } else if (event.key === 'ArrowLeft' && this.flipped()) {
      event.preventDefault();
      this.mark(false);
    }
  }

  private focusCard(): void {
    queueMicrotask(() => setTimeout(() => this.cardButton()?.nativeElement.focus({ preventScroll: true })));
  }
}
