import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, ElementRef, inject, signal, untracked, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Observable } from 'rxjs';
import { DocumentsService } from '../documents/documents.service';
import { Icon, IconName } from '../shared/icon/icon';
import { PageRange, StudyKind } from './models';
import { StudyService } from './study.service';
import { AiOrb } from '../shared/ai-orb/ai-orb';

interface KindConfig {
  icon: IconName;
  heading: string;
  blurb: string;
  action: string;
  route: string;
}

const KINDS: Record<StudyKind, KindConfig> = {
  summary: { icon: 'book', heading: 'New summary', blurb: 'Get the main ideas, section by section.', action: 'Create summary', route: '/summaries' },
  flashcards: { icon: 'cards', heading: 'New flashcards', blurb: 'Turn the key ideas into cards you can flip and review.', action: 'Create flashcards', route: '/flashcards' },
  quiz: { icon: 'quiz', heading: 'New quiz', blurb: 'Test yourself with multiple-choice and true or false questions.', action: 'Create quiz', route: '/quizzes' },
};

const COUNTS: Record<'flashcards' | 'quiz', number[]> = { flashcards: [10, 15, 20, 30], quiz: [5, 10, 15, 20] };

/**
 * One dialog for creating all three kinds of study material: pick a document, optionally a page
 * range, and the option that matters for that kind. Opens from any page with `open(kind, documentId?)`.
 */
@Component({
  selector: 'app-generate-dialog',
  imports: [AiOrb, ReactiveFormsModule, RouterLink, Icon],
  templateUrl: './generate-dialog.html',
  styleUrl: './generate-dialog.scss',
})
export class GenerateDialog {
  private readonly study = inject(StudyService);
  private readonly router = inject(Router);
  protected readonly docs = inject(DocumentsService);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dlg');

  protected readonly kind = signal<StudyKind>('summary');
  private readonly fixedDocument = signal<number | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly submitted = signal(false);

  protected readonly form = new FormGroup({
    documentId: new FormControl<number | null>(null),
    from: new FormControl<number | null>(null),
    to: new FormControl<number | null>(null),
    length: new FormControl<'short' | 'detailed'>('short', { nonNullable: true }),
    count: new FormControl(10, { nonNullable: true }),
  });
  private readonly value = toSignal(this.form.valueChanges, { initialValue: this.form.value });

  protected readonly config = computed(() => KINDS[this.kind()]);
  protected readonly counts = computed(() => COUNTS[this.kind() === 'quiz' ? 'quiz' : 'flashcards']);
  protected readonly isFixed = computed(() => this.fixedDocument() !== null);
  protected readonly readyDocuments = computed(() => this.docs.documents().filter((d) => d.status === 'ready'));
  protected readonly selected = computed(() => {
    const id = this.value().documentId;
    return this.readyDocuments().find((d) => d.id === id) ?? null;
  });
  protected readonly pageCount = computed(() => this.selected()?.page_count ?? null);

  /** A plain-language problem with the page range, or null when it is fine. */
  protected readonly rangeError = computed(() => {
    const { from, to } = this.value();
    const pages = this.pageCount();
    for (const v of [from, to]) {
      if (v != null && (!Number.isInteger(v) || v < 1)) return 'Page numbers start at 1.';
      if (v != null && pages && v > pages) return `This document has ${pages} pages.`;
    }
    if (from != null && to != null && from > to) return 'The first page must not come after the last page.';
    return null;
  });

  constructor() {
    // Default to the first ready document when the choice is open.
    effect(() => {
      const docs = this.readyDocuments();
      untracked(() => {
        if (!this.isFixed() && this.form.controls.documentId.value === null && docs.length) {
          this.form.controls.documentId.setValue(docs[0].id);
        }
      });
    });
  }

  open(kind: StudyKind, documentId?: number): void {
    this.kind.set(kind);
    this.fixedDocument.set(documentId ?? null);
    this.error.set(null);
    this.submitted.set(false);
    this.busy.set(false);
    this.form.reset({
      documentId: documentId ?? null,
      from: null,
      to: null,
      length: 'short',
      count: kind === 'quiz' ? 10 : 15,
    });
    if (this.docs.status() === 'idle' || this.docs.status() === 'error') this.docs.load();
    this.dialog().nativeElement.showModal();
  }

  /** Esc must not dismiss the dialog while generating. */
  protected onCancel(event: Event): void {
    if (this.busy()) event.preventDefault();
  }

  protected close(): void {
    this.dialog().nativeElement.close();
  }

  protected submit(): void {
    this.submitted.set(true);
    this.error.set(null);
    const v = this.form.getRawValue();
    if (v.documentId === null || this.rangeError()) return;

    const range: PageRange = {};
    if (v.from != null) range.page_start = v.from;
    if (v.to != null) range.page_end = v.to;

    const kind = this.kind();
    let request: Observable<{ id: number }>;
    if (kind === 'summary') request = this.study.createSummary(v.documentId, { ...range, length: v.length });
    else if (kind === 'flashcards') request = this.study.createFlashcardSet(v.documentId, { ...range, count: v.count });
    else request = this.study.createQuiz(v.documentId, { ...range, count: v.count });

    this.busy.set(true);
    request.subscribe({
      next: (created) => {
        this.busy.set(false);
        this.close();
        void this.router.navigate([KINDS[kind].route, created.id]);
      },
      error: (err: HttpErrorResponse) => {
        this.busy.set(false);
        this.error.set(
          typeof err.error?.detail === 'string'
            ? err.error.detail
            : err.status === 0
              ? 'We could not reach the server. Check your connection and try again.'
              : 'Something went wrong. Please try again.',
        );
      },
    });
  }
}
