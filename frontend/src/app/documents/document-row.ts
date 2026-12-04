import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { formatBytes, formatDate, pluralise } from '../shared/format';
import { Icon } from '../shared/icon/icon';
import { PdfDocument } from './documents.service';

const STATUS_LABEL: Record<string, string> = {
  uploaded: 'Not processed',
  processing: 'Processing…',
  ready: 'Ready to study',
  no_text: 'No text found',
  failed: 'Processing failed',
};

const STATUS_NOTE: Record<string, string> = {
  uploaded: 'Process this document to ask questions about it.',
  no_text: 'This looks like a scanned document. PDFs with selectable text work best.',
  failed: 'We could not process this document. Try again.',
};

@Component({
  selector: 'app-document-row',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, RouterLink],
  templateUrl: './document-row.html',
  styleUrl: './document-row.scss',
})
export class DocumentRow {
  readonly doc = input.required<PdfDocument>();
  /** Show the delete button (hidden in compact lists such as the dashboard). */
  readonly deletable = input(false);
  /** Show the process / retry button when the document needs it. */
  readonly processable = input(false);
  readonly remove = output<PdfDocument>();
  readonly process = output<PdfDocument>();

  protected label(d: PdfDocument): string {
    return STATUS_LABEL[d.status] ?? d.status;
  }

  protected note(d: PdfDocument): string | null {
    return STATUS_NOTE[d.status] ?? null;
  }

  protected canProcess(d: PdfDocument): boolean {
    return this.processable() && (d.status === 'uploaded' || d.status === 'failed');
  }

  protected meta(d: PdfDocument): string {
    const parts = [];
    if (d.page_count) parts.push(pluralise(d.page_count, 'page'));
    parts.push(formatBytes(d.size_bytes), `Added ${formatDate(d.created_at)}`);
    return parts.join(' · ');
  }
}
