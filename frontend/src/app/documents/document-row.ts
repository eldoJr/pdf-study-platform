import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { formatBytes, formatDate, pluralise } from '../shared/format';
import { Icon } from '../shared/icon/icon';
import { PdfDocument } from './documents.service';

@Component({
  selector: 'app-document-row',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  templateUrl: './document-row.html',
  styleUrl: './document-row.scss',
})
export class DocumentRow {
  readonly doc = input.required<PdfDocument>();
  /** Show the delete button (hidden in compact lists such as the dashboard). */
  readonly deletable = input(false);
  readonly remove = output<PdfDocument>();

  protected meta(d: PdfDocument): string {
    const parts = [];
    if (d.page_count) parts.push(pluralise(d.page_count, 'page'));
    parts.push(formatBytes(d.size_bytes), `Added ${formatDate(d.created_at)}`);
    return parts.join(' · ');
  }
}
