import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, DestroyRef, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { AssistantService } from '../assistant/assistant.service';
import { Sparkle } from '../assistant/sparkle';
import { PdfViewer } from '../pdf-viewer/pdf-viewer';
import { GenerateDialog } from '../study/generate-dialog';
import { StudyKind } from '../study/models';
import { formatBytes, formatDate, pluralise } from '../shared/format';
import { BRAND_NAME } from '../shared/brand';
import { Icon, IconName } from '../shared/icon/icon';
import { DocumentsService, PdfDocument } from './documents.service';
import { AiOrb } from '../shared/ai-orb/ai-orb';


interface Tool {
  label: string;
  hint: string;
  icon: IconName;
  tone: 'green' | 'amber' | 'sky' | 'violet';
  /** Opens the create dialog; practice tests go to their own page instead. */
  kind: StudyKind | null;
}

const TOOLS: Tool[] = [
  { label: 'Summary', hint: 'Key ideas by section', icon: 'book', tone: 'green', kind: 'summary' },
  { label: 'Flashcards', hint: 'Flip and review', icon: 'cards', tone: 'amber', kind: 'flashcards' },
  { label: 'Quiz', hint: 'Quick self-check', icon: 'quiz', tone: 'sky', kind: 'quiz' },
  { label: 'Practice test', hint: 'Timed, exam style', icon: 'practiceTest', tone: 'violet', kind: null },
];

/** Study view: the PDF, study tools, and Ask Lumina for questions about it. */
@Component({
  selector: 'app-document-page',
  imports: [AiOrb, RouterLink, PdfViewer, Icon, GenerateDialog, Sparkle],
  templateUrl: './document-page.html',
  styleUrl: './document-page.scss',
})
export class DocumentPage {
  private readonly docs = inject(DocumentsService);
  private readonly viewer = viewChild(PdfViewer);
  private readonly generate = viewChild(GenerateDialog);
  private readonly route = inject(ActivatedRoute);
  /** The page last jumped to from the address, so the same link is not applied twice. */
  private openedPage = NaN;

  private readonly id = toSignal(
    inject(ActivatedRoute).paramMap.pipe(map((p) => Number(p.get('id')))),
    { initialValue: NaN },
  );

  /** A page to open at, from a link such as /documents/3?page=14. */
  private readonly requestedPage = toSignal(
    this.route.queryParamMap.pipe(map((p) => Number(p.get('page')))),
    { initialValue: NaN },
  );

  protected readonly doc = signal<PdfDocument | null>(null);
  protected readonly loadState = signal<'loading' | 'ready' | 'missing' | 'error'>('loading');
  protected readonly actionError = signal<string | null>(null);
  protected readonly pages = computed(() => this.doc()?.page_count ?? 0);
  protected readonly meta = computed(() => (this.pages() ? pluralise(this.pages(), 'page') : ''));
  protected readonly size = computed(() => formatBytes(this.doc()?.size_bytes ?? 0));
  protected readonly added = computed(() => (this.doc() ? formatDate(this.doc()!.created_at) : ''));
  protected readonly fileUrl = computed(() => `/api/documents/${this.doc()?.id}/file`);
  protected readonly statusLabel = computed(() => {
    switch (this.doc()?.status) {
      case 'ready': return 'Ready';
      case 'processing': return 'Processing';
      case 'no_text': return 'No text';
      case 'failed': return 'Failed';
      default: return 'Not processed';
    }
  });
  protected readonly tools = TOOLS;
  protected readonly brand = BRAND_NAME;
  private readonly assistant = inject(AssistantService);

  private pollTimer?: ReturnType<typeof setTimeout>;

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.pollTimer));

    effect(() => {
      const id = this.id();
      untracked(() => this.load(id));
    });

    // Once the viewer exists, jump to the page the link asked for (the viewer waits for its pages itself).
    effect(() => {
      const viewer = this.viewer();
      const page = this.requestedPage();
      // Also runs when a citation in Ask Lumina links to another page of this document.
      if (viewer && Number.isInteger(page) && page > 0 && page !== this.openedPage) {
        this.openedPage = page;
        untracked(() => viewer.goToPage(page));
      }
    });
  }

  protected create(kind: StudyKind): void {
    const doc = this.doc();
    if (doc) this.generate()?.open(kind, doc.id);
  }

  private readonly router = inject(Router);

  protected practice(): void {
    const doc = this.doc();
    if (doc) void this.router.navigate(['/mock-exams'], { queryParams: { doc: doc.id } });
  }

  protected ask(): void {
    this.assistant.open.set(true);
  }

  protected process(): void {
    const doc = this.doc();
    if (!doc) return;
    this.actionError.set(null);
    this.docs.process(doc.id).subscribe({
      next: (updated) => {
        this.doc.set(updated);
        this.schedulePoll();
      },
      error: (err: HttpErrorResponse) =>
        this.actionError.set(
          typeof err.error?.detail === 'string' ? err.error.detail : 'We could not start processing. Please try again.',
        ),
    });
  }

  protected retryLoad(): void {
    this.load(this.id());
  }

  private load(id: number): void {
    this.openedPage = NaN;
    clearTimeout(this.pollTimer);
    if (!Number.isInteger(id)) {
      this.loadState.set('missing');
      return;
    }
    this.loadState.set('loading');
    this.doc.set(null);
    this.docs.get(id).subscribe({
      next: (doc) => {
        this.doc.set(doc);
        this.loadState.set('ready');
        this.schedulePoll();
      },
      error: (err: HttpErrorResponse) => this.loadState.set(err.status === 404 ? 'missing' : 'error'),
    });
  }

  /** While the document is being prepared, check again every few seconds. */
  private schedulePoll(): void {
    clearTimeout(this.pollTimer);
    if (this.doc()?.status !== 'processing') return;
    this.pollTimer = setTimeout(() => {
      this.docs.get(this.id()).subscribe({
        next: (doc) => {
          this.doc.set(doc);
          this.schedulePoll();
        },
        error: () => this.schedulePoll(),
      });
    }, 3000);
  }
}
