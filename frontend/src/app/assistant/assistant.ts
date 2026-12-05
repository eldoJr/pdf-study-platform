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
import { AiOrb } from '../shared/ai-orb/ai-orb';

interface Message {
  id: number;
  role: 'user' | 'assistant';
  text: string;
  segments: Segment[];
  sources: number[];
}

const MAX_HISTORY = 10;
/** The server accepts history turns up to 4000 characters. */
const MAX_TURN = 4000;
const POS_KEY = 'lumina.assistant.position';
const MARGIN = 8;
/** Pixels a pointer must move before a press counts as a drag rather than a click. */
const DRAG_START = 5;
/** Shift + arrow keys move the button this far, as a keyboard alternative to dragging. */
const KEY_STEP = 32;

interface Offset { x: number; y: number; }
/** The window's box on screen, in CSS pixels. */
interface Rect { x: number; y: number; w: number; h: number; }
/** Which edges a gesture moves: all four for a move, one or two for a resize. */
type Edge = 'move' | 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
const MIN_W = 320;
const MIN_H = 360;
const DEFAULT_W = 640;
const DEFAULT_H = 608;
const SUGGESTIONS = ['Hype me up to study this', 'Explain a topic like I just woke up', 'What are the key concepts in this document?'];

/**
 * "Ask Lumina": a floating button that opens a study assistant over any page. Answers come
 * from one document at a time (the chat API works per document); the user picks which.
 */
@Component({
  selector: 'app-assistant',
  imports: [AiOrb, RouterLink, Icon, Sparkle],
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

  // ---- the button: an offset from its default, centred position ----
  protected readonly fabPos = signal<Offset>({ x: 0, y: 0 });
  protected readonly fabDragging = signal(false);
  private fabDrag: { el: HTMLElement; startX: number; startY: number; from: Offset; moved: boolean } | null = null;
  /** Set after a drag so the click that ends it does not also open the window. */
  private swallowClick = false;

  // ---- the window: an explicit box, moved by its header and resized from any edge ----
  protected readonly win = signal<Rect | null>(null);
  /** The box to go back to when leaving the expanded size. */
  private normal: Rect | null = null;
  protected readonly gesture = signal<Edge | null>(null);
  private winDrag: { edge: Edge; startX: number; startY: number; from: Rect; moved: boolean } | null = null;
  protected readonly edges: Edge[] = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];

  protected readonly ready = computed(() => this.docs.documents().filter((d) => d.status === 'ready'));
  protected readonly current = computed(() => this.ready().find((d) => d.id === this.documentId()) ?? null);

  constructor() {
    try {
      const saved = JSON.parse(localStorage.getItem(POS_KEY) ?? 'null');
      if (saved?.fab) this.fabPos.set(saved.fab);
      if (saved?.win?.w) this.win.set(saved.win);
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
          this.win.set(this.fit(this.win() ?? this.defaultRect()));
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

  // ---- dragging the button ----
  protected onFabDown(event: PointerEvent): void {
    if (event.button !== 0) return;
    this.fabDrag = { el: event.currentTarget as HTMLElement, startX: event.clientX, startY: event.clientY, from: this.fabPos(), moved: false };
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  }

  protected onFabMove(event: PointerEvent): void {
    const d = this.fabDrag;
    if (!d) return;
    const dx = event.clientX - d.startX;
    const dy = event.clientY - d.startY;
    if (!d.moved && Math.abs(dx) + Math.abs(dy) < DRAG_START) return;
    d.moved = true;
    this.fabDragging.set(true);
    event.preventDefault();
    this.placeFab(d.el, { x: d.from.x + dx, y: d.from.y + dy });
  }

  protected onFabUp(): void {
    const d = this.fabDrag;
    this.fabDrag = null;
    this.fabDragging.set(false);
    if (!d?.moved) return;
    this.swallowClick = true;
    // Browsers fire that click right after pointerup; if one never comes, do not eat the next real click.
    setTimeout(() => (this.swallowClick = false), 0);
    this.save();
  }

  /** Shift + arrow keys move the button without a mouse. */
  protected onFabKey(event: KeyboardEvent): void {
    const step = this.arrow(event);
    if (!step || !event.shiftKey) return;
    event.preventDefault();
    const pos = this.fabPos();
    this.placeFab(event.currentTarget as HTMLElement, { x: pos.x + step[0] * KEY_STEP, y: pos.y + step[1] * KEY_STEP });
    this.save();
  }

  /** Put the button at an offset, kept fully on screen and below the top bar. */
  private placeFab(el: HTMLElement, wanted: Offset): void {
    const now = this.fabPos();
    const rect = el.getBoundingClientRect();
    const baseLeft = rect.left - now.x;
    const baseTop = rect.top - now.y;
    this.fabPos.set({
      x: Math.round(this.clamp(wanted.x, MARGIN - baseLeft, innerWidth - MARGIN - rect.width - baseLeft)),
      y: Math.round(this.clamp(wanted.y, this.topLimit() - baseTop, innerHeight - MARGIN - rect.height - baseTop)),
    });
  }

  // ---- moving and resizing the window ----
  protected onWinDown(event: PointerEvent, edge: Edge): void {
    if (event.button !== 0) return;
    // On the header, only the empty part moves the window; its buttons stay buttons.
    if (edge === 'move' && (event.target as HTMLElement).closest('button, a, input, textarea')) return;
    const from = this.win() ?? this.defaultRect();
    this.winDrag = { edge, startX: event.clientX, startY: event.clientY, from, moved: false };
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    if (edge !== 'move') event.preventDefault();
  }

  protected onWinMove(event: PointerEvent): void {
    const d = this.winDrag;
    if (!d) return;
    const dx = event.clientX - d.startX;
    const dy = event.clientY - d.startY;
    if (!d.moved && d.edge === 'move' && Math.abs(dx) + Math.abs(dy) < DRAG_START) return;
    if (!d.moved) {
      d.moved = true;
      this.gesture.set(d.edge);
      this.wide.set(false); // a manual size replaces the expanded one
    }
    event.preventDefault();
    this.win.set(this.apply(d.from, d.edge, dx, dy));
  }

  protected onWinUp(): void {
    const d = this.winDrag;
    this.winDrag = null;
    this.gesture.set(null);
    if (d?.moved) {
      this.normal = this.win();
      this.save();
    }
  }

  /** Arrow keys on a resize handle resize the window (Shift for bigger steps). */
  protected onEdgeKey(event: KeyboardEvent, edge: Edge): void {
    const step = this.arrow(event);
    if (!step) return;
    event.preventDefault();
    const by = event.shiftKey ? KEY_STEP * 2 : KEY_STEP / 2;
    this.wide.set(false);
    this.win.set(this.apply(this.win() ?? this.defaultRect(), edge, step[0] * by, step[1] * by));
    this.normal = this.win();
    this.save();
  }

  /** Expand to fill the page area, or go back to the size it had before. */
  protected toggleWide(): void {
    if (this.wide()) {
      this.wide.set(false);
      this.win.set(this.fit(this.normal ?? this.defaultRect()));
    } else {
      this.normal = this.win() ?? this.defaultRect();
      this.wide.set(true);
      const area = this.area();
      this.win.set({ x: area.left, y: area.top, w: area.right - area.left, h: area.bottom - area.top });
    }
    this.save();
  }

  /** Double-clicking the header puts the button and window back where they started. */
  protected resetPosition(): void {
    this.fabPos.set({ x: 0, y: 0 });
    this.wide.set(false);
    this.normal = null;
    this.win.set(this.defaultRect());
    this.save();
  }

  /** Move or resize from a starting box, keeping a minimum size and the box on screen. */
  private apply(from: Rect, edge: Edge, dx: number, dy: number): Rect {
    const area = this.area();
    if (edge === 'move') return this.fit({ ...from, x: from.x + dx, y: from.y + dy });
    let { x, y, w, h } = from;
    const right = x + w;
    const bottom = y + h;
    if (edge.includes('e')) w = this.clamp(w + dx, MIN_W, area.right - x);
    if (edge.includes('s')) h = this.clamp(h + dy, MIN_H, area.bottom - y);
    if (edge.includes('w')) {
      x = this.clamp(x + dx, area.left, right - MIN_W);
      w = right - x;
    }
    if (edge.includes('n')) {
      y = this.clamp(y + dy, area.top, bottom - MIN_H);
      h = bottom - y;
    }
    return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
  }

  /** Shrink the box if the screen got smaller, then slide it fully into view. */
  private fit(r: Rect): Rect {
    const area = this.area();
    const w = this.clamp(r.w, Math.min(MIN_W, area.right - area.left), area.right - area.left);
    const h = this.clamp(r.h, Math.min(MIN_H, area.bottom - area.top), area.bottom - area.top);
    return {
      x: Math.round(this.clamp(r.x, area.left, area.right - w)),
      y: Math.round(this.clamp(r.y, area.top, area.bottom - h)),
      w: Math.round(w),
      h: Math.round(h),
    };
  }

  /** Centred over the page area (right of the sidebar), sitting near the bottom. */
  private defaultRect(): Rect {
    const area = this.area();
    const side = this.sideOffset();
    const w = Math.min(DEFAULT_W, area.right - Math.max(area.left, side + MARGIN));
    const h = Math.min(DEFAULT_H, area.bottom - area.top);
    return this.fit({ x: side + (innerWidth - side - w) / 2, y: area.bottom - h, w, h });
  }

  /** Where the window may go: the viewport minus a small margin, below the top bar. */
  private area(): { left: number; top: number; right: number; bottom: number } {
    return { left: MARGIN, top: this.topLimit(), right: innerWidth - MARGIN, bottom: innerHeight - MARGIN };
  }

  private topLimit(): number {
    return (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) * 3.25 + MARGIN;
  }

  private sideOffset(): number {
    const shell = document.querySelector('.shell');
    const value = shell ? getComputedStyle(shell).getPropertyValue('--side-offset').trim() : '';
    if (!value) return 0;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    return value.endsWith('rem') ? parseFloat(value) * rem : parseFloat(value) || 0;
  }

  private arrow(event: KeyboardEvent): [number, number] | null {
    return ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[event.key] ?? null;
  }

  private clamp(v: number, lo: number, hi: number): number {
    return Math.min(Math.max(v, lo), Math.max(lo, hi));
  }

  /** After a browser resize, pull the button and window back on screen. */
  @HostListener('window:resize')
  protected onResize(): void {
    const fab = document.querySelector<HTMLElement>('app-assistant .fab');
    if (fab) this.placeFab(fab, this.fabPos());
    const r = this.win();
    if (!r) return;
    if (this.wide()) {
      const area = this.area();
      this.win.set({ x: area.left, y: area.top, w: area.right - area.left, h: area.bottom - area.top });
    } else {
      this.win.set(this.fit(r));
    }
  }

  private save(): void {
    try {
      localStorage.setItem(POS_KEY, JSON.stringify({ fab: this.fabPos(), win: this.wide() ? this.normal : this.win() }));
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
    const history: ChatTurn[] = this.messages().slice(-MAX_HISTORY).map((m) => ({ role: m.role, content: m.text.slice(0, MAX_TURN) }));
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
