import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';

export interface BookCard {
  slug: string;
  subject: string;
  title: string;
  edition: string;
  authors: string;
  isbn: string | null;
  more_isbns: number;
  solutions_count: number;
}

export interface Step {
  title: string;
  text: string;
  math?: string;
}

export interface Exercise {
  id: string;
  number: number;
  problem: string;
  steps: Step[];
  result: string;
  verified: boolean;
}

export interface Section {
  number: string;
  title: string;
  exercises: Exercise[];
}

export interface Chapter {
  number: number;
  title: string;
  sections: Section[];
}

export interface BookDetail extends BookCard {
  chapters: Chapter[];
}

@Injectable({ providedIn: 'root' })
export class WorkedAnswersService {
  private readonly http = inject(HttpClient);

  catalog(): Observable<BookCard[]> {
    return this.http.get<BookCard[]>('/api/worked-answers/catalog');
  }

  book(slug: string): Observable<BookDetail> {
    return this.http.get<BookDetail>(`/api/worked-answers/books/${slug}`);
  }

  /** The signed-in user's votes in one book, by exercise id. */
  myFeedback(slug: string): Observable<Record<string, boolean>> {
    return this.http.get<Record<string, boolean>>(`/api/worked-answers/books/${slug}/feedback`);
  }
  saveFeedback(slug: string, exerciseId: string, helpful: boolean): Observable<void> {
    return this.http.post<void>(`/api/worked-answers/books/${slug}/exercises/${exerciseId}/feedback`, { helpful });
  }
}
