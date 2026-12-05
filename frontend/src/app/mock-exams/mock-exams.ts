import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, ElementRef, inject, OnInit, signal, viewChild } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, concatMap, EMPTY, forkJoin, from, map, Observable, tap } from 'rxjs';
import { DocumentsService, MAX_UPLOAD_BYTES, PdfDocument } from '../documents/documents.service';
import { formatDate } from '../shared/format';
import { Icon } from '../shared/icon/icon';
import { FlashcardSet } from '../study/models';
import { StudyService } from '../study/study.service';
import { Bank, bankFromQuizzes, bankFromSets, Source } from './bank';
import { CustomizeDialog } from './customize-dialog';
import { ExamSettings, PracticeTestRecord } from './history';
import { textToPdf } from './text-to-pdf';
import { AiOrb } from '../shared/ai-orb/ai-orb';

const MAX_PICK = 5;
/** The most questions the server writes per document. The bank is generated at the maximum. */
const BANK_PER_DOCUMENT = 20;
const MIN_PASTE = 200;
const MAX_PASTE = 50_000;

/** Practice tests: choose or add materials, generate a question bank, customize, take it. */
@Component({
  selector: 'app-mock-exams',
  imports: [AiOrb, RouterLink, Icon, CustomizeDialog],
  templateUrl: './mock-exams.html',
  styleUrl: './mock-exams.scss',
})
export class MockExams implements OnInit {
  private readonly study = inject(StudyService);
  protected readonly docs = inject(DocumentsService);
  private readonly route = inject(ActivatedRoute);
  private readonly dialog = viewChild.required(CustomizeDialog);
  private readonly fileInput = viewChild.required<ElementRef<HTMLInputElement>>('file');
  private readonly pasteDialog = viewChild.required<ElementRef<HTMLDialogElement>>('pasteDlg');
  private readonly driveDialog = viewChild.required<ElementRef<HTMLDialogElement>>('driveDlg');
  private readonly list = viewChild<ElementRef<HTMLElement>>('list');

  protected readonly maxPick = MAX_PICK;
  protected readonly minPaste = MIN_PASTE;
  protected readonly maxPaste = MAX_PASTE;
  protected readonly date = formatDate;
  protected readonly tab = signal<Source>('docs');
  protected readonly query = signal('');
  protected readonly recent = signal<PracticeTestRecord[]>([]);

  // ---- materials ----
  protected readonly sets = signal<FlashcardSet[]>([]);
  protected readonly setsState = signal<'loading' | 'ready' | 'error'>('loading');
  protected readonly pickedDocs = signal<ReadonlySet<number>>(new Set());
  protected readonly pickedSets = signal<ReadonlySet<number>>(new Set());

  protected readonly visibleDocs = computed(() => this.filter(this.docs.documents(), (d) => d.title));
  protected readonly visibleSets = computed(() => this.filter(this.sets(), (s) => `${s.title} ${s.document_title}`));
  protected readonly chosenDocs = computed(() => this.docs.documents().filter((d) => d.status === 'ready' && this.pickedDocs().has(d.id)));
  protected readonly chosenSets = computed(() => this.sets().filter((s) => this.pickedSets().has(s.id)));
  protected readonly chosen = computed(() =>
    this.tab() === 'docs' ? this.chosenDocs().map((d) => ({ id: d.id, title: d.title })) : this.chosenSets().map((s) => ({ id: s.id, title: s.title })),
  );

  // ---- upload and paste ----
  protected readonly uploading = signal<{ name: string; percent: number } | null>(null);
  protected readonly uploadError = signal<string | null>(null);
  protected readonly dragging = signal(false);
  protected readonly pasteTitle = signal('');
  protected readonly pasteText = signal('');
  protected readonly pasteError = signal<string | null>(null);
  protected readonly pasteBusy = signal(false);

  // ---- generate / customize ----
  protected readonly bank = signal<Bank | null>(null);
  protected readonly phase = signal<'generating' | 'ready' | 'error'>('generating');
  protected readonly genError = signal<string | null>(null);
  protected readonly pending = signal<string[]>([]);
  protected readonly initial = signal<ExamSettings | null>(null);
  private lastRun: (() => void) | null = null;

  ngOnInit(): void {
    // Coming from a document page (?doc=12): start with that document selected.
    const doc = Number(this.route.snapshot.queryParamMap.get('doc'));
    if (Number.isInteger(doc) && doc > 0) this.pickedDocs.set(new Set([doc]));
    this.docs.load();
    this.loadSets();
    this.loadRecent();
  }

  protected readonly recentState = signal<'loading' | 'ready' | 'error'>('loading');

  protected loadRecent(): void {
    this.recentState.set('loading');
    this.study.practiceTests(5).subscribe({
      next: (records) => {
        this.recent.set(records);
        this.recentState.set('ready');
      },
      error: () => this.recentState.set('error'),
    });
  }

  protected removeRecent(r: PracticeTestRecord, event: Event): void {
    event.stopPropagation();
    this.recent.update((list) => list.filter((x) => x.id !== r.id));
    this.study.deletePracticeTest(r.id).subscribe({ error: () => this.loadRecent() });
  }

  protected loadSets(): void {
    this.setsState.set('loading');
    this.study.flashcardSets().subscribe({
      next: (sets) => {
        this.sets.set(sets);
        this.setsState.set('ready');
      },
      error: () => this.setsState.set('error'),
    });
  }

  private filter<T>(list: T[], text: (item: T) => string): T[] {
    const q = this.query().trim().toLowerCase();
    return q ? list.filter((item) => text(item).toLowerCase().includes(q)) : list;
  }

  // ---- source options ----
  protected chooseFiles(): void {
    this.fileInput().nativeElement.click();
  }

  protected showSets(): void {
    this.tab.set('sets');
    this.query.set('');
    this.list()?.nativeElement.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  }

  protected openPaste(): void {
    this.pasteError.set(null);
    this.pasteDialog().nativeElement.showModal();
  }

  protected closePaste(): void {
    if (!this.pasteBusy()) this.pasteDialog().nativeElement.close();
  }

  protected openDrive(): void {
    this.driveDialog().nativeElement.showModal();
  }

  protected closeDrive(): void {
    this.driveDialog().nativeElement.close();
  }

  // ---- selection ----
  protected setTab(tab: Source): void {
    this.tab.set(tab);
    this.query.set('');
  }

  protected docPickable(d: PdfDocument): boolean {
    return d.status === 'ready' && (this.pickedDocs().has(d.id) || this.pickedDocs().size < MAX_PICK);
  }

  protected setPickable(s: FlashcardSet): boolean {
    return s.total > 0 && (this.pickedSets().has(s.id) || this.pickedSets().size < MAX_PICK);
  }

  protected toggleDoc(d: PdfDocument): void {
    if (this.docPickable(d)) this.pickedDocs.update((p) => this.flip(p, d.id));
  }

  protected toggleSet(s: FlashcardSet): void {
    if (this.setPickable(s)) this.pickedSets.update((p) => this.flip(p, s.id));
  }

  protected remove(id: number): void {
    (this.tab() === 'docs' ? this.pickedDocs : this.pickedSets).update((p) => this.flip(p, id));
  }

  protected clear(): void {
    (this.tab() === 'docs' ? this.pickedDocs : this.pickedSets).set(new Set());
  }

  private flip(set: ReadonlySet<number>, id: number): Set<number> {
    const next = new Set(set);
    if (!next.delete(id)) next.add(id);
    return next;
  }

  protected docMeta(d: PdfDocument): string {
    if (d.status === 'processing') return d.progress_total ? `Reading pages ${d.progress_done ?? 0} of ${d.progress_total}…` : 'Processing…';
    if (d.status === 'no_text') return 'No readable text';
    if (d.status === 'failed') return 'Failed to process';
    return [d.page_count ? `${d.page_count} pages` : null, `Added ${this.date(d.created_at)}`].filter(Boolean).join(' · ');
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
    const pdfs = files.filter((f) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf');
    if (pdfs.length < files.length) this.uploadError.set('Only PDF files can be uploaded.');
    const tooBig = pdfs.find((f) => f.size > MAX_UPLOAD_BYTES);
    if (tooBig) {
      this.uploadError.set(`${tooBig.name} is larger than ${MAX_UPLOAD_BYTES / (1024 * 1024)} MB.`);
      return;
    }
    if (!pdfs.length) return;
    this.tab.set('docs');
    from(pdfs)
      .pipe(concatMap((file) => this.send(file)))
      .subscribe({ complete: () => this.uploading.set(null) });
  }

  private send(file: File): Observable<unknown> {
    return this.docs.upload(file).pipe(
      tap((e) => this.uploading.set(e.kind === 'progress' ? { name: file.name, percent: e.percent } : null)),
      catchError((err: HttpErrorResponse) => {
        this.uploading.set(null);
        this.uploadError.set(typeof err.error?.detail === 'string' ? err.error.detail : `We could not upload ${file.name}.`);
        return EMPTY;
      }),
    );
  }

  // ---- paste text ----
  protected savePaste(): void {
    const title = this.pasteTitle().trim() || 'Pasted notes';
    const text = this.pasteText().trim();
    if (text.length < MIN_PASTE) {
      this.pasteError.set(`Paste at least ${MIN_PASTE} characters so there is enough to write questions from.`);
      return;
    }
    this.pasteBusy.set(true);
    this.pasteError.set(null);
    const file = new File([textToPdf(title, text)], `${title.replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 80)}.pdf`, { type: 'application/pdf' });
    this.docs.upload(file).subscribe({
      next: (e) => {
        if (e.kind !== 'done') return;
        this.pasteBusy.set(false);
        this.pasteDialog().nativeElement.close();
        this.pasteTitle.set('');
        this.pasteText.set('');
        this.tab.set('docs');
      },
      error: (err: HttpErrorResponse) => {
        this.pasteBusy.set(false);
        this.pasteError.set(typeof err.error?.detail === 'string' ? err.error.detail : 'We could not save your text. Please try again.');
      },
    });
  }

  // ---- generate ----
  protected generate(): void {
    this.initial.set(null);
    if (this.tab() === 'docs') {
      const docs = this.chosenDocs();
      if (!docs.length) return;
      this.run(docs.map((d) => d.title), () =>
        forkJoin(docs.map((d) => this.study.createQuiz(d.id, { count: BANK_PER_DOCUMENT }))).pipe(map(bankFromQuizzes)),
      );
    } else {
      const sets = this.chosenSets();
      if (!sets.length) return;
      this.run(sets.map((s) => s.title), () => forkJoin(sets.map((s) => this.study.flashcardSet(s.id))).pipe(map(bankFromSets)));
    }
  }

  /** Reopen the customize step for a test taken before, with the settings used then. */
  protected reopen(r: PracticeTestRecord): void {
    this.initial.set(r.settings);
    this.run(r.titles, () =>
      r.source === 'sets'
        ? forkJoin(r.ids.map((id) => this.study.flashcardSet(id))).pipe(map(bankFromSets))
        : forkJoin(r.ids.map((id) => this.study.quiz(id))).pipe(map(bankFromQuizzes)),
    );
  }

  private run(names: string[], request: () => Observable<Bank>): void {
    this.lastRun = () => this.run(names, request);
    this.pending.set(names);
    this.bank.set(null);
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
    this.lastRun?.();
  }

  protected level(percent: number): 'low' | 'mid' | 'high' {
    return percent >= 80 ? 'high' : percent >= 50 ? 'mid' : 'low';
  }

  protected minutes(seconds: number): string {
    return `${Math.max(1, Math.round(seconds / 60))} min`;
  }
}
