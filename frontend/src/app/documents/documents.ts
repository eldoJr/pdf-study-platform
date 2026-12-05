import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, ElementRef, inject, OnInit, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { map } from 'rxjs';
import { pluralise } from '../shared/format';
import { Icon } from '../shared/icon/icon';
import { DocumentRow } from './document-row';
import { DocumentsService, PdfDocument } from './documents.service';
import { FolderDialog } from './folder-dialog';
import { FoldersService } from './folders.service';
import { MoveDialog } from './move-dialog';
import { Uploader } from './uploader';
import { AiOrb } from '../shared/ai-orb/ai-orb';

/** The Documents tab of the library: upload, filter by folder, move and delete. */
@Component({
  selector: 'app-documents',
  imports: [AiOrb, Uploader, DocumentRow, Icon, FolderDialog, MoveDialog],
  templateUrl: './documents.html',
  styleUrl: './documents.scss',
})
export class Documents implements OnInit {
  protected readonly docs = inject(DocumentsService);
  protected readonly foldersApi = inject(FoldersService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('confirm');
  private readonly folderDialog = viewChild.required(FolderDialog);
  private readonly moveDialog = viewChild.required(MoveDialog);

  protected readonly pending = signal<PdfDocument | null>(null);
  protected readonly deleting = signal(false);
  protected readonly deleteError = signal<string | null>(null);
  protected readonly processError = signal<string | null>(null);
  protected readonly count = pluralise;

  /** The folder in the address (?folder=3). Null shows every document. */
  private readonly folderParam = toSignal(
    this.route.queryParamMap.pipe(map((p) => (/^\d+$/.test(p.get('folder') ?? '') ? Number(p.get('folder')) : null))),
    { initialValue: null },
  );
  protected readonly folders = this.foldersApi.folders;
  protected readonly current = computed(() => this.folders().find((f) => f.id === this.folderParam()) ?? null);
  /** True once folders have loaded and the address names a folder that does not exist. */
  protected readonly missingFolder = computed(
    () => this.foldersApi.status() === 'ready' && this.folderParam() !== null && this.current() === null,
  );
  /** The search text from the top bar (?q=biology). Matches the title or file name. */
  protected readonly query = toSignal(
    this.route.queryParamMap.pipe(map((p) => (p.get('q') ?? '').trim().toLowerCase())),
    { initialValue: '' },
  );
  protected readonly visible = computed(() => {
    const folder = this.current();
    const q = this.query();
    const inFolder = folder ? this.docs.documents().filter((d) => d.folder_id === folder.id) : this.docs.documents();
    return q ? inFolder.filter((d) => `${d.title} ${d.original_filename}`.toLowerCase().includes(q)) : inFolder;
  });
  protected readonly folderNames = computed(() => new Map(this.folders().map((f) => [f.id, f.name])));

  protected clearSearch(): void {
    this.router.navigate([], { relativeTo: this.route, queryParams: { q: null }, queryParamsHandling: 'merge' });
  }
  protected readonly notice = signal('');
  protected readonly folderBusy = signal(false);
  protected readonly folderError = signal<string | null>(null);
  protected readonly moving = signal<PdfDocument | null>(null);
  protected readonly moveBusy = signal(false);
  protected readonly moveError = signal<string | null>(null);

  ngOnInit(): void {
    this.docs.load();
    this.foldersApi.load();
  }

  protected filterBy(value: string): void {
    void this.router.navigate([], { queryParams: { folder: value || null }, queryParamsHandling: 'merge' });
  }

  protected retry(doc: PdfDocument): void {
    this.processError.set(null);
    this.docs.process(doc.id).subscribe({
      error: (err: HttpErrorResponse) =>
        this.processError.set(
          typeof err.error?.detail === 'string' ? err.error.detail : 'We could not start processing. Please try again.',
        ),
    });
  }

  protected askToDelete(doc: PdfDocument): void {
    this.pending.set(doc);
    this.deleteError.set(null);
    this.dialog().nativeElement.showModal();
  }

  protected confirmDelete(): void {
    const doc = this.pending();
    if (!doc) return;
    this.deleting.set(true);
    this.docs.remove(doc.id).subscribe({
      next: () => {
        this.deleting.set(false);
        this.foldersApi.refreshCounts();
        this.dialog().nativeElement.close();
      },
      error: () => {
        this.deleting.set(false);
        this.deleteError.set('We could not delete this document. Please try again.');
      },
    });
  }

  // ---- move a document ----
  protected askToMove(doc: PdfDocument): void {
    this.moving.set(doc);
    this.moveError.set(null);
    this.moveDialog().open(doc.title, doc.folder_id);
  }

  protected createFolderFromMove(): void {
    this.folderError.set(null);
    this.folderDialog().open();
  }

  protected saveFolder(name: string): void {
    this.folderBusy.set(true);
    this.folderError.set(null);
    this.foldersApi.create(name).subscribe({
      next: (saved) => {
        this.folderBusy.set(false);
        this.folderDialog().close();
        this.moveDialog().select(saved.id);
      },
      error: (err: HttpErrorResponse) => {
        this.folderBusy.set(false);
        this.folderError.set(
          err.status === 409 && typeof err.error?.detail === 'string'
            ? err.error.detail
            : err.status === 422
              ? 'Use a folder name of 1 to 60 characters.'
              : 'We could not save the folder. Please try again.',
        );
      },
    });
  }

  protected confirmMove(folderId: number | null): void {
    const doc = this.moving();
    if (!doc) return;
    if (folderId === doc.folder_id) return this.moveDialog().close();
    this.moveBusy.set(true);
    this.foldersApi.move(doc.id, folderId).subscribe({
      next: () => {
        this.moveBusy.set(false);
        this.moveDialog().close();
        const name = folderId === null ? null : this.folderNames().get(folderId);
        this.notice.set(name ? `Moved ${doc.title} to ${name}.` : `Removed ${doc.title} from its folder.`);
      },
      error: () => {
        this.moveBusy.set(false);
        this.moveError.set('We could not move this document. Please try again.');
      },
    });
  }
}
