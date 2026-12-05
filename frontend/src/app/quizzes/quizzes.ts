import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, OnInit, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ConfirmDialog } from '../shared/confirm-dialog/confirm-dialog';
import { formatDate } from '../shared/format';
import { Icon } from '../shared/icon/icon';
import { GenerateDialog } from '../study/generate-dialog';
import { pageRangeLabel, Quiz } from '../study/models';
import { StudyService } from '../study/study.service';
import { AiOrb } from '../shared/ai-orb/ai-orb';

@Component({
  selector: 'app-quizzes',
  imports: [AiOrb, RouterLink, Icon, GenerateDialog, ConfirmDialog],
  templateUrl: './quizzes.html',
  styleUrl: './quizzes.scss',
})
export class Quizzes implements OnInit {
  private readonly study = inject(StudyService);
  private readonly generate = viewChild.required(GenerateDialog);
  private readonly confirm = viewChild.required(ConfirmDialog);

  protected readonly items = signal<Quiz[]>([]);
  protected readonly state = signal<'loading' | 'ready' | 'error'>('loading');
  protected readonly pending = signal<Quiz | null>(null);
  protected readonly deleting = signal(false);
  protected readonly deleteError = signal<string | null>(null);
  protected readonly date = formatDate;
  protected readonly range = pageRangeLabel;

  ngOnInit(): void {
    this.load();
  }

  protected load(): void {
    this.state.set('loading');
    this.study.quizzes().subscribe({
      next: (items) => {
        this.items.set(items);
        this.state.set('ready');
      },
      error: () => this.state.set('error'),
    });
  }

  create(): void {
    this.generate().open('quiz');
  }

  protected askToDelete(quiz: Quiz): void {
    this.pending.set(quiz);
    this.deleteError.set(null);
    this.confirm().open();
  }

  protected delete(): void {
    const quiz = this.pending();
    if (!quiz) return;
    this.deleting.set(true);
    this.study.deleteQuiz(quiz.id).subscribe({
      next: () => {
        this.deleting.set(false);
        this.items.update((list) => list.filter((q) => q.id !== quiz.id));
        this.confirm().close();
      },
      error: (err: HttpErrorResponse) => {
        this.deleting.set(false);
        this.deleteError.set(typeof err.error?.detail === 'string' ? err.error.detail : 'We could not delete this quiz. Please try again.');
      },
    });
  }
}
