import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../auth/auth.service';
import { DocumentRow } from '../documents/document-row';
import { DocumentsService } from '../documents/documents.service';
import { Uploader } from '../documents/uploader';
import { formatBytes } from '../shared/format';
import { Icon, IconName } from '../shared/icon/icon';
import { Overview } from '../study/models';
import { StudyService } from '../study/study.service';

@Component({
  selector: 'app-dashboard',
  imports: [RouterLink, DocumentRow, Uploader, Icon],
  templateUrl: './dashboard.html',
  styleUrl: './dashboard.scss',
})
export class Dashboard implements OnInit {
  protected readonly docs = inject(DocumentsService);
  private readonly auth = inject(AuthService);
  private readonly study = inject(StudyService);

  protected readonly overview = signal<Overview | null>(null);

  /** The three study tools, each with a line about where you are with it. */
  protected readonly tools = computed<{ icon: IconName; label: string; path: string; line: string; cta: string }[]>(() => {
    const o = this.overview();
    return [
      {
        icon: 'layers',
        label: 'Flashcards',
        path: '/flashcards',
        line: !o ? ' ' : o.flashcards_total ? `${o.flashcards_known} of ${o.flashcards_total} cards known` : 'No flashcards yet',
        cta: o?.flashcard_sets ? 'Keep studying' : 'Create flashcards',
      },
      {
        icon: 'file',
        label: 'Summaries',
        path: '/summaries',
        line: !o ? ' ' : o.summaries ? `${o.summaries} ${o.summaries === 1 ? 'summary' : 'summaries'}` : 'No summaries yet',
        cta: o?.summaries ? 'Open summaries' : 'Create a summary',
      },
      {
        icon: 'quiz',
        label: 'Quizzes',
        path: '/quizzes',
        line: !o ? ' ' : o.average_quiz_percent !== null ? `Average score ${o.average_quiz_percent}%` : o.quizzes ? 'Not taken yet' : 'No quizzes yet',
        cta: o?.quizzes ? 'Take a quiz' : 'Create a quiz',
      },
    ];
  });

  protected readonly firstName = computed(() => this.auth.user()?.name.trim().split(/\s+/)[0] ?? '');
  protected readonly recent = computed(() => this.docs.documents().slice(0, 4));
  protected readonly greeting = this.greetingForNow();

  protected readonly stats = computed<{ icon: IconName; label: string; value: string }[]>(() => [
    { icon: 'folder', label: 'Documents', value: String(this.docs.count()) },
    { icon: 'file', label: 'Pages', value: this.docs.totalPages().toLocaleString() },
    { icon: 'chart', label: 'Storage used', value: formatBytes(this.docs.totalBytes()) },
  ]);

  ngOnInit(): void {
    this.docs.load();
    this.study.overview().subscribe({ next: (o) => this.overview.set(o), error: () => this.overview.set(null) });
  }

  private greetingForNow(): string {
    const hour = new Date().getHours();
    return hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  }
}
