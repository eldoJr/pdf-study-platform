import { HttpClient, HttpEventType } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { filter, map, Observable, tap } from 'rxjs';

export interface PdfDocument {
  id: number;
  title: string;
  original_filename: string;
  size_bytes: number;
  page_count: number | null;
  status: string;
  created_at: string;
}

export type UploadEvent = { kind: 'progress'; percent: number } | { kind: 'done'; document: PdfDocument };

/** Server limit is MAX_UPLOAD_MB (25 by default); the server stays the source of truth. */
export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

@Injectable({ providedIn: 'root' })
export class DocumentsService {
  private readonly http = inject(HttpClient);

  readonly documents = signal<PdfDocument[]>([]);
  readonly status = signal<'idle' | 'loading' | 'ready' | 'error'>('idle');

  readonly count = computed(() => this.documents().length);
  readonly totalPages = computed(() => this.documents().reduce((sum, d) => sum + (d.page_count ?? 0), 0));
  readonly totalBytes = computed(() => this.documents().reduce((sum, d) => sum + d.size_bytes, 0));

  load(): void {
    if (this.status() === 'loading') return;
    this.status.set('loading');
    this.http.get<PdfDocument[]>('/api/documents').subscribe({
      next: (docs) => {
        this.documents.set(docs);
        this.status.set('ready');
      },
      error: () => this.status.set('error'),
    });
  }

  upload(file: File): Observable<UploadEvent> {
    const body = new FormData();
    body.append('file', file, file.name);
    return this.http.post<PdfDocument>('/api/documents', body, { reportProgress: true, observe: 'events' }).pipe(
      map((event): UploadEvent | null => {
        if (event.type === HttpEventType.UploadProgress) {
          return { kind: 'progress', percent: event.total ? Math.round((100 * event.loaded) / event.total) : 0 };
        }
        if (event.type === HttpEventType.Response && event.body) {
          return { kind: 'done', document: event.body };
        }
        return null;
      }),
      filter((e): e is UploadEvent => e !== null),
      tap((e) => {
        if (e.kind === 'done') this.documents.update((docs) => [e.document, ...docs]);
      }),
    );
  }

  remove(id: number): Observable<void> {
    return this.http
      .delete<void>(`/api/documents/${id}`)
      .pipe(tap(() => this.documents.update((docs) => docs.filter((d) => d.id !== id))));
  }
}
