import { Component, computed, effect, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Icon } from '../shared/icon/icon';
import { BookDetail, Exercise, Section, Chapter, WorkedAnswersService } from './worked-answers.service';
import { AiOrb } from '../shared/ai-orb/ai-orb';

interface ExerciseItem {
  exercise: Exercise;
  section: Section;
  chapter: Chapter;
}

function allExercises(book: BookDetail): ExerciseItem[] {
  return book.chapters.flatMap((chapter) =>
    chapter.sections.flatMap((section) =>
      section.exercises.map((exercise) => ({ exercise, section, chapter }))
    )
  );
}

/**
 * One worked exercise. Steps are revealed one at a time by default, so students can try each
 * step before reading it; "Show all steps" reveals the whole solution.
 */
@Component({
  selector: 'app-exercise-page',
  imports: [AiOrb, RouterLink, Icon],
  templateUrl: './exercise-page.html',
  styleUrl: './exercise-page.scss',
})
export class ExercisePage {
  private readonly service = inject(WorkedAnswersService);
  private readonly params = toSignal(inject(ActivatedRoute).paramMap, { requireSync: true });

  protected readonly slug = computed(() => this.params().get('book') ?? '');
  private readonly exerciseId = computed(() => this.params().get('exercise') ?? '');

  protected readonly state = signal<'loading' | 'ready' | 'missing' | 'error'>('loading');
  private readonly book = signal<BookDetail | null>(null);

  private readonly list = computed((): ExerciseItem[] => {
    const b = this.book();
    return b ? allExercises(b) : [];
  });
  private readonly index = computed(() => this.list().findIndex((x) => x.exercise.id === this.exerciseId()));
  protected readonly item = computed(() => this.list()[this.index()] ?? null);
  protected readonly prev = computed(() => this.list()[this.index() - 1] ?? null);
  protected readonly next = computed(() => (this.index() >= 0 ? (this.list()[this.index() + 1] ?? null) : null));
  protected readonly siblings = computed(() => this.item()?.section.exercises ?? []);
  protected readonly found = computed(() => {
    const b = this.book();
    if (!b) return null;
    return { book: b, subject: b.subject };
  });

  protected readonly shown = signal(1);
  protected readonly resultShown = signal(false);
  protected readonly helpful = signal<'yes' | 'no' | null>(null);
  protected readonly announcement = signal('');
  protected readonly allShown = computed(() => this.shown() >= (this.item()?.exercise.steps.length ?? 0));

  constructor() {
    inject(ActivatedRoute).paramMap.subscribe((p) => {
      const slug = p.get('book') ?? '';
      if (this.book()?.slug === slug) return; // already loaded
      this.state.set('loading');
      this.service.book(slug).subscribe({
        next: (b) => { this.book.set(b); this.state.set('ready'); },
        error: (err) => this.state.set(err?.status === 404 ? 'missing' : 'error'),
      });
    });

    // Reset step reveal when exercise changes.
    effect(() => {
      this.exerciseId();
      this.shown.set(1);
      this.resultShown.set(false);
      this.helpful.set(null);
      this.loadVote();
    });
  }

  protected showNext(): void {
    const steps = this.item()?.exercise.steps.length ?? 0;
    this.shown.update((n) => Math.min(steps, n + 1));
    this.announcement.set(`Step ${this.shown()} of ${steps} shown.`);
  }

  protected showAll(): void {
    this.shown.set(this.item()?.exercise.steps.length ?? 0);
    this.resultShown.set(true);
    this.announcement.set('All steps and the result are shown.');
  }

  /** The user's earlier vote on this exercise, if they gave one. Signed-out users simply have none. */
  private loadVote(): void {
    const slug = this.slug();
    const id = this.exerciseId();
    if (!slug || !id) return;
    this.service.myFeedback(slug).subscribe({
      next: (votes) => {
        if (this.exerciseId() === id && id in votes) this.helpful.set(votes[id] ? 'yes' : 'no');
      },
      error: () => undefined,
    });
  }

  protected rate(value: 'yes' | 'no'): void {
    this.helpful.set(value);
    this.service.saveFeedback(this.slug(), this.exerciseId(), value === 'yes').subscribe();
  }
}
