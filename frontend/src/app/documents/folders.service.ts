import { HttpClient } from '@angular/common/http';
import { effect, inject, Injectable, signal, untracked } from '@angular/core';
import { Observable, tap } from 'rxjs';
import { DocumentsService } from './documents.service';

export interface Folder {
  id: number;
  name: string;
  document_count: number;
  created_at: string;
}

@Injectable({ providedIn: 'root' })
export class FoldersService {
  private readonly http = inject(HttpClient);
  private readonly docs = inject(DocumentsService);

  constructor() {
    // Signing out resets the documents. Folders belong to the same user, so forget them too.
    let seen = this.docs.resetCount();
    effect(() => {
      const now = this.docs.resetCount();
      if (now === seen) return;
      seen = now;
      untracked(() => this.reset());
    });
  }

  readonly folders = signal<Folder[]>([]);
  readonly status = signal<'idle' | 'loading' | 'ready' | 'error'>('idle');

  load(): void {
    if (this.status() === 'loading') return;
    this.status.set('loading');
    this.http.get<Folder[]>('/api/folders').subscribe({
      next: (list) => {
        this.folders.set(list);
        this.status.set('ready');
      },
      error: () => this.status.set('error'),
    });
  }

  create(name: string): Observable<Folder> {
    return this.http.post<Folder>('/api/folders', { name }).pipe(tap((f) => this.insert(f)));
  }

  rename(id: number, name: string): Observable<Folder> {
    return this.http
      .patch<Folder>(`/api/folders/${id}`, { name })
      .pipe(tap((f) => this.folders.update((list) => this.sorted(list.map((x) => (x.id === id ? f : x))))));
  }

  /** Deleting a folder keeps its documents. They go back to the unfiled library. */
  remove(id: number): Observable<void> {
    return this.http.delete<void>(`/api/folders/${id}`).pipe(
      tap(() => {
        this.folders.update((list) => list.filter((f) => f.id !== id));
        this.docs.documents.update((docs) => docs.map((d) => (d.folder_id === id ? { ...d, folder_id: null } : d)));
      }),
    );
  }

  /** Move a document, then refresh the counts. */
  move(docId: number, folderId: number | null): Observable<unknown> {
    return this.docs.move(docId, folderId).pipe(tap(() => this.refreshCounts()));
  }

  /** Counts are derived from the documents already in memory, so they stay in step without a request. */
  refreshCounts(): void {
    const counts = new Map<number, number>();
    for (const d of this.docs.documents()) if (d.folder_id !== null) counts.set(d.folder_id, (counts.get(d.folder_id) ?? 0) + 1);
    this.folders.update((list) => list.map((f) => ({ ...f, document_count: counts.get(f.id) ?? 0 })));
  }

  reset(): void {
    this.folders.set([]);
    this.status.set('idle');
  }

  private insert(folder: Folder): void {
    this.folders.update((list) => this.sorted([...list, folder]));
  }

  private sorted(list: Folder[]): Folder[] {
    return [...list].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  }
}
