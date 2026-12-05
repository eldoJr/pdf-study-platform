import { HttpClient, HttpEventType } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { filter, map, Observable, tap } from 'rxjs';

export interface PdfDocument {
  id: number;
  title: string;
  original_filename: string;
  size_bytes: number;
  page_count: number | null;
  /** The folder this document is in, or null when it is not filed. */
  folder_id: number | null;
  status: string;
  /** A short reason shown with failed and no_text documents. */
  status_detail: string | null;
  /** While scanned pages are being read: how many are done out of how many. */
  progress_done: number | null;
  progress_total: number | null;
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

  /** Goes up on every reset, so other services that cache per-user data can clear it too. */
  readonly resetCount = signal(0);
  readonly count = computed(() => this.documents().length);
  readonly totalPages = computed(() => this.documents().reduce((sum, d) => sum + (d.page_count ?? 0), 0));
  readonly totalBytes = computed(() => this.documents().reduce((sum, d) => sum + d.size_bytes, 0));

  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private pollFailures = 0;

  load(): void {
    if (this.status() === 'loading') return;
    this.status.set('loading');
    this.http.get<PdfDocument[]>('/api/documents').subscribe({
      next: (docs) => {
        this.documents.set(docs);
        this.status.set('ready');
        this.schedulePoll();
      },
      error: () => this.status.set('error'),
    });
  }

  get(id: number): Observable<PdfDocument> {
    return this.http.get<PdfDocument>(`/api/documents/${id}`);
  }

  /** Ask the server to (re)extract and embed a document, e.g. after a failure. */
  process(id: number): Observable<PdfDocument> {
    return this.http.post<PdfDocument>(`/api/documents/${id}/process`, {}).pipe(
      tap((doc) => {
        this.documents.update((docs) => docs.map((d) => (d.id === doc.id ? doc : d)));
        this.schedulePoll();
      }),
    );
  }

  /** Forget everything, e.g. on sign-out, so the next user never sees stale data. */
  reset(): void {
    if (this.pollTimer) clearTimeout(this.pollTimer);
    this.pollTimer = null;
    this.pollFailures = 0;
    this.documents.set([]);
    this.status.set('idle');
    this.resetCount.update((n) => n + 1);
  }

  /** While any document is processing, refresh the list every few seconds until it settles. */
  private schedulePoll(): void {
    if (this.pollTimer || !this.documents().some((d) => d.status === 'processing')) return;
    this.pollTimer = setTimeout(() => {
      this.pollTimer = null;
      this.http.get<PdfDocument[]>('/api/documents').subscribe({
        next: (docs) => {
          this.pollFailures = 0;
          this.documents.set(docs);
          this.schedulePoll();
        },
        error: () => {
          if (++this.pollFailures < 5) this.schedulePoll();
        },
      });
    }, 3000);
  }

  /** Put a document in a folder, or take it out with null. */
  move(id: number, folderId: number | null): Observable<PdfDocument> {
    return this.http
      .patch<PdfDocument>(`/api/documents/${id}`, { folder_id: folderId })
      .pipe(tap((doc) => this.documents.update((docs) => docs.map((d) => (d.id === doc.id ? doc : d)))));
  }

  upload(file: File, folderId: number | null = null): Observable<UploadEvent> {
    const body = new FormData();
    body.append('file', file, file.name);
    return this.http.post<PdfDocument>(folderId === null ? '/api/documents' : `/api/documents?folder_id=${folderId}`, body, { reportProgress: true, observe: 'events' }).pipe(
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
        if (e.kind === 'done') {
          this.documents.update((docs) => [e.document, ...docs]);
          this.schedulePoll();
        }
      }),
    );
  }

  remove(id: number): Observable<void> {
    return this.http
      .delete<void>(`/api/documents/${id}`)
      .pipe(tap(() => this.documents.update((docs) => docs.filter((d) => d.id !== id))));
  }
}
