import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface ChatSource {
  page: number;
  text: string;
  score: number;
}

export interface ChatReply {
  answer: string;
  sources: ChatSource[];
  /** How the excerpts were chosen: similar passages, named pages, or a sample of the whole document. */
  scope: 'excerpts' | 'pages' | 'overview';
}

@Injectable({ providedIn: 'root' })
export class ChatService {
  private readonly http = inject(HttpClient);

  ask(documentId: number, message: string, history: ChatTurn[]): Observable<ChatReply> {
    return this.http.post<ChatReply>(`/api/documents/${documentId}/chat`, { message, history });
  }
}
