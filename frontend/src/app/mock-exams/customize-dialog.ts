import { Component, computed, effect, ElementRef, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { Icon } from '../shared/icon/icon';
import { QuizDetail } from '../study/models';
import { examKey, ExamSettings, examTitle, settingsToParams } from './history';

/**
 * The "Your test has been generated" modal. It also shows the generating step, so the user sees
 * one continuous flow: building, then customizing (questions, timer, question types), then go.
 */
@Component({
  selector: 'app-customize-dialog',
  imports: [Icon],
  templateUrl: './customize-dialog.html',
  styleUrl: './customize-dialog.scss',
})
export class CustomizeDialog {
  private readonly router = inject(Router);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dlg');

  /** The question bank: one generated quiz per document. Empty while generating. */
  readonly bank = input<QuizDetail[]>([]);
  readonly phase = input<'generating' | 'ready' | 'error'>('generating');
  readonly error = input<string | null>(null);
  /** Settings to start from, for example the ones used last time. */
  readonly initial = input<ExamSettings | null>(null);
  /** Documents being generated from, for the progress step. */
  readonly pending = input<string[]>([]);
  readonly retry = output<void>();
  readonly closed = output<void>();

  protected readonly questions = signal(20);
  protected readonly minutes = signal(30);
  protected readonly mcq = signal(true);
  protected readonly tf = signal(true);

  protected readonly title = computed(() => examTitle(this.bank().map((q) => q.document_title)));
  protected readonly countMcq = computed(() => this.bank().reduce((n, q) => n + q.questions.filter((x) => x.kind === 'mcq').length, 0));
  protected readonly countTf = computed(() => this.bank().reduce((n, q) => n + q.questions.filter((x) => x.kind === 'tf').length, 0));
  protected readonly max = computed(() => (this.mcq() ? this.countMcq() : 0) + (this.tf() ? this.countTf() : 0));
  protected readonly invalid = computed(() => {
    if (!this.mcq() && !this.tf()) return 'Choose at least one question type.';
    if (!this.max()) return 'There are no questions of this type.';
    if (!Number.isInteger(this.questions()) || this.questions() < 1 || this.questions() > this.max()) return `Enter a number from 1 to ${this.max()}.`;
    if (!Number.isInteger(this.minutes()) || this.minutes() < 0 || this.minutes() > 600) return 'Enter a timer from 0 to 600 minutes.';
    return null;
  });

  constructor() {
    // When a bank arrives, start from sensible values: everything, about one and a half minutes a question.
    effect(() => {
      const bank = this.bank();
      if (!bank.length) return;
      untracked(() => {
        const start = this.initial();
        this.mcq.set(start?.mcq ?? true);
        this.tf.set(start?.tf ?? true);
        const n = Math.min(start?.questions ?? Math.min(20, this.max()), this.max());
        this.questions.set(Math.max(1, n));
        this.minutes.set(start?.minutes ?? Math.max(5, Math.round(n * 1.5)));
      });
    });
  }

  open(): void {
    const el = this.dialog().nativeElement;
    if (!el.open) el.showModal();
  }

  close(): void {
    const el = this.dialog().nativeElement;
    if (el.open) el.close();
  }

  protected onClose(): void {
    this.closed.emit();
  }

  protected onCancel(event: Event): void {
    if (this.phase() === 'generating') event.preventDefault();
  }

  protected setType(kind: 'mcq' | 'tf', on: boolean): void {
    (kind === 'mcq' ? this.mcq : this.tf).set(on);
    if (this.questions() > this.max() && this.max() > 0) this.questions.set(this.max());
  }

  protected num(event: Event): number {
    const v = (event.target as HTMLInputElement).value;
    return v === '' ? NaN : Number(v);
  }

  protected take(): void {
    if (this.invalid()) return;
    const ids = this.bank().map((q) => q.id);
    this.close();
    const settings: ExamSettings = { questions: this.questions(), minutes: this.minutes(), mcq: this.mcq(), tf: this.tf() };
    void this.router.navigate(['/mock-exams', examKey(ids)], { queryParams: settingsToParams(settings) });
  }

  protected viewBank(): void {
    const ids = this.bank().map((q) => q.id);
    this.close();
    void this.router.navigate(['/mock-exams', examKey(ids), 'bank']);
  }
}
