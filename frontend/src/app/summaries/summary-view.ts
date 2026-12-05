import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, DestroyRef, ElementRef, inject, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { ConfirmDialog } from '../shared/confirm-dialog/confirm-dialog';
import { formatDate } from '../shared/format';
import { Icon } from '../shared/icon/icon';
import { pageRangeLabel, Summary } from '../study/models';
import { StudyService } from '../study/study.service';
import { AiOrb } from '../shared/ai-orb/ai-orb';

@Component({
  selector: 'app-summary-view',
  imports: [AiOrb, RouterLink, Icon, ConfirmDialog],
  templateUrl: './summary-view.html',
  styleUrl: './summary-view.scss',
})
export class SummaryView {
  private readonly study = inject(StudyService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private spy?: IntersectionObserver;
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

  /** Rough reading time at 200 words a minute. */
  protected readonly readMinutes = computed(() => {
    const c = this.summary()?.content;
    if (!c) return 1;
    const text = [c.overview, ...c.sections.flatMap((s) => [s.heading, ...s.points]), ...c.key_terms.flatMap((t) => [t.term, t.definition])].join(' ');
    return Math.max(1, Math.round(text.split(/\s+/).filter(Boolean).length / 200));
  });
  /** Entries of the "On this page" list. The ids match the section ids in the template. */
  protected readonly toc = computed(() => {
    const c = this.summary()?.content;
    if (!c) return [];
    return [
      { id: 'overview', label: 'Overview' },
      ...c.sections.map((s, i) => ({ id: 'section-' + i, label: s.heading })),
      ...(c.key_terms.length ? [{ id: 'terms', label: 'Key terms' }] : []),
    ];
  });
  protected readonly active = signal('overview');

  constructor() {
    this.load();
    this.destroyRef.onDestroy(() => this.spy?.disconnect());
  }

  protected goTo(id: string): void {
    this.active.set(id);
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.host.nativeElement.querySelector<HTMLElement>('#' + id)?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  }

  /** Highlights the "On this page" entry for the part of the summary being read. */
  private watchSections(): void {
    this.spy?.disconnect();
    this.spy = new IntersectionObserver(
      (entries) => {
        const top = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (top) this.active.set(top.target.id);
      },
      { rootMargin: '-15% 0px -70% 0px' },
    );
    this.host.nativeElement.querySelectorAll('[data-spy]').forEach((el) => this.spy!.observe(el));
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
        setTimeout(() => this.watchSections());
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
        void this.router.navigate(['/library'], { queryParams: { tab: 'summaries' } });
      },
      error: () => {
        this.deleting.set(false);
        this.deleteError.set('We could not delete this summary. Please try again.');
      },
    });
  }
}
