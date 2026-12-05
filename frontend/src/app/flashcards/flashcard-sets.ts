import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, OnInit, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ConfirmDialog } from '../shared/confirm-dialog/confirm-dialog';
import { formatDate } from '../shared/format';
import { Icon } from '../shared/icon/icon';
import { GenerateDialog } from '../study/generate-dialog';
import { FlashcardSet, pageRangeLabel } from '../study/models';
import { StudyService } from '../study/study.service';

type Filter = 'all' | 'learning' | 'learned';
type Sort = 'recent' | 'name' | 'progress';

@Component({
  selector: 'app-flashcard-sets',
  imports: [RouterLink, Icon, GenerateDialog, ConfirmDialog],
  templateUrl: './flashcard-sets.html',
  styleUrl: './flashcard-sets.scss',
})
export class FlashcardSets implements OnInit {
  private readonly study = inject(StudyService);
  private readonly generate = viewChild.required(GenerateDialog);
  private readonly confirm = viewChild.required(ConfirmDialog);

  protected readonly items = signal<FlashcardSet[]>([]);
  protected readonly state = signal<'loading' | 'ready' | 'error'>('loading');
  protected readonly pending = signal<FlashcardSet | null>(null);
  protected readonly deleting = signal(false);
  protected readonly deleteError = signal<string | null>(null);
  protected readonly filter = signal<Filter>('all');
  protected readonly sort = signal<Sort>('recent');
  protected readonly counts = computed(() => {
    const learned = this.items().filter((s) => this.isLearned(s)).length;
    return { all: this.items().length, learned, learning: this.items().length - learned };
  });
  protected readonly filters = computed<{ id: Filter; label: string; count: number }[]>(() => [
    { id: 'all', label: 'All', count: this.counts().all },
    { id: 'learning', label: 'In progress', count: this.counts().learning },
    { id: 'learned', label: 'Learned', count: this.counts().learned },
  ]);
  protected readonly visible = computed(() => {
    const filter = this.filter();
    const list = this.items().filter((s) => filter === 'all' || (filter === 'learned') === this.isLearned(s));
    const by: Record<Sort, (a: FlashcardSet, b: FlashcardSet) => number> = {
      recent: (a, b) => b.created_at.localeCompare(a.created_at),
      name: (a, b) => a.title.localeCompare(b.title),
      progress: (a, b) => this.percent(b) - this.percent(a),
    };
    return [...list].sort(by[this.sort()]);
  });
  protected readonly date = formatDate;
  protected readonly range = pageRangeLabel;

  ngOnInit(): void {
    this.load();
  }

  protected load(): void {
    this.state.set('loading');
    this.study.flashcardSets().subscribe({
      next: (items) => {
        this.items.set(items);
        this.state.set('ready');
      },
      error: () => this.state.set('error'),
    });
  }

  create(): void {
    this.generate().open('flashcards');
  }

  protected isLearned(set: FlashcardSet): boolean {
    return set.total > 0 && set.known === set.total;
  }
  protected cta(set: FlashcardSet): string {
    return this.isLearned(set) ? 'Review again' : set.known > 0 ? 'Continue' : 'Start studying';
  }
  protected percent(set: FlashcardSet): number {
    return set.total ? Math.round((100 * set.known) / set.total) : 0;
  }

  protected askToDelete(set: FlashcardSet): void {
    this.pending.set(set);
    this.deleteError.set(null);
    this.confirm().open();
  }

  protected delete(): void {
    const set = this.pending();
    if (!set) return;
    this.deleting.set(true);
    this.study.deleteFlashcardSet(set.id).subscribe({
      next: () => {
        this.deleting.set(false);
        this.items.update((list) => list.filter((s) => s.id !== set.id));
        this.confirm().close();
      },
      error: (err: HttpErrorResponse) => {
        this.deleting.set(false);
        this.deleteError.set(typeof err.error?.detail === 'string' ? err.error.detail : 'We could not delete this set. Please try again.');
      },
    });
  }
}
