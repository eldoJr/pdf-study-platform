import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, OnInit, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ConfirmDialog } from '../shared/confirm-dialog/confirm-dialog';
import { formatDate } from '../shared/format';
import { Icon } from '../shared/icon/icon';
import { GenerateDialog } from '../study/generate-dialog';
import { pageRangeLabel, SummaryItem } from '../study/models';
import { StudyService } from '../study/study.service';
import { AiOrb } from '../shared/ai-orb/ai-orb';

@Component({
  selector: 'app-summaries',
  imports: [AiOrb, RouterLink, Icon, GenerateDialog, ConfirmDialog],
  templateUrl: './summaries.html',
  styleUrl: './summaries.scss',
})
export class Summaries implements OnInit {
  private readonly study = inject(StudyService);
  private readonly generate = viewChild.required(GenerateDialog);
  private readonly confirm = viewChild.required(ConfirmDialog);

  protected readonly items = signal<SummaryItem[]>([]);
  protected readonly state = signal<'loading' | 'ready' | 'error'>('loading');
  protected readonly pending = signal<SummaryItem | null>(null);
  protected readonly deleting = signal(false);
  protected readonly deleteError = signal<string | null>(null);
  protected readonly date = formatDate;
  protected readonly range = pageRangeLabel;

  ngOnInit(): void {
    this.load();
  }

  protected load(): void {
    this.state.set('loading');
    this.study.summaries().subscribe({
      next: (items) => {
        this.items.set(items);
        this.state.set('ready');
      },
      error: () => this.state.set('error'),
    });
  }

  create(): void {
    this.generate().open('summary');
  }

  protected askToDelete(item: SummaryItem): void {
    this.pending.set(item);
    this.deleteError.set(null);
    this.confirm().open();
  }

  protected delete(): void {
    const item = this.pending();
    if (!item) return;
    this.deleting.set(true);
    this.study.deleteSummary(item.id).subscribe({
      next: () => {
        this.deleting.set(false);
        this.items.update((list) => list.filter((s) => s.id !== item.id));
        this.confirm().close();
      },
      error: (err: HttpErrorResponse) => {
        this.deleting.set(false);
        this.deleteError.set(typeof err.error?.detail === 'string' ? err.error.detail : 'We could not delete this summary. Please try again.');
      },
    });
  }
}
