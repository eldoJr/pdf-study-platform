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
  protected readonly count = pluralise;

  ngOnInit(): void {
    this.docs.load();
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
