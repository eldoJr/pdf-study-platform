import { Component, computed, effect, ElementRef, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { Icon } from '../shared/icon/icon';
import { available, Bank, Format, maxQuestions } from './bank';
import { examPath, ExamSettings, examTitle, settingsToParams } from './history';
import { AiOrb } from '../shared/ai-orb/ai-orb';

interface TypeRow {
  id: Format;
  label: string;
  hint: string;
}

const TYPES: TypeRow[] = [
  { id: 'mcq', label: 'Multiple choice', hint: 'Pick the right answer from four' },
  { id: 'tf', label: 'True or false', hint: 'Decide if a statement is right' },
  { id: 'written', label: 'Written', hint: 'Type the answer yourself' },
];

/**
 * The "Your test has been generated" modal. It also shows the generating step, so the user sees
 * one continuous flow: building, then customizing (questions, timer, question types), then go.
 */
@Component({
  selector: 'app-customize-dialog',
  imports: [AiOrb, Icon],
  templateUrl: './customize-dialog.html',
  styleUrl: './customize-dialog.scss',
})
export class CustomizeDialog {
  private readonly router = inject(Router);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dlg');

  readonly bank = input<Bank | null>(null);
  readonly phase = input<'generating' | 'ready' | 'error'>('generating');
  readonly error = input<string | null>(null);
  /** Settings to start from, for example the ones used last time. */
  readonly initial = input<ExamSettings | null>(null);
  /** Names of the materials being generated from, for the progress step. */
  readonly pending = input<string[]>([]);
  readonly retry = output<void>();

  protected readonly types = TYPES;
  protected readonly questions = signal(20);
  protected readonly minutes = signal(30);
  protected readonly formats = signal<ReadonlySet<Format>>(new Set(['mcq', 'tf']));

  protected readonly title = computed(() => examTitle(this.bank()?.titles ?? []));
  protected readonly max = computed(() => {
    const bank = this.bank();
    return bank ? maxQuestions(bank, [...this.formats()]) : 0;
  });
  protected readonly invalid = computed(() => {
    if (!this.formats().size) return 'Choose at least one question type.';
    if (!this.max()) return 'There are no questions of this type.';
    if (!Number.isInteger(this.questions()) || this.questions() < 1 || this.questions() > this.max()) return `Enter a number from 1 to ${this.max()}.`;
    if (!Number.isInteger(this.minutes()) || this.minutes() < 0 || this.minutes() > 600) return 'Enter a timer from 0 to 600 minutes.';
    return null;
  });

  constructor() {
    // When a bank arrives, start from sensible values: up to 20 questions, about a minute and a half each.
    effect(() => {
      const bank = this.bank();
      if (!bank) return;
      untracked(() => {
        const start = this.initial();
        const usable = (start?.formats ?? (['mcq', 'tf'] as Format[])).filter((f) => available(bank, f) > 0);
        this.formats.set(new Set(usable.length ? usable : TYPES.map((t) => t.id).filter((f) => available(bank, f) > 0)));
        const n = Math.max(1, Math.min(start?.questions ?? 20, this.max()));
        this.questions.set(n);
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

  protected onCancel(event: Event): void {
    if (this.phase() === 'generating') event.preventDefault();
  }

  protected count(format: Format): number {
    const bank = this.bank();
    return bank ? available(bank, format) : 0;
  }

  protected isOn(format: Format): boolean {
    return this.formats().has(format);
  }

  protected setType(format: Format, on: boolean): void {
    this.formats.update((f) => {
      const next = new Set(f);
      if (on) next.add(format);
      else next.delete(format);
      return next;
    });
    if (this.questions() > this.max() && this.max() > 0) this.questions.set(this.max());
  }

  protected num(event: Event): number {
    const v = (event.target as HTMLInputElement).value;
    return v === '' ? NaN : Number(v);
  }

  private settings(): ExamSettings {
    return { questions: this.questions(), minutes: this.minutes(), formats: TYPES.map((t) => t.id).filter((f) => this.isOn(f)) };
  }

  protected take(): void {
    const bank = this.bank();
    if (!bank || this.invalid()) return;
    this.close();
    // A new navigation to the same test page restarts it with the new settings.
    void this.router.navigate(examPath(bank.source, bank.ids), { queryParams: { ...settingsToParams(this.settings()), r: Date.now() } });
  }

  protected viewBank(): void {
    const bank = this.bank();
    if (!bank) return;
    this.close();
    void this.router.navigate([...examPath(bank.source, bank.ids), 'bank']);
  }
}
