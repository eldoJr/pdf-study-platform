import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { ConfirmDialog } from '../shared/confirm-dialog/confirm-dialog';
import { formatDate } from '../shared/format';
import { Icon } from '../shared/icon/icon';
import { pageRangeLabel, Summary } from '../study/models';
import { StudyService } from '../study/study.service';

@Component({
  selector: 'app-summary-view',
  imports: [RouterLink, Icon, ConfirmDialog],
  templateUrl: './summary-view.html',
  styleUrl: './summary-view.scss',
})
export class SummaryView {
  private readonly study = inject(StudyService);
  private readonly router = inject(Router);
  private readonly confirm = viewChild.required(ConfirmDialog);

  private readonly id = toSignal(inject(ActivatedRoute).paramMap.pipe(map((p) => Number(p.get('id')))), { initialValue: NaN });

  protected readonly summary = signal<Summary | null>(null);
  protected readonly state = signal<'loading' | 'ready' | 'missing' | 'error'>('loading');
  protected readonly copied = signal(false);
  protected readonly deleting = signal(false);
  protected readonly deleteError = signal<string | null>(null);
  protected readonly date = formatDate;
  protected readonly range = pageRangeLabel;
  protected readonly pointCount = computed(() => this.summary()?.content.sections.reduce((n, s) => n + s.points.length, 0) ?? 0);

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
    this.study.summary(id).subscribe({
      next: (s) => {
        this.summary.set(s);
        this.state.set('ready');
      },
      error: (err: HttpErrorResponse) => this.state.set(err.status === 404 ? 'missing' : 'error'),
    });
  }

  /** Plain text version for pasting into notes. */
  protected async copy(): Promise<void> {
    const s = this.summary();
    if (!s) return;
    const c = s.content;
    const lines = [s.title, '', c.overview];
    for (const section of c.sections) {
      lines.push('', section.heading, ...section.points.map((p) => `- ${p}`));
    }
    if (c.key_terms.length) lines.push('', 'Key terms', ...c.key_terms.map((t) => `${t.term}: ${t.definition}`));
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2500);
    } catch {
      this.copied.set(false); // clipboard blocked: nothing to confirm
    }
  }

  protected askToDelete(): void {
    this.deleteError.set(null);
    this.confirm().open();
  }

  protected delete(): void {
    const s = this.summary();
    if (!s) return;
    this.deleting.set(true);
    this.study.deleteSummary(s.id).subscribe({
      next: () => {
        this.deleting.set(false);
        this.confirm().close();
        void this.router.navigate(['/summaries']);
      },
      error: () => {
        this.deleting.set(false);
        this.deleteError.set('We could not delete this summary. Please try again.');
      },
    });
  }
}
