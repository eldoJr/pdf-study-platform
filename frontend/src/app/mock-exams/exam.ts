import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, DestroyRef, ElementRef, HostListener, inject, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { forkJoin, map } from 'rxjs';
import { formatDate } from '../shared/format';
import { Icon } from '../shared/icon/icon';
import { QuizDetail, QuizQuestion, QuizResult } from '../study/models';
import { StudyService } from '../study/study.service';
import { examKey, loadExamHistory, saveExamRecord } from './history';

type Phase = 'setup' | 'exam' | 'results';
type ReviewFilter = 'all' | 'missed' | 'flagged';

/** One question of the exam. The exam may mix several documents, each backed by its own generated quiz. */
interface ExamQuestion extends QuizQuestion {
  /** Position in the combined exam, before shuffling. Answers and flags use this number. */
  index: number;
  quizId: number;
  documentId: number;
  documentTitle: string;
}
interface ExamResult extends QuizResult {
  n: number;
  flagged: boolean;
  documentId: number;
  documentTitle: string;
}

const LETTERS = ['A', 'B', 'C', 'D', 'E'];

function shuffled<T>(list: T[]): T[] {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * A mock exam made from one or more documents. Each document has a generated quiz; the exam sits
 * their questions together and, on submit, sends one attempt per quiz and merges the results.
 */
@Component({
  selector: 'app-exam',
  imports: [RouterLink, Icon],
  templateUrl: './exam.html',
  styleUrl: './exam.scss',
})
export class Exam {
  private readonly study = inject(StudyService);
  private readonly submitDialog = viewChild.required<ElementRef<HTMLDialogElement>>('submitDlg');
  private readonly heading = viewChild<ElementRef<HTMLElement>>('questionHeading');
  /** The route is /mock-exams/12 or /mock-exams/12,15 for an exam over several documents. */
  private readonly ids = toSignal(
    inject(ActivatedRoute).paramMap.pipe(
      map((p) =>
        (p.get('ids') ?? '')
          .split(',')
          .map(Number)
          .filter((n) => Number.isInteger(n) && n > 0),
      ),
    ),
    { initialValue: [] as number[] },
  );

  protected readonly quizzes = signal<QuizDetail[]>([]);
  protected readonly state = signal<'loading' | 'ready' | 'missing' | 'error'>('loading');
  protected readonly phase = signal<Phase>('setup');

  protected readonly all = computed<ExamQuestion[]>(() => {
    let index = 0;
    return this.quizzes().flatMap((quiz) =>
      quiz.questions.map((q) => ({ ...q, index: index++, quizId: quiz.id, documentId: quiz.document_id, documentTitle: quiz.document_title })),
    );
  });
  protected readonly documents = computed(() => [...new Set(this.quizzes().map((q) => q.document_title))]);
  protected readonly multi = computed(() => this.quizzes().length > 1);
  protected readonly title = computed(() => {
    const docs = this.documents();
    return docs.length === 1 ? `${docs[0]}` : `${docs[0]} and ${docs.length - 1} more`;
  });
  protected readonly previous = computed(() => {
    const key = examKey(this.ids());
    return loadExamHistory().filter((r) => examKey(r.ids) === key).slice(0, 5);
  });

  // ---- setup ----
  /** Minutes allowed, or null for no limit. */
  protected readonly limit = signal<number | null>(null);
  protected readonly shuffle = signal(true);
  protected readonly limitOptions = computed(() => {
    const suggested = Math.max(5, this.all().length);
    return [...new Set([suggested, Math.round(suggested * 1.5), suggested * 2])].map((m) => ({ minutes: m, label: `${m} min` }));
  });

  // ---- exam ----
  private readonly order = signal<number[]>([]);
  protected readonly pos = signal(0);
  protected readonly answers = signal<(number | null)[]>([]);
  protected readonly flags = signal<ReadonlySet<number>>(new Set());
  protected readonly secondsLeft = signal<number | null>(null);
  protected readonly secondsUsed = signal(0);
  protected readonly submitting = signal(false);
  protected readonly submitError = signal<string | null>(null);
  protected readonly timeUp = signal(false);
  protected readonly announcement = signal('');

  protected readonly questions = computed<ExamQuestion[]>(() => {
    const all = this.all();
    return this.order().map((i) => all[i]);
  });
  protected readonly current = computed(() => this.questions()[this.pos()] ?? null);
  protected readonly answered = computed(() => this.answers().filter((a) => a !== null).length);
  protected readonly unanswered = computed(() => this.answers().length - this.answered());
  protected readonly isLast = computed(() => this.pos() === this.questions().length - 1);
  protected readonly low = computed(() => this.secondsLeft() !== null && this.secondsLeft()! <= 60);

  // ---- results ----
  protected readonly results = signal<ExamResult[] | null>(null);
  protected readonly reviewFilter = signal<ReviewFilter>('all');
  protected readonly score = computed(() => this.results()?.filter((r) => r.is_correct).length ?? 0);
  protected readonly total = computed(() => this.results()?.length ?? 0);
  protected readonly percent = computed(() => (this.total() ? Math.round((100 * this.score()) / this.total()) : 0));
  protected readonly grade = computed(() => {
    const p = this.percent();
    return p >= 90 ? { label: 'Outstanding', tone: 'high' } : p >= 70 ? { label: 'Pass', tone: 'high' } : p >= 50 ? { label: 'Borderline', tone: 'mid' } : { label: 'Needs work', tone: 'low' };
  });
  protected readonly counts = computed(() => {
    const results = this.results() ?? [];
    return {
      correct: results.filter((r) => r.is_correct).length,
      wrong: results.filter((r) => !r.is_correct && r.chosen !== null).length,
      skipped: results.filter((r) => r.chosen === null).length,
      flagged: results.filter((r) => r.flagged).length,
    };
  });
  /** How each document did, when the exam covered more than one. */
  protected readonly byDocument = computed(() => {
    const map = new Map<string, { title: string; right: number; total: number }>();
    for (const r of this.results() ?? []) {
      const row = map.get(r.documentTitle) ?? { title: r.documentTitle, right: 0, total: 0 };
      row.total++;
      if (r.is_correct) row.right++;
      map.set(r.documentTitle, row);
    }
    return [...map.values()].map((d) => ({ ...d, percent: Math.round((100 * d.right) / d.total) }));
  });
  protected readonly shown = computed(() => {
    const f = this.reviewFilter();
    const list = this.results() ?? [];
    return f === 'missed' ? list.filter((r) => !r.is_correct) : f === 'flagged' ? list.filter((r) => r.flagged) : list;
  });
  protected readonly perQuestion = computed(() => (this.total() ? Math.round(this.secondsUsed() / this.total()) : 0));

  protected readonly date = formatDate;
  protected readonly letter = (i: number) => LETTERS[i] ?? String(i + 1);
  /** 83 becomes "1:23". */
  protected readonly clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

  private timer: ReturnType<typeof setInterval> | null = null;
  private startedAt = 0;
  private deadline = 0;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stopTimer());
    this.load();
  }

  protected load(): void {
    const ids = this.ids();
    if (!ids.length) {
      this.state.set('missing');
      return;
    }
    this.state.set('loading');
    forkJoin(ids.map((id) => this.study.quiz(id))).subscribe({
      next: (quizzes) => {
        this.quizzes.set(quizzes);
        this.limit.set(Math.max(5, quizzes.reduce((n, q) => n + q.questions.length, 0)));
        this.state.set(this.all().length ? 'ready' : 'missing');
      },
      error: (err: HttpErrorResponse) => this.state.set(err.status === 404 ? 'missing' : 'error'),
    });
  }

  // ---- phases ----
  protected start(): void {
    const sequence = this.all().map((_, i) => i);
    if (!sequence.length) return;
    this.order.set(this.shuffle() ? shuffled(sequence) : sequence);
    this.answers.set(sequence.map(() => null));
    this.flags.set(new Set());
    this.pos.set(0);
    this.results.set(null);
    this.submitError.set(null);
    this.timeUp.set(false);
    this.secondsUsed.set(0);
    this.reviewFilter.set('all');
    this.startedAt = Date.now();
    this.stopTimer();
    const minutes = this.limit();
    if (minutes) {
      this.deadline = this.startedAt + minutes * 60_000;
      this.secondsLeft.set(minutes * 60);
    } else {
      this.secondsLeft.set(null);
    }
    this.timer = setInterval(() => this.tick(), 500);
    this.phase.set('exam');
    this.announcement.set(`Exam started. ${sequence.length} questions.`);
    this.focusQuestion();
  }

  protected backToSetup(): void {
    this.phase.set('setup');
  }

  private tick(): void {
    this.secondsUsed.set(Math.round((Date.now() - this.startedAt) / 1000));
    if (this.limit()) {
      const left = Math.max(0, Math.ceil((this.deadline - Date.now()) / 1000));
      if (left !== this.secondsLeft()) {
        this.secondsLeft.set(left);
        if (left === 60) this.announcement.set('One minute left.');
      }
      if (left === 0 && !this.submitting()) {
        this.timeUp.set(true);
        this.closeSubmitDialog();
        this.submit();
      }
    }
  }

  private stopTimer(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  // ---- answering ----
  protected choose(option: number): void {
    const q = this.current();
    if (!q || this.submitting()) return;
    this.answers.update((a) => a.map((v, i) => (i === q.index ? option : v)));
  }

  protected clear(): void {
    const q = this.current();
    if (!q) return;
    this.answers.update((a) => a.map((v, i) => (i === q.index ? null : v)));
  }

  protected toggleFlag(): void {
    const q = this.current();
    if (!q) return;
    this.flags.update((f) => {
      const next = new Set(f);
      if (!next.delete(q.index)) next.add(q.index);
      return next;
    });
  }

  protected go(to: number): void {
    this.pos.set(Math.min(Math.max(to, 0), this.questions().length - 1));
    this.focusQuestion();
  }

  protected answeredQuestion(q: ExamQuestion): boolean {
    return this.answers()[q.index] !== null;
  }

  // ---- submitting ----
  protected askToSubmit(): void {
    this.submitError.set(null);
    this.submitDialog().nativeElement.showModal();
  }

  protected closeSubmitDialog(): void {
    const dialog = this.submitDialog().nativeElement;
    if (dialog.open) dialog.close();
  }

  /** One attempt per generated quiz, sent together, then merged into a single result. */
  protected submit(): void {
    if (this.submitting() || !this.quizzes().length) return;
    this.submitting.set(true);
    this.submitError.set(null);
    this.secondsUsed.set(Math.round((Date.now() - this.startedAt) / 1000));
    const answers = this.answers();
    let offset = 0;
    const requests = this.quizzes().map((quiz) => {
      const slice = answers.slice(offset, offset + quiz.questions.length);
      offset += quiz.questions.length;
      return this.study.submitAttempt(quiz.id, slice);
    });
    forkJoin(requests).subscribe({
      next: (attempts) => {
        this.stopTimer();
        this.submitting.set(false);
        this.closeSubmitDialog();
        const flags = this.flags();
        let n = 0;
        const merged = attempts.flatMap((attempt, qi) =>
          attempt.results.map((r): ExamResult => {
            const index = n++;
            return { ...r, n: index + 1, flagged: flags.has(index), documentId: this.quizzes()[qi].document_id, documentTitle: this.quizzes()[qi].document_title };
          }),
        );
        this.results.set(merged);
        this.phase.set('results');
        saveExamRecord({
          ids: this.ids(),
          title: this.title(),
          documents: this.documents(),
          questions: merged.length,
          percent: this.percent(),
          score: this.score(),
          seconds: this.secondsUsed(),
          at: new Date().toISOString(),
        });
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

  /** A to E or 1 to 5 picks an option, arrows move between questions, F flags the question. */
  @HostListener('document:keydown', ['$event'])
  protected onKey(event: KeyboardEvent): void {
    const q = this.current();
    const target = event.target as HTMLElement | null;
    if (this.phase() !== 'exam' || !q || event.altKey || event.ctrlKey || event.metaKey || target?.closest('textarea, input[type="text"], input[type="number"], dialog[open]')) return;
    const key = event.key.toUpperCase();
    if (key === 'ARROWRIGHT' || key === 'ARROWLEFT') {
      // Radios use the arrows to change their own value, so leave those alone.
      if (!target?.matches('input[type="radio"]')) this.go(this.pos() + (key === 'ARROWRIGHT' ? 1 : -1));
    } else if (key === 'F') {
      this.toggleFlag();
    } else {
      const option = /^[1-9]$/.test(key) ? Number(key) - 1 : LETTERS.indexOf(key);
      if (option < 0 || option >= q.options.length) return;
      event.preventDefault();
      this.choose(option);
    }
  }

  private focusQuestion(): void {
    queueMicrotask(() => setTimeout(() => this.heading()?.nativeElement.focus({ preventScroll: true })));
  }
}
