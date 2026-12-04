import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, DestroyRef, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { ChatPanel } from '../chat/chat-panel';
import { PdfViewer } from '../pdf-viewer/pdf-viewer';
import { GenerateDialog } from '../study/generate-dialog';
import { StudyKind } from '../study/models';
import { pluralise } from '../shared/format';
import { Icon } from '../shared/icon/icon';
import { DocumentsService, PdfDocument } from './documents.service';

type Pane = 'document' | 'chat';

/** Study view: the PDF on one side, a chat about it on the other. */
@Component({
  selector: 'app-document-page',
  imports: [RouterLink, PdfViewer, ChatPanel, Icon, GenerateDialog],
  templateUrl: './document-page.html',
  styleUrl: './document-page.scss',
})
export class DocumentPage {
  private readonly docs = inject(DocumentsService);
  private readonly viewer = viewChild(PdfViewer);
  private readonly generate = viewChild(GenerateDialog);
  private readonly route = inject(ActivatedRoute);
  private openedPage = false;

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
  protected readonly pane = signal<Pane>('document');
  protected readonly actionError = signal<string | null>(null);
  protected readonly pages = computed(() => this.doc()?.page_count ?? 0);
  protected readonly meta = computed(() => (this.pages() ? pluralise(this.pages(), 'page') : ''));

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
      if (viewer && Number.isInteger(page) && page > 0 && !this.openedPage) {
        this.openedPage = true;
        untracked(() => viewer.goToPage(page));
      }
    });
  }

  protected create(kind: StudyKind): void {
    const doc = this.doc();
    if (doc) this.generate()?.open(kind, doc.id);
  }

  protected goToPage(page: number): void {
    this.pane.set('document'); // on small screens the viewer is hidden while chatting
    this.viewer()?.goToPage(page); // the viewer waits for itself if it is still hidden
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
    this.openedPage = false;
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
