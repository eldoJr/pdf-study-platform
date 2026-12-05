import { Component, computed, ElementRef, inject, OnInit, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../auth/auth.service';
import { DocumentRow } from '../documents/document-row';
import { DocumentsService } from '../documents/documents.service';
import { Uploader } from '../documents/uploader';
import { formatBytes } from '../shared/format';
import { Icon, IconName } from '../shared/icon/icon';
import { FlashcardSet, Overview } from '../study/models';
import { StudyService } from '../study/study.service';

interface ToolCard {
  icon: IconName;
  label: string;
  tab: string;
  line: string;
  /** 0 to 100, or null when there is nothing to measure yet. */
  progress: number | null;
  cta: string;
}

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
  protected readonly sets = signal<FlashcardSet[]>([]);
  private readonly track = viewChild<ElementRef<HTMLElement>>('track');
  protected readonly atStart = signal(true);
  protected readonly atEnd = signal(true);

  /** The three study tools, each with a line about where you are with it. */
  protected readonly tools = computed<ToolCard[]>(() => {
    const o = this.overview();
    return [
      {
        icon: 'cards',
        label: 'Flashcards',
        tab: 'flashcards',
        line: !o ? ' ' : o.flashcards_total ? `${o.flashcards_known} of ${o.flashcards_total} cards known` : 'No flashcards yet',
        progress: o && o.flashcards_total ? Math.round((o.flashcards_known / o.flashcards_total) * 100) : null,
        cta: o?.flashcard_sets ? 'Keep studying' : 'Create flashcards',
      },
      {
        icon: 'file',
        label: 'Summaries',
        tab: 'summaries',
        line: !o ? ' ' : o.summaries ? `${o.summaries} ${o.summaries === 1 ? 'summary' : 'summaries'}` : 'No summaries yet',
        progress: null,
        cta: o?.summaries ? 'Open summaries' : 'Create a summary',
      },
      {
        icon: 'quiz',
        label: 'Quizzes',
        tab: 'quizzes',
        line: !o ? ' ' : o.average_quiz_percent !== null ? `Average score ${o.average_quiz_percent}%` : o.quizzes ? 'Not taken yet' : 'No quizzes yet',
        progress: o?.average_quiz_percent ?? null,
        cta: o?.quizzes ? 'Take a quiz' : 'Create a quiz',
      },
    ];
  });
  protected readonly firstName = computed(() => this.auth.user()?.name.trim().split(/\s+/)[0] ?? '');
  protected readonly recent = computed(() => this.docs.documents().slice(0, 4));
  protected readonly greeting = this.greetingForNow();

  protected readonly stats = computed<{ icon: IconName; label: string; value: string }[]>(() => [
    { icon: 'library', label: 'Documents', value: String(this.docs.count()) },
    { icon: 'file', label: 'Pages', value: this.docs.totalPages().toLocaleString() },
    { icon: 'chart', label: 'Storage used', value: formatBytes(this.docs.totalBytes()) },
  ]);

  ngOnInit(): void {
    this.docs.load();
    this.study.flashcardSets().subscribe({
      next: (sets) => {
        this.sets.set(sets);
        // Wait for the slides to render before measuring the scroll position.
        queueMicrotask(() => setTimeout(() => this.syncEdges()));
      },
      error: () => this.sets.set([]),
    });
    this.study.overview().subscribe({ next: (o) => this.overview.set(o), error: () => this.overview.set(null) });
  }

  /** Scroll the carousel by about one view. The buttons use aria-disabled, so focus is never lost at an end. */
  protected slide(direction: 1 | -1): void {
    const el = this.track()?.nativeElement;
    if (!el) return;
    el.scrollBy({ left: direction * el.clientWidth * 0.8, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }

  protected syncEdges(): void {
    const el = this.track()?.nativeElement;
    if (!el) return;
    this.atStart.set(el.scrollLeft <= 1);
    this.atEnd.set(el.scrollLeft + el.clientWidth >= el.scrollWidth - 1);
  }

  private greetingForNow(): string {
    const hour = new Date().getHours();
    return hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  }
}
