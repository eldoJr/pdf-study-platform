import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, ElementRef, HostListener, inject, input, signal, untracked, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ChatService, ChatTurn } from '../chat/chat.service';
import { Segment, splitCitations } from '../chat/citations';
import { DocumentsService, PdfDocument } from '../documents/documents.service';
import { BRAND_NAME } from '../shared/brand';
import { Icon } from '../shared/icon/icon';
import { AssistantService } from './assistant.service';
import { Sparkle } from './sparkle';

interface Message {
  id: number;
  role: 'user' | 'assistant';
  text: string;
  segments: Segment[];
  sources: number[];
}

const MAX_HISTORY = 10;
const POS_KEY = 'lumina.assistant.position';
const MARGIN = 8;
/** Pixels a pointer must move before a press counts as a drag rather than a click. */
const DRAG_START = 5;
/** Shift + arrow keys move the button this far, as a keyboard alternative to dragging. */
const KEY_STEP = 32;

interface Offset { x: number; y: number; }
type Target = 'fab' | 'win';
const SUGGESTIONS = ['Hype me up to study this', 'Explain a topic like I just woke up', 'What are the key concepts in this document?'];

/**
 * "Ask Lumina": a floating button that opens a study assistant over any page. Answers come
 * from one document at a time (the chat API works per document); the user picks which.
 */
@Component({
  selector: 'app-assistant',
  imports: [RouterLink, Icon, Sparkle],
  templateUrl: './assistant.html',
  styleUrl: './assistant.scss',
})
export class Assistant {
  private readonly chat = inject(ChatService);
  private readonly router = inject(Router);
  protected readonly docs = inject(DocumentsService);
  private readonly trigger = viewChild<ElementRef<HTMLButtonElement>>('trigger');
  private readonly box = viewChild<ElementRef<HTMLTextAreaElement>>('box');
  private readonly log = viewChild<ElementRef<HTMLElement>>('log');

  /** The document the current page is about, if any; it becomes the default context. */
  readonly pageDocument = input<number | null>(null);
  /** Pages where the button would get in the way (for example while sitting a test). */
  readonly hidden = input(false);

  protected readonly brand = BRAND_NAME;
  protected readonly suggestions = SUGGESTIONS;
  protected readonly open = inject(AssistantService).open;
  protected readonly wide = signal(false);
  protected readonly picker = signal(false);
  protected readonly documentId = signal<number | null>(null);
  protected readonly messages = signal<Message[]>([]);
  protected readonly pending = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly draft = signal('');
  private nextId = 1;
  private lastQuestion = '';

  // ---- dragging: offsets from the default, centred position ----
  protected readonly fabPos = signal<Offset>({ x: 0, y: 0 });
  protected readonly winPos = signal<Offset>({ x: 0, y: 0 });
  protected readonly dragging = signal<Target | null>(null);
  private drag: { target: Target; el: HTMLElement; startX: number; startY: number; from: Offset; moved: boolean } | null = null;
  /** Set after a drag so the click that ends it does not also open the window. */
  private swallowClick = false;

  protected readonly ready = computed(() => this.docs.documents().filter((d) => d.status === 'ready'));
  protected readonly current = computed(() => this.ready().find((d) => d.id === this.documentId()) ?? null);

  constructor() {
    try {
      const saved = JSON.parse(localStorage.getItem(POS_KEY) ?? 'null');
      if (saved?.fab) this.fabPos.set(saved.fab);
      if (saved?.win) this.winPos.set(saved.win);
    } catch {
      // Ignore a broken or blocked store; the default position is fine.
    }
    // Default context: the document on screen, else the most recent ready one.
    effect(() => {
      const onPage = this.pageDocument();
      const ready = this.ready();
      untracked(() => {
        if (onPage && ready.some((d) => d.id === onPage)) this.use(onPage);
        else if (!this.current() && ready.length) this.use(ready[0].id);
      });
    });
    // Opened from elsewhere (a page's "Ask Lumina" button): load documents and focus the box.
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        if (this.docs.status() === 'idle') this.docs.load();
        queueMicrotask(() => setTimeout(() => {
          this.box()?.nativeElement.focus();
          this.reclamp('win');
        }));
      });
    });
    // Keep the newest message in view.
    effect(() => {
      this.messages();
      this.pending();
      untracked(() => queueMicrotask(() => {
        const el = this.log()?.nativeElement;
        if (el) el.scrollTop = el.scrollHeight;
      }));
    });
  }

  protected toggle(): void {
    if (this.swallowClick) {
      this.swallowClick = false;
      return;
    }
    if (this.open()) {
      this.close();
      return;
    }
    this.open.set(true);
  }

  protected close(): void {
    this.open.set(false);
    this.picker.set(false);
    queueMicrotask(() => setTimeout(() => this.trigger()?.nativeElement.focus()));
  }

  // ---- dragging ----
  protected onPointerDown(event: PointerEvent, target: Target): void {
    if (event.button !== 0) return;
    // In the window, only the empty part of the header is a handle; its buttons stay buttons.
    if (target === 'win' && (event.target as HTMLElement).closest('button, a, input, textarea')) return;
    const el = (target === 'fab' ? event.currentTarget : (event.currentTarget as HTMLElement).closest('.win')) as HTMLElement;
    this.drag = { target, el, startX: event.clientX, startY: event.clientY, from: (target === 'fab' ? this.fabPos : this.winPos)(), moved: false };
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  }

  protected onPointerMove(event: PointerEvent): void {
    const d = this.drag;
    if (!d) return;
    const dx = event.clientX - d.startX;
    const dy = event.clientY - d.startY;
    if (!d.moved && Math.abs(dx) + Math.abs(dy) < DRAG_START) return;
    if (!d.moved) {
      d.moved = true;
      this.dragging.set(d.target);
    }
    event.preventDefault();
    this.place(d.target, d.el, { x: d.from.x + dx, y: d.from.y + dy });
  }

  protected onPointerUp(): void {
    const d = this.drag;
    this.drag = null;
    this.dragging.set(null);
    if (d?.moved) {
      if (d.target === 'fab') {
        this.swallowClick = true;
        // Browsers fire that click right after pointerup; if one never comes, do not eat the next real click.
        setTimeout(() => (this.swallowClick = false), 0);
      }
      this.save();
    }
  }

  /** Shift + arrow keys move the button without a mouse. */
  protected onFabKey(event: KeyboardEvent): void {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!step || !event.shiftKey) return;
    event.preventDefault();
    const pos = this.fabPos();
    this.place('fab', event.currentTarget as HTMLElement, { x: pos.x + step[0] * KEY_STEP, y: pos.y + step[1] * KEY_STEP });
    this.save();
  }

  /** Put the button or window at an offset, kept fully on screen and below the top bar. */
  private place(target: Target, el: HTMLElement, wanted: Offset): void {
    const pos = target === 'fab' ? this.fabPos : this.winPos;
    const now = pos();
    const rect = el.getBoundingClientRect();
    const baseLeft = rect.left - now.x;
    const baseTop = rect.top - now.y;
    const top = (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) * 3.25 + MARGIN;
    const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));
    pos.set({
      x: Math.round(clamp(wanted.x, MARGIN - baseLeft, innerWidth - MARGIN - rect.width - baseLeft)),
      y: Math.round(clamp(wanted.y, top - baseTop, innerHeight - MARGIN - rect.height - baseTop)),
    });
  }

  /** After a resize, or when the window opens bigger, pull things back on screen. */
  @HostListener('window:resize')
  protected onResize(): void {
    this.reclamp('fab');
    this.reclamp('win');
  }

  private reclamp(target: Target): void {
    const el = document.querySelector<HTMLElement>(target === 'fab' ? 'app-assistant .fab' : 'app-assistant .win');
    if (el) this.place(target, el, (target === 'fab' ? this.fabPos : this.winPos)());
  }

  protected resetPosition(): void {
    this.fabPos.set({ x: 0, y: 0 });
    this.winPos.set({ x: 0, y: 0 });
    this.save();
  }

  private save(): void {
    try {
      localStorage.setItem(POS_KEY, JSON.stringify({ fab: this.fabPos(), win: this.winPos() }));
    } catch {
      // The position still applies for this visit.
    }
  }

  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    if (this.picker()) this.picker.set(false);
    else if (this.open()) this.close();
  }

  /** Switch the document the answers come from. A new document starts a new conversation. */
  protected use(id: number): void {
    if (id !== this.documentId()) {
      this.documentId.set(id);
      this.newChat();
    }
    this.picker.set(false);
  }

  protected pick(d: PdfDocument): void {
    this.use(d.id);
    this.box()?.nativeElement.focus();
  }

  protected newChat(): void {
    this.messages.set([]);
    this.error.set(null);
    this.lastQuestion = '';
  }

  protected onInput(event: Event): void {
    this.draft.set((event.target as HTMLTextAreaElement).value);
  }

  protected onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      this.send();
    }
  }

  protected send(text = this.draft()): void {
    const question = text.trim();
    const doc = this.current();
    if (!question || this.pending()) return;
    if (!doc) {
      this.picker.set(true);
      return;
    }
    const history: ChatTurn[] = this.messages().slice(-MAX_HISTORY).map((m) => ({ role: m.role, content: m.text }));
    this.lastQuestion = question;
    this.error.set(null);
    this.messages.update((list) => [...list, this.message('user', question, [], 0)]);
    this.draft.set('');
    const box = this.box()?.nativeElement;
    if (box) box.value = '';
    this.pending.set(true);
    this.chat.ask(doc.id, question, history).subscribe({
      next: (reply) => {
        this.pending.set(false);
        // The user may have switched documents while waiting; drop answers for the old one.
        if (this.documentId() !== doc.id) return;
        const pages = [...new Set(reply.sources.map((s) => s.page))];
        this.messages.update((list) => [...list, this.message('assistant', reply.answer, pages, doc.page_count ?? 0)]);
      },
      error: (err: HttpErrorResponse) => {
        this.pending.set(false);
        const detail = typeof err.error?.detail === 'string' ? err.error.detail : null;
        this.error.set(err.status === 0 ? 'We could not reach the server. Check your connection and try again.' : (detail ?? 'Something went wrong. Please try again.'));
      },
    });
  }

  protected retry(): void {
    this.messages.update((list) => list.slice(0, -1));
    this.send(this.lastQuestion);
  }

  /** Citations open the document at that page. */
  protected goTo(page: number): void {
    const doc = this.current();
    if (!doc) return;
    // Already looking at this document: jump without hiding the conversation.
    if (this.pageDocument() !== doc.id && !this.wide()) this.close();
    void this.router.navigate(['/documents', doc.id], { queryParams: { page } });
  }

  private message(role: Message['role'], text: string, sources: number[], pages: number): Message {
    return {
      id: this.nextId++,
      role,
      text,
      segments: role === 'assistant' ? splitCitations(text, pages) : [{ kind: 'text', text }],
      sources: sources.filter((p) => p >= 1 && p <= pages),
    };
  }
}
