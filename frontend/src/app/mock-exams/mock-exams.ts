import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, OnInit, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { catchError, concatMap, EMPTY, forkJoin, from, tap } from 'rxjs';
import { DocumentsService, MAX_UPLOAD_BYTES, PdfDocument } from '../documents/documents.service';
import { formatDate } from '../shared/format';
import { Icon } from '../shared/icon/icon';
import { QuizDetail } from '../study/models';
import { StudyService } from '../study/study.service';
import { CustomizeDialog } from './customize-dialog';
import { ExamRecord, ExamSettings, loadExamHistory } from './history';

const MAX_DOCUMENTS = 5;
/** The most questions the server writes per document. The bank is generated at the maximum. */
const BANK_PER_DOCUMENT = 20;

/** Practice tests: pick (or upload) documents, generate a question bank, customize, take it. */
@Component({
  selector: 'app-mock-exams',
  imports: [RouterLink, Icon, CustomizeDialog],
  templateUrl: './mock-exams.html',
  styleUrl: './mock-exams.scss',
})
export class MockExams implements OnInit {
  private readonly study = inject(StudyService);
  protected readonly docs = inject(DocumentsService);
  private readonly dialog = viewChild.required(CustomizeDialog);

  protected readonly query = signal('');
  protected readonly selected = signal<ReadonlySet<number>>(new Set());
  protected readonly maxDocuments = MAX_DOCUMENTS;
  protected readonly recent = signal<ExamRecord[]>([]);
  protected readonly date = formatDate;

  // ---- upload ----
  protected readonly uploading = signal<{ name: string; percent: number } | null>(null);
  protected readonly uploadError = signal<string | null>(null);
  protected readonly dragging = signal(false);

  // ---- generate / customize ----
  protected readonly bank = signal<QuizDetail[]>([]);
  protected readonly phase = signal<'generating' | 'ready' | 'error'>('generating');
  protected readonly genError = signal<string | null>(null);
  protected readonly pending = signal<string[]>([]);
  protected readonly initial = signal<ExamSettings | null>(null);
  private lastRequest: (() => void) | null = null;

  protected readonly visible = computed(() => {
    const q = this.query().trim().toLowerCase();
    return this.docs.documents().filter((d) => !q || d.title.toLowerCase().includes(q));
  });
  protected readonly chosen = computed(() => this.docs.documents().filter((d) => this.selected().has(d.id)));
  protected readonly atLimit = computed(() => this.selected().size >= MAX_DOCUMENTS);

  ngOnInit(): void {
    this.docs.load();
    this.recent.set(loadExamHistory().slice(0, 5));
  }

  // ---- selection ----
  protected isSelected(d: PdfDocument): boolean {
    return this.selected().has(d.id);
  }

  protected canPick(d: PdfDocument): boolean {
    return d.status === 'ready' && (this.isSelected(d) || !this.atLimit());
  }

  protected toggle(d: PdfDocument): void {
    if (!this.canPick(d)) return;
    this.selected.update((current) => {
      const next = new Set(current);
      if (!next.delete(d.id)) next.add(d.id);
      return next;
    });
  }

  protected clear(): void {
    this.selected.set(new Set());
  }

  protected statusLabel(d: PdfDocument): string {
    if (d.status === 'ready') return d.page_count ? `${d.page_count} pages` : 'Ready';
    if (d.status === 'processing') return 'Processing…';
    if (d.status === 'no_text') return 'No readable text';
    return 'Failed to process';
  }

  // ---- upload ----
  protected onPick(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.upload(Array.from(input.files ?? []));
    input.value = '';
  }

  protected onDrop(event: DragEvent): void {
    event.preventDefault();
    this.dragging.set(false);
    this.upload(Array.from(event.dataTransfer?.files ?? []));
  }

  protected onDragOver(event: DragEvent): void {
    event.preventDefault();
    this.dragging.set(true);
  }

  protected onDragLeave(event: DragEvent): void {
    const next = event.relatedTarget as Node | null;
    if (!next || !(event.currentTarget as HTMLElement).contains(next)) this.dragging.set(false);
  }

  private upload(files: File[]): void {
    this.uploadError.set(null);
    const ok = files.filter((f) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf');
    if (ok.length < files.length) this.uploadError.set('Only PDF files can be uploaded.');
    const tooBig = ok.find((f) => f.size > MAX_UPLOAD_BYTES);
    if (tooBig) {
      this.uploadError.set(`${tooBig.name} is larger than ${MAX_UPLOAD_BYTES / (1024 * 1024)} MB.`);
      return;
    }
    from(ok)
      .pipe(
        concatMap((file) =>
          this.docs.upload(file).pipe(
            tap((e) => this.uploading.set(e.kind === 'progress' ? { name: file.name, percent: e.percent } : null)),
            catchError((err: HttpErrorResponse) => {
              this.uploading.set(null);
              this.uploadError.set(typeof err.error?.detail === 'string' ? err.error.detail : `We could not upload ${file.name}.`);
              return EMPTY;
            }),
          ),
        ),
      )
      .subscribe({ complete: () => this.uploading.set(null) });
  }

  // ---- generate ----
  protected generate(): void {
    const chosen = this.chosen();
    if (!chosen.length) return;
    this.initial.set(null);
    this.run(chosen.map((d) => d.title), () =>
      forkJoin(chosen.map((d) => this.study.createQuiz(d.id, { count: BANK_PER_DOCUMENT }))),
    );
  }

  /** Reopen the customize step for a test taken before, with the settings used then. */
  protected reopen(r: ExamRecord): void {
    this.initial.set(r.settings);
    this.run(r.documents, () => forkJoin(r.ids.map((id) => this.study.quiz(id))));
  }

  private run(names: string[], request: () => ReturnType<typeof forkJoin<QuizDetail[]>>): void {
    this.lastRequest = () => this.run(names, request);
    this.pending.set(names);
    this.bank.set([]);
    this.genError.set(null);
    this.phase.set('generating');
    this.dialog().open();
    request().subscribe({
      next: (bank) => {
        this.bank.set(bank);
        this.phase.set('ready');
      },
      error: (err: HttpErrorResponse) => {
        this.genError.set(typeof err.error?.detail === 'string' ? err.error.detail : null);
        this.phase.set('error');
      },
    });
  }

  protected retry(): void {
    this.lastRequest?.();
  }

  protected level(percent: number): 'low' | 'mid' | 'high' {
    return percent >= 80 ? 'high' : percent >= 50 ? 'mid' : 'low';
  }

  protected minutes(seconds: number): string {
    return `${Math.max(1, Math.round(seconds / 60))} min`;
  }
}
