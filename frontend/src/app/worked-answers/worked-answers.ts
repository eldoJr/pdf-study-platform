import { Component, computed, ElementRef, inject, OnInit, signal, viewChild } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { Icon } from '../shared/icon/icon';
import { BookCover } from './book-cover';
import { AREAS, bookSlug, Subject, SUBJECTS } from './catalog';
import { BookCard, WorkedAnswersService } from './worked-answers.service';

const PREVIEW = 6;

/** Worked answers: browse textbooks, then open a book to learn from its worked solutions. */
@Component({
  selector: 'app-worked-answers',
  imports: [RouterLink, NgTemplateOutlet, Icon, BookCover],
  templateUrl: './worked-answers.html',
  styleUrl: './worked-answers.scss',
})
export class WorkedAnswers implements OnInit {
  private readonly service = inject(WorkedAnswersService);
  private readonly browse = viewChild.required<ElementRef<HTMLElement>>('browse');

  protected readonly subjects = SUBJECTS;
  protected readonly areas = AREAS;
  protected readonly subject = signal<Subject>('Chemistry');
  protected readonly showAll = signal(false);
  protected readonly query = signal('');
  protected readonly state = signal<'loading' | 'ready' | 'error'>('loading');

  /** All books from the API, keyed by subject. */
  private readonly catalog = signal<Record<string, BookCard[]>>({});

  protected readonly books = computed(() => this.catalog()[this.subject()] ?? []);
  protected readonly visible = computed(() => (this.showAll() ? this.books() : this.books().slice(0, PREVIEW)));
  protected readonly hasMore = computed(() => this.books().length > PREVIEW);

  protected readonly results = computed(() => {
    const q = this.query().trim().toLowerCase().replace(/[-\s]/g, '');
    if (q.length < 2) return null;
    return SUBJECTS.flatMap((s) => (this.catalog()[s] ?? []).map((book) => ({ book, subject: s }))).filter(({ book }) =>
      `${book.title}${book.authors}${book.isbn ?? ''}`.toLowerCase().replace(/[-\s]/g, '').includes(q),
    );
  });

  protected readonly stocked = computed(() => SUBJECTS.filter((s) => (this.catalog()[s] ?? []).length));

  ngOnInit(): void {
    this.service.catalog().subscribe({
      next: (books) => {
        const grouped: Record<string, BookCard[]> = {};
        for (const s of SUBJECTS) grouped[s] = [];
        for (const b of books) {
          if (grouped[b.subject]) grouped[b.subject].push(b);
        }
        this.catalog.set(grouped);
        this.state.set('ready');
      },
      error: () => this.state.set('error'),
    });
  }

  protected pick(subject: Subject): void {
    this.subject.set(subject);
    this.showAll.set(false);
  }

  protected onTabKey(event: KeyboardEvent): void {
    const i = SUBJECTS.indexOf(this.subject());
    const last = SUBJECTS.length - 1;
    const next = { ArrowRight: i === last ? 0 : i + 1, ArrowLeft: i === 0 ? last : i - 1, Home: 0, End: last }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    this.pick(SUBJECTS[next]);
    const tabs = (event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[role="tab"]');
    tabs[next]?.focus();
  }

  protected explore(topic: string): void {
    const subject = SUBJECTS.find((s) => s.toLowerCase() === topic.toLowerCase());
    if (subject) {
      this.query.set('');
      this.pick(subject);
    } else {
      this.query.set(topic);
    }
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.browse().nativeElement.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  }

  protected readonly slug = (book: BookCard) => bookSlug(book as any);

  protected worked(book: BookCard): number {
    return book.solutions_count;
  }

  protected count(n: number): string {
    return n.toLocaleString('en-US');
  }
}
