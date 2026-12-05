import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, input, signal } from '@angular/core';
import { concatMap, EMPTY, catchError, from, tap } from 'rxjs';
import { formatBytes } from '../shared/format';
import { Icon } from '../shared/icon/icon';
import { DocumentsService, MAX_UPLOAD_BYTES } from './documents.service';

interface UploadItem {
  key: number;
  name: string;
  size: number;
  state: 'uploading' | 'done' | 'error';
  percent: number;
  error?: string;
}

/** Drag-and-drop or browse for PDFs. Uploads run one at a time with per-file progress. */
@Component({
  selector: 'app-uploader',
  imports: [Icon],
  templateUrl: './uploader.html',
  styleUrl: './uploader.scss',
})
export class Uploader {
  private readonly docs = inject(DocumentsService);
  /** Files go into this folder. Leave null to upload to the unfiled library. */
  readonly folderId = input<number | null>(null);
  /** 'banner' is the compact row used in the library. 'zone' is a large drop area. */
  readonly variant = input<'banner' | 'zone'>('banner');
  private nextKey = 1;

  protected readonly maxMb = MAX_UPLOAD_BYTES / (1024 * 1024);
  protected readonly dragging = signal(false);
  protected readonly items = signal<UploadItem[]>([]);
  protected readonly announcement = signal('');
  protected readonly format = formatBytes;

  protected onPick(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.start(Array.from(input.files ?? []));
    input.value = ''; // allow picking the same file again
  }

  protected onDrop(event: DragEvent): void {
    event.preventDefault();
    this.dragging.set(false);
    this.start(Array.from(event.dataTransfer?.files ?? []));
  }

  protected onDragOver(event: DragEvent): void {
    event.preventDefault();
    this.dragging.set(true);
  }

  protected onDragLeave(event: DragEvent): void {
    // Moving over a child of the drop area also fires dragleave; only clear when truly leaving.
    const next = event.relatedTarget as Node | null;
    if (!next || !(event.currentTarget as HTMLElement).contains(next)) this.dragging.set(false);
  }
  protected clearFinished(): void {
    this.items.update((items) => items.filter((i) => i.state === 'uploading'));
  }

  protected hasFinished(): boolean {
    return this.items().some((i) => i.state !== 'uploading');
  }

  private start(files: File[]): void {
    const queue: { file: File; key: number }[] = [];
    for (const file of files) {
      const key = this.nextKey++;
      const problem = this.validate(file);
      this.items.update((items) => [
        { key, name: file.name, size: file.size, state: problem ? 'error' : 'uploading', percent: 0, error: problem ?? undefined },
        ...items,
      ]);
      if (problem) this.announcement.set(`${file.name}: ${problem}`);
      else queue.push({ file, key });
    }

    from(queue)
      .pipe(concatMap(({ file, key }) => this.send(file, key)))
      .subscribe();
  }

  private send(file: File, key: number) {
    return this.docs.upload(file, this.folderId()).pipe(
      tap((event) => {
        if (event.kind === 'progress') this.patch(key, { percent: event.percent });
        else {
          this.patch(key, { state: 'done', percent: 100 });
          this.announcement.set(`${file.name} uploaded.`);
        }
      }),
      catchError((err: HttpErrorResponse) => {
        const message = this.messageFor(err);
        this.patch(key, { state: 'error', error: message });
        this.announcement.set(`${file.name}: ${message}`);
        return EMPTY;
      }),
    );
  }

  private validate(file: File): string | null {
    if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') return 'Only PDF files are supported.';
    if (file.size === 0) return 'This file is empty.';
    if (file.size > MAX_UPLOAD_BYTES) return `This file is larger than ${this.maxMb} MB.`;
    return null;
  }

  private messageFor(err: HttpErrorResponse): string {
    const detail = typeof err.error?.detail === 'string' ? err.error.detail : null;
    if ((err.status === 413 || err.status === 422) && detail) return detail;
    if (err.status === 0) return 'We could not reach the server. Check your connection and try again.';
    return 'Something went wrong while uploading. Please try again.';
  }

  private patch(key: number, change: Partial<UploadItem>): void {
    this.items.update((items) => items.map((i) => (i.key === key ? { ...i, ...change } : i)));
  }
}
