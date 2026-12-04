import { HttpErrorResponse } from '@angular/common/http';
import { Component, ElementRef, inject, OnInit, signal, viewChild } from '@angular/core';
import { pluralise } from '../shared/format';
import { Icon } from '../shared/icon/icon';
import { DocumentRow } from './document-row';
import { DocumentsService, PdfDocument } from './documents.service';
import { Uploader } from './uploader';

@Component({
  selector: 'app-documents',
  imports: [Uploader, DocumentRow, Icon],
  templateUrl: './documents.html',
  styleUrl: './documents.scss',
})
export class Documents implements OnInit {
  protected readonly docs = inject(DocumentsService);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('confirm');

  protected readonly pending = signal<PdfDocument | null>(null);
  protected readonly deleting = signal(false);
  protected readonly deleteError = signal<string | null>(null);
  protected readonly processError = signal<string | null>(null);
  protected readonly count = pluralise;

  ngOnInit(): void {
    this.docs.load();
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
        this.dialog().nativeElement.close();
      },
      error: () => {
        this.deleting.set(false);
        this.deleteError.set('We could not delete this document. Please try again.');
      },
    });
  }
}
