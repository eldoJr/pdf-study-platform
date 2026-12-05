import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { switchMap } from 'rxjs';
import { BRAND_NAME } from '../shared/brand';
import { Icon } from '../shared/icon/icon';
import { BookCover } from './book-cover';
import { BookDetail, WorkedAnswersService } from './worked-answers.service';
import { AiOrb } from '../shared/ai-orb/ai-orb';

/** One textbook: what it covers, then its chapters, sections and worked exercises. */
@Component({
  selector: 'app-book-page',
  imports: [AiOrb, RouterLink, Icon, BookCover],
  templateUrl: './book-page.html',
  styleUrl: './book-page.scss',
})
export class BookPage {
  private readonly service = inject(WorkedAnswersService);
  protected readonly slug = toSignal(inject(ActivatedRoute).paramMap.pipe(
    switchMap((p) => {
      const s = p.get('book') ?? '';
      this._slug.set(s);
      return [s];
    })
  ), { initialValue: '' });

  private readonly _slug = signal('');
  protected readonly brand = BRAND_NAME;
  protected readonly state = signal<'loading' | 'ready' | 'missing' | 'error'>('loading');
  protected readonly book = signal<BookDetail | null>(null);
  protected readonly filter = signal('');
  protected readonly open = signal<ReadonlySet<number>>(new Set());

  protected readonly total = computed(() => {
    const b = this.book();
    if (!b) return 0;
    return b.chapters.reduce((n, c) => n + c.sections.reduce((m, s) => m + s.exercises.length, 0), 0);
  });

  protected readonly chapters = computed(() => {
    const q = this.filter().trim().toLowerCase();
    const chapters = this.book()?.chapters ?? [];
    if (!q) return chapters;
    return chapters
      .map((c) => ({ ...c, sections: c.sections.filter((s) => `${s.number} ${s.title} ${c.title}`.toLowerCase().includes(q)) }))
      .filter((c) => c.sections.length || c.title.toLowerCase().includes(q));
  });

  constructor() {
    inject(ActivatedRoute).paramMap.subscribe((p) => {
      const slug = p.get('book') ?? '';
      this.state.set('loading');
      this.filter.set('');
      this.service.book(slug).subscribe({
        next: (b) => {
          this.book.set(b);
          this.state.set('ready');
          const first = b.chapters.find((c) => c.sections.some((s) => s.exercises.length));
          this.open.set(new Set(first ? [first.number] : []));
        },
        error: (err) => this.state.set(err?.status === 404 ? 'missing' : 'error'),
      });
    });
  }

  protected isOpen(n: number): boolean {
    return !!this.filter().trim() || this.open().has(n);
  }

  protected toggle(n: number): void {
    this.open.update((o) => {
      const next = new Set(o);
      if (!next.delete(n)) next.add(n);
      return next;
    });
  }

  protected solvedIn(chapter: { sections: { exercises: unknown[] }[] }): number {
    return chapter.sections.reduce((n, s) => n + s.exercises.length, 0);
  }
}
