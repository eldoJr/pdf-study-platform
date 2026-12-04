import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/**
 * A thin segmented progress bar for multi-step flows, with the text "Step 2 of 6" beside it.
 * Screen readers get the same information as a list, with each step marked done, current or next.
 */
@Component({
  selector: 'app-step-progress',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './step-progress.html',
  styleUrl: './step-progress.scss',
})
export class StepProgress {
  /** 1-based number of the current step. Use total + 1 for "everything done". */
  readonly current = input.required<number>();
  readonly total = input.required<number>();
  /** Optional short name for each step, used by screen readers. */
  readonly labels = input<string[]>([]);

  protected readonly steps = computed(() =>
    Array.from({ length: this.total() }, (_, i) => {
      const n = i + 1;
      const state = n < this.current() ? 'done' : n === this.current() ? 'current' : 'next';
      return { n, state, label: this.labels()[i] ?? `Step ${n}` };
    }),
  );
  protected readonly shown = computed(() => Math.min(this.current(), this.total()));
}
