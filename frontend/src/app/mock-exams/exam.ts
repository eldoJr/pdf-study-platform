import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, DestroyRef, ElementRef, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { forkJoin, map, Observable, of, skip } from 'rxjs';
import { Icon } from '../shared/icon/icon';
import { Attempt } from '../study/models';
import { StudyService } from '../study/study.service';
import { Bank, bankFromQuizzes, bankFromSets, buildTest, gradeWritten, Source, TestQuestion, TestResult } from './bank';
import { CustomizeDialog } from './customize-dialog';
import { ExamSettings, examTitle, settingsFromParams } from './history';
import { AiOrb } from '../shared/ai-orb/ai-orb';

type Phase = 'test' | 'results';
type ReviewFilter = 'all' | 'missed';
type Answer = number | string;

export const WRITTEN_MAX = 200;

/**
 * Takes a practice test (all questions on one scrolling page with a question list beside it),
 * or, at /bank, lists the whole question bank.
 */
@Component({
  selector: 'app-exam',
  imports: [AiOrb, RouterLink, Icon, CustomizeDialog],
  templateUrl: './exam.html',
  styleUrl: './exam.scss',
})
export class Exam {
  private readonly study = inject(StudyService);
  private readonly route = inject(ActivatedRoute);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly submitDialog = viewChild.required<ElementRef<HTMLDialogElement>>('submitDlg');
  private readonly customize = viewChild(CustomizeDialog);

  protected readonly mode: 'test' | 'bank' = this.route.snapshot.data['mode'] === 'bank' ? 'bank' : 'test';
  protected readonly source: Source = this.route.snapshot.data['source'] === 'sets' ? 'sets' : 'docs';
  private readonly ids = (this.route.snapshot.paramMap.get('ids') ?? '')
    .split(',')
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0);
  protected readonly writtenMax = WRITTEN_MAX;

  protected readonly bank = signal<Bank | null>(null);
  protected readonly state = signal<'loading' | 'ready' | 'missing' | 'error'>('loading');
  protected readonly phase = signal<Phase>('test');
  protected readonly settings = signal<ExamSettings>({ questions: 20, minutes: 0, formats: ['mcq'] });
  protected readonly title = computed(() => examTitle(this.bank()?.titles ?? []));
  protected readonly multi = computed(() => (this.bank()?.titles.length ?? 0) > 1);
  /** Bank items grouped by where they came from, for the question bank view. */
  protected readonly groups = computed(() => {
    const groups = new Map<string, Bank['items']>();
    for (const item of this.bank()?.items ?? []) groups.set(item.sourceTitle, [...(groups.get(item.sourceTitle) ?? []), item]);
    return [...groups.entries()].map(([title, items]) => ({ title, items }));
  });

  // ---- test ----
  protected readonly questions = signal<TestQuestion[]>([]);
  protected readonly answers = signal<Record<string, Answer>>({});
  protected readonly active = signal(0);
  protected readonly secondsLeft = signal<number | null>(null);
  protected readonly secondsUsed = signal(0);
  protected readonly submitting = signal(false);
  protected readonly submitError = signal<string | null>(null);
  protected readonly timeUp = signal(false);
  protected readonly announcement = signal('');
  protected readonly answered = computed(() => this.questions().filter((q) => this.isAnswered(q)).length);
  protected readonly unanswered = computed(() => this.questions().length - this.answered());
  protected readonly low = computed(() => this.secondsLeft() !== null && this.secondsLeft()! <= 60);

  // ---- results ----
  protected readonly results = signal<TestResult[]>([]);
  protected readonly reviewFilter = signal<ReviewFilter>('all');
  /** The saved record on the server, once the result has been stored. */
  private recordId: number | null = null;
  /** A score correction made while the first save was still running. */
  private resave = false;
  protected readonly saveState = signal<'idle' | 'saving' | 'saved' | 'failed'>('idle');
  protected readonly score = computed(() => this.results().filter((r) => r.isCorrect).length);
  protected readonly percent = computed(() => (this.results().length ? Math.round((100 * this.score()) / this.results().length) : 0));
  protected readonly grade = computed(() => {
    const p = this.percent();
    return p >= 90 ? 'Outstanding' : p >= 70 ? 'Well done' : p >= 50 ? 'Getting there' : 'Keep practising';
  });
  protected readonly counts = computed(() => ({
    correct: this.score(),
    wrong: this.results().filter((r) => !r.isCorrect && (r.chosen !== null || !!r.written)).length,
    skipped: this.results().filter((r) => r.chosen === null && !r.written).length,
  }));
  protected readonly bySource = computed(() => {
    const rows = new Map<string, { title: string; right: number; total: number }>();
    for (const r of this.results()) {
      const row = rows.get(r.sourceTitle) ?? { title: r.sourceTitle, right: 0, total: 0 };
      row.total++;
      if (r.isCorrect) row.right++;
      rows.set(r.sourceTitle, row);
    }
    return [...rows.values()].map((d) => ({ ...d, percent: Math.round((100 * d.right) / d.total) }));
  });
  protected readonly shown = computed(() => (this.reviewFilter() === 'missed' ? this.results().filter((r) => !r.isCorrect) : this.results()));

  /** 83 becomes "1:23". */
  protected readonly clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

  private timer: ReturnType<typeof setInterval> | null = null;
  private spy?: IntersectionObserver;
  private startedAt = 0;
  private deadline = 0;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.stopTimer();
      this.spy?.disconnect();
    });
    this.load();
    // New settings from the customize modal arrive as new query params on the same page.
    this.route.queryParamMap.pipe(skip(1), takeUntilDestroyed()).subscribe((p) => {
      if (this.mode === 'test' && this.bank()) this.start(settingsFromParams(p));
    });
  }

  protected load(): void {
    if (!this.ids.length) {
      this.state.set('missing');
      return;
    }
    this.state.set('loading');
    const request: Observable<Bank> =
      this.source === 'sets'
        ? forkJoin(this.ids.map((id) => this.study.flashcardSet(id))).pipe(map(bankFromSets))
        : forkJoin(this.ids.map((id) => this.study.quiz(id))).pipe(map(bankFromQuizzes));
    request.subscribe({
      next: (bank) => {
        this.bank.set(bank);
        if (!bank.items.length) {
          this.state.set('missing');
          return;
        }
        this.state.set('ready');
        if (this.mode === 'test') this.start(settingsFromParams(this.route.snapshot.queryParamMap));
      },
      error: (err: HttpErrorResponse) => this.state.set(err.status === 404 ? 'missing' : 'error'),
    });
  }

  /** Draw the questions for this sitting and start the clock. */
  protected start(settings: ExamSettings): void {
    const bank = this.bank();
    if (!bank) return;
    let picked = buildTest(bank, settings.formats, settings.questions);
    if (!picked.length) picked = buildTest(bank, ['mcq', 'tf', 'written'], settings.questions);
    this.settings.set({ ...settings, questions: picked.length });
    this.questions.set(picked);
    this.answers.set({});
    this.results.set([]);
    this.reviewFilter.set('all');
    this.submitError.set(null);
    this.timeUp.set(false);
    this.active.set(0);
    this.phase.set('test');
    this.stopTimer();
    this.startedAt = Date.now();
    this.secondsUsed.set(0);
    if (settings.minutes > 0) {
      this.deadline = this.startedAt + settings.minutes * 60_000;
      this.secondsLeft.set(settings.minutes * 60);
    } else {
      this.secondsLeft.set(null);
    }
    this.timer = setInterval(() => this.tick(), 500);
    this.announcement.set(`Test started. ${picked.length} questions.`);
    setTimeout(() => this.watch());
    window.scrollTo({ top: 0 });
  }

  protected retake(): void {
    this.start(this.settings());
  }

  protected openCustomize(): void {
    this.customize()?.open();
  }

  private tick(): void {
    this.secondsUsed.set(Math.round((Date.now() - this.startedAt) / 1000));
    if (this.secondsLeft() === null) return;
    const left = Math.max(0, Math.ceil((this.deadline - Date.now()) / 1000));
    if (left !== this.secondsLeft()) {
      this.secondsLeft.set(left);
      if (left === 60) this.announcement.set('One minute left.');
    }
    if (left === 0 && !this.submitting() && this.phase() === 'test') {
      this.timeUp.set(true);
      this.closeSubmit();
      this.submit();
    }
  }

  private stopTimer(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  // ---- answering ----
  protected choose(q: TestQuestion, option: number): void {
    if (!this.submitting()) this.answers.update((a) => ({ ...a, [q.key]: option }));
  }

  protected write(q: TestQuestion, event: Event): void {
    const text = (event.target as HTMLTextAreaElement).value.slice(0, WRITTEN_MAX);
    this.answers.update((a) => ({ ...a, [q.key]: text }));
  }

  protected clear(q: TestQuestion): void {
    this.answers.update((a) => {
      const next = { ...a };
      delete next[q.key];
      return next;
    });
  }

  protected isAnswered(q: TestQuestion): boolean {
    const a = this.answers()[q.key];
    return typeof a === 'number' || (typeof a === 'string' && a.trim().length > 0);
  }

  protected chosenOf(q: TestQuestion): number | null {
    const a = this.answers()[q.key];
    return typeof a === 'number' ? a : null;
  }

  protected textOf(q: TestQuestion): string {
    const a = this.answers()[q.key];
    return typeof a === 'string' ? a : '';
  }

  /** "A(n) ___ is …" prompts keep their blanks, drawn as a line. */
  protected parts(prompt: string): { text: string; blank: boolean }[] {
    return prompt.split(/(_{2,})/).filter(Boolean).map((text) => ({ text, blank: /^_{2,}$/.test(text) }));
  }

  /** Jump to a question from the list. Focus moves to it so keyboard users land there too. */
  protected goTo(i: number): void {
    const el = this.host.nativeElement.querySelector<HTMLElement>(`#tq-${i}`);
    if (!el) return;
    this.active.set(i);
    el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    el.focus({ preventScroll: true });
  }

  /** Highlights the question being read in the question list. */
  private watch(): void {
    this.spy?.disconnect();
    this.spy = new IntersectionObserver(
      (entries) => {
        const top = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (top) this.active.set(Number((top.target as HTMLElement).dataset['i']));
      },
      { rootMargin: '-20% 0px -60% 0px' },
    );
    this.host.nativeElement.querySelectorAll('[data-i]').forEach((el) => this.spy!.observe(el));
  }

  // ---- submitting ----
  protected askToSubmit(): void {
    this.submitError.set(null);
    this.submitDialog().nativeElement.showModal();
  }

  protected closeSubmit(): void {
    const el = this.submitDialog().nativeElement;
    if (el.open) el.close();
  }

  protected submit(): void {
    if (this.submitting()) return;
    this.submitting.set(true);
    this.submitError.set(null);
    this.secondsUsed.set(Math.round((Date.now() - this.startedAt) / 1000));
    this.grade$().subscribe({
      next: (results) => {
        this.stopTimer();
        this.spy?.disconnect();
        this.submitting.set(false);
        this.closeSubmit();
        this.results.set(results);
        this.phase.set('results');
        this.recordId = null;
        this.resave = false;
        this.save();
        window.scrollTo({ top: 0 });
      },
      error: (err: HttpErrorResponse) => {
        this.submitting.set(false);
        this.submitError.set(typeof err.error?.detail === 'string' ? err.error.detail : 'We could not submit your answers. Your choices are kept, so try again.');
      },
    });
  }

  /**
   * Flashcard tests are graded here. Document tests send one attempt per quiz to the server;
   * written answers go as blank there and are checked here against the correct option.
   */
  private grade$(): Observable<TestResult[]> {
    const picked = this.questions();
    const answers = this.answers();
    const base = (q: TestQuestion, n: number): TestResult => {
      const a = answers[q.key];
      return {
        n,
        key: q.key,
        format: q.format,
        prompt: q.prompt,
        options: q.options,
        chosen: typeof a === 'number' ? a : null,
        correct: q.correctIndex,
        written: typeof a === 'string' && a.trim() ? a.trim() : null,
        answer: q.answer,
        isCorrect: false,
        overridden: false,
        explanation: '',
        page: q.item.card?.page ?? null,
        documentId: q.item.card?.documentId ?? q.item.quiz?.documentId ?? null,
        sourceTitle: q.item.sourceTitle,
      };
    };

    if (this.source === 'sets') {
      return of(
        picked.map((q, i) => {
          const r = base(q, i + 1);
          r.isCorrect = q.format === 'written' ? gradeWritten(r.written, q.answer ?? '') : r.chosen !== null && r.chosen === q.correctIndex;
          return r;
        }),
      );
    }

    const bank = this.bank()!;
    const quizIds = [...new Set(picked.map((q) => q.item.quiz!.quizId))];
    const byQuiz = new Map(picked.map((q) => [q.item.quiz!.quizId + '-' + q.item.quiz!.questionId, q]));
    return forkJoin(
      quizIds.map((quizId) => {
        const questions = bank.items.filter((i) => i.quiz?.quizId === quizId);
        const sent = questions.map((i) => {
          const q = byQuiz.get(quizId + '-' + i.quiz!.questionId);
          const a = q ? answers[q.key] : undefined;
          return q && q.format !== 'written' && typeof a === 'number' ? a : null;
        });
        return this.study.submitAttempt(quizId, sent).pipe(map((attempt: Attempt) => ({ quizId, attempt })));
      }),
    ).pipe(
      map((graded) => {
        const server = new Map<string, Attempt['results'][number]>();
        for (const { quizId, attempt } of graded) for (const r of attempt.results) server.set(quizId + '-' + r.question_id, r);
        return picked.map((q, i) => {
          const r = base(q, i + 1);
          const s = server.get(q.item.quiz!.quizId + '-' + q.item.quiz!.questionId);
          if (!s) return r;
          r.correct = s.correct;
          r.options = s.options;
          r.explanation = s.explanation;
          r.page = s.page;
          if (q.format === 'written') {
            r.answer = s.options[s.correct] ?? '';
            r.options = [];
            r.isCorrect = gradeWritten(r.written, r.answer);
          } else {
            r.isCorrect = s.is_correct;
          }
          return r;
        });
      }),
    );
  }

  /** Written answers are checked leniently; the student can correct the check after review. */
  protected override(r: TestResult): void {
    this.results.update((list) => list.map((x) => (x.key === r.key ? { ...x, isCorrect: !x.isCorrect, overridden: !x.overridden } : x)));
    this.save();
  }

  /** Store the result: the first time as a new record, later (after an override) as a corrected score. */
  protected save(): void {
    const bank = this.bank();
    if (!bank || !this.results().length) return;
    // The first save is still on its way: send the corrected score once it has an id.
    if (this.recordId === null && this.saveState() === 'saving') {
      this.resave = true;
      return;
    }
    this.saveState.set('saving');
    const done = { next: () => this.saveState.set('saved'), error: () => this.saveState.set('failed') };
    if (this.recordId !== null) {
      this.study.updatePracticeTestScore(this.recordId, this.score()).subscribe(done);
      return;
    }
    this.study
      .savePracticeTest({
        source: bank.source,
        ids: bank.ids,
        title: this.title(),
        titles: bank.titles,
        settings: this.settings(),
        questions: this.results().length,
        score: this.score(),
        seconds: Math.min(this.secondsUsed(), 24 * 60 * 60),
      })
      .subscribe({
        next: (saved) => {
          this.recordId = saved.id;
          this.saveState.set('saved');
          if (this.resave) {
            this.resave = false;
            this.save();
          }
        },
        error: () => this.saveState.set('failed'),
      });
  }

}
