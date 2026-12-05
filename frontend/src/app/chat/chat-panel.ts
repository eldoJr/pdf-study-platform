import { HttpErrorResponse } from '@angular/common/http';
import { Component, ElementRef, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { Icon } from '../shared/icon/icon';
import { ChatReply, ChatService, ChatTurn } from './chat.service';
import { Segment, splitCitations } from './citations';

interface Message {
  id: number;
  role: 'user' | 'assistant';
  text: string;
  segments: Segment[];
  /** Pages the answer drew on, most relevant first. */
  sources: number[];
  scope: ChatReply['scope'];
}

const MAX_HISTORY = 10;

export const SUGGESTIONS = [
  'Summarize this document in a few paragraphs',
  'What are the key terms I should know?',
  'What are the main ideas on page 1?',
];

@Component({
  selector: 'app-chat-panel',
  imports: [Icon],
  templateUrl: './chat-panel.html',
  styleUrl: './chat-panel.scss',
})
export class ChatPanel {
  readonly documentId = input.required<number>();
  readonly pageCount = input.required<number>();
  /** Fired when the user clicks a page citation. */
  readonly cite = output<number>();

  private readonly chat = inject(ChatService);
  private readonly log = viewChild<ElementRef<HTMLElement>>('log');
  private readonly box = viewChild<ElementRef<HTMLTextAreaElement>>('box');
  private nextId = 1;

  protected readonly suggestions = SUGGESTIONS;
  protected readonly messages = signal<Message[]>([]);
  protected readonly pending = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly draft = signal('');
  private lastQuestion = '';

  constructor() {
    // A different document means a different conversation.
    effect(() => {
      this.documentId();
      untracked(() => {
        this.messages.set([]);
        this.error.set(null);
        this.pending.set(false);
      });
    });

    // Keep the newest message in view.
    effect(() => {
      this.messages();
      this.pending();
      untracked(() =>
        queueMicrotask(() => {
          const el = this.log()?.nativeElement;
          if (el) el.scrollTop = el.scrollHeight;
        }),
      );
    });
  }

  protected onInput(event: Event): void {
    this.draft.set((event.target as HTMLTextAreaElement).value);
  }

  protected onKeydown(event: KeyboardEvent): void {
    // Enter sends, Shift+Enter adds a line. Ignore Enter that confirms IME composition.
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      this.send();
    }
  }

  protected send(text = this.draft()): void {
    const question = text.trim();
    if (!question || this.pending()) return;

    const history: ChatTurn[] = this.messages()
      .slice(-MAX_HISTORY)
      .map((m) => ({ role: m.role, content: m.text }));

    this.lastQuestion = question;
    this.error.set(null);
    this.messages.update((list) => [...list, this.toMessage('user', question, [], 'excerpts')]);
    this.draft.set('');
    const box = this.box()?.nativeElement;
    if (box) box.value = '';

    this.pending.set(true);
    this.chat.ask(this.documentId(), question, history).subscribe({
      next: (reply) => {
        this.pending.set(false);
        const pages = [...new Set(reply.sources.map((s) => s.page))];
        this.messages.update((list) => [...list, this.toMessage('assistant', reply.answer, pages, reply.scope)]);
      },
      error: (err: HttpErrorResponse) => {
        this.pending.set(false);
        this.error.set(this.messageFor(err));
      },
    });
  }

  /** Start over with an empty conversation. */
  protected clear(): void {
    this.messages.set([]);
    this.error.set(null);
    this.lastQuestion = '';
    this.box()?.nativeElement.focus();
  }

  protected retry(): void {
    // The failed question is already in the list; drop it so it is not sent twice.
    this.messages.update((list) => list.slice(0, -1));
    this.send(this.lastQuestion);
  }

  protected goTo(page: number): void {
    this.cite.emit(page);
  }

  private toMessage(role: Message['role'], text: string, sources: number[], scope: Message['scope']): Message {
    return {
      id: this.nextId++,
      role,
      text,
      segments: role === 'assistant' ? splitCitations(text, this.pageCount()) : [{ kind: 'text', text }],
      sources: sources.filter((p) => p >= 1 && p <= this.pageCount()),
      scope,
    };
  }

  private messageFor(err: HttpErrorResponse): string {
    const detail = typeof err.error?.detail === 'string' ? err.error.detail : null;
    if (err.status === 502 || err.status === 503 || err.status === 409) return detail ?? 'Chat is unavailable right now.';
    if (err.status === 0) return 'We could not reach the server. Check your connection and try again.';
    return 'Something went wrong. Please try again.';
  }
}
