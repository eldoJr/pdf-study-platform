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

// Shown when the server sends no more specific reason.
const STATUS_NOTE: Record<string, string> = {
  uploaded: 'Process this document to ask questions about it.',
  no_text: 'No readable text was found. If this is a scan, read it again to try OCR.',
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
  /** Show the move-to-folder button. */
  readonly movable = input(false);
  /** Name of the folder this document is in, shown beside the details when it is useful. */
  readonly folderName = input<string | null>(null);
  readonly move = output<PdfDocument>();
  readonly remove = output<PdfDocument>();
  readonly process = output<PdfDocument>();

  protected label(d: PdfDocument): string {
    return STATUS_LABEL[d.status] ?? d.status;
  }

  protected note(d: PdfDocument): string | null {
    if (d.status === 'processing') {
      return d.progress_total ? `Reading scanned pages: ${d.progress_done ?? 0} of ${d.progress_total}` : null;
    }
    return d.status_detail ?? STATUS_NOTE[d.status] ?? null;
  }

  protected actionLabel(d: PdfDocument): string {
    return d.status === 'failed' ? 'Try again' : d.status === 'no_text' ? 'Read again' : 'Process';
  }

  protected canProcess(d: PdfDocument): boolean {
    return this.processable() && ['uploaded', 'failed', 'no_text'].includes(d.status);
  }

  protected meta(d: PdfDocument): string {
    const parts = [];
    if (d.page_count) parts.push(pluralise(d.page_count, 'page'));
    parts.push(formatBytes(d.size_bytes), `Added ${formatDate(d.created_at)}`);
    return parts.join(' · ');
  }
}
