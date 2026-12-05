import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, ElementRef, HostListener, inject, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { formatDate } from '../shared/format';
import { Icon } from '../shared/icon/icon';
import { Attempt, pageRangeLabel, QuizDetail } from '../study/models';
import { StudyService } from '../study/study.service';
import { AiOrb } from '../shared/ai-orb/ai-orb';

type Phase = 'intro' | 'taking' | 'results';

const LETTERS = ['A', 'B', 'C', 'D', 'E'];

@Component({
  selector: 'app-quiz-play',
  imports: [AiOrb, RouterLink, Icon],
  templateUrl: './quiz-play.html',
  styleUrl: './quiz-play.scss',
})
export class QuizPlay {
  private readonly study = inject(StudyService);
  private readonly heading = viewChild<ElementRef<HTMLElement>>('questionHeading');

  private readonly id = toSignal(inject(ActivatedRoute).paramMap.pipe(map((p) => Number(p.get('id')))), { initialValue: NaN });

  protected readonly quiz = signal<QuizDetail | null>(null);
  protected readonly state = signal<'loading' | 'ready' | 'missing' | 'error'>('loading');
  protected readonly phase = signal<Phase>('intro');
  protected readonly answers = signal<(number | null)[]>([]);
  protected readonly index = signal(0);
  protected readonly confirmSkip = signal(false);
  protected readonly submitting = signal(false);
  protected readonly submitError = signal<string | null>(null);
  protected readonly attempt = signal<Attempt | null>(null);

  protected readonly date = formatDate;
  protected readonly range = pageRangeLabel;
  protected readonly letter = (i: number) => LETTERS[i] ?? String(i + 1);
  protected readonly pct = (score: number, total: number) => (total ? Math.round((100 * score) / total) : 0);

  protected readonly questions = computed(() => this.quiz()?.questions ?? []);
  protected readonly question = computed(() => this.questions()[this.index()] ?? null);
  protected readonly answered = computed(() => this.answers().filter((a) => a !== null).length);
  protected readonly unanswered = computed(() => this.questions().length - this.answered());
  protected readonly isLast = computed(() => this.index() === this.questions().length - 1);
  protected readonly reviewFilter = signal<'all' | 'missed'>('all');
  protected readonly counts = computed(() => {
    const results = this.attempt()?.results ?? [];
    return {
      correct: results.filter((r) => r.is_correct).length,
      skipped: results.filter((r) => r.chosen === null).length,
      wrong: results.filter((r) => !r.is_correct && r.chosen !== null).length,
    };
  });
  protected readonly shown = computed(() => {
    const results = (this.attempt()?.results ?? []).map((r, i) => ({ ...r, n: i + 1 }));
    return this.reviewFilter() === 'missed' ? results.filter((r) => !r.is_correct) : results;
  });
  protected readonly percent = computed(() => {
    const a = this.attempt();
    return a && a.total ? Math.round((100 * a.score) / a.total) : 0;
  });
  protected readonly verdict = computed(() => {
    const p = this.percent();
    return p >= 90 ? 'Excellent work' : p >= 70 ? 'Good work' : p >= 50 ? 'Getting there' : 'Keep practising';
  });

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
    this.study.quiz(id).subscribe({
      next: (quiz) => {
        this.quiz.set(quiz);
        this.state.set('ready');
      },
      error: (err: HttpErrorResponse) => this.state.set(err.status === 404 ? 'missing' : 'error'),
    });
  }

  protected start(): void {
    this.answers.set(this.questions().map(() => null));
    this.index.set(0);
    this.confirmSkip.set(false);
    this.submitError.set(null);
    this.attempt.set(null);
    this.reviewFilter.set('all');
    this.phase.set('taking');
    this.focusQuestion();
  }

  protected choose(option: number): void {
    this.answers.update((a) => a.map((v, i) => (i === this.index() ? option : v)));
    this.confirmSkip.set(false);
  }

  protected go(to: number): void {
    this.index.set(Math.min(Math.max(to, 0), this.questions().length - 1));
    this.confirmSkip.set(false);
    this.focusQuestion();
  }

  /** Finish: if questions are blank, ask once before sending. */
  protected finish(): void {
    if (this.unanswered() > 0 && !this.confirmSkip()) {
      this.confirmSkip.set(true);
      return;
    }
    const quiz = this.quiz();
    if (!quiz) return;
    this.submitting.set(true);
    this.submitError.set(null);
    this.study.submitAttempt(quiz.id, this.answers()).subscribe({
      next: (attempt) => {
        this.submitting.set(false);
        this.attempt.set(attempt);
        this.phase.set('results');
        this.refreshHistory(quiz.id);
        window.scrollTo({ top: 0 });
      },
      error: (err: HttpErrorResponse) => {
        this.submitting.set(false);
        this.submitError.set(
          typeof err.error?.detail === 'string' ? err.error.detail : 'We could not submit your answers. Your choices are kept, so try again.',
        );
      },
    });
  }

  /** A to E, or 1 to 5, picks that option while a question is showing. */
  @HostListener('document:keydown', ['$event'])
  protected onKey(event: KeyboardEvent): void {
    const q = this.question();
    const target = event.target as HTMLElement | null;
    if (this.phase() !== 'taking' || !q || event.altKey || event.ctrlKey || event.metaKey || target?.closest('textarea, input[type="text"], dialog[open]')) return;
    const key = event.key.toUpperCase();
    const option = /^[1-9]$/.test(key) ? Number(key) - 1 : LETTERS.indexOf(key);
    if (option >= 0 && option < q.options.length) {
      event.preventDefault();
      this.choose(option);
    }
  }

  protected backToIntro(): void {
    this.phase.set('intro');
  }

  private refreshHistory(id: number): void {
    this.study.quiz(id).subscribe({ next: (quiz) => this.quiz.set(quiz) });
  }

  private focusQuestion(): void {
    queueMicrotask(() => setTimeout(() => this.heading()?.nativeElement.focus({ preventScroll: false })));
  }
}
