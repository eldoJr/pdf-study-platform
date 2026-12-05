import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import {
  Attempt,
  Flashcard,
  FlashcardSet,
  FlashcardSetDetail,
  Overview,
  PageRange,
  Quiz,
  QuizDetail,
  Summary,
  SummaryItem,
} from './models';

/** Everything the study pages ask the server for. */
@Injectable({ providedIn: 'root' })
export class StudyService {
  private readonly http = inject(HttpClient);

  overview(): Observable<Overview> {
    return this.http.get<Overview>('/api/overview');
  }

  // ---- summaries ----
  summaries(): Observable<SummaryItem[]> {
    return this.http.get<SummaryItem[]>('/api/summaries');
  }
  summary(id: number): Observable<Summary> {
    return this.http.get<Summary>(`/api/summaries/${id}`);
  }
  createSummary(documentId: number, body: PageRange & { length: 'short' | 'detailed' }): Observable<Summary> {
    return this.http.post<Summary>(`/api/documents/${documentId}/summaries`, body);
  }
  deleteSummary(id: number): Observable<void> {
    return this.http.delete<void>(`/api/summaries/${id}`);
  }

  // ---- flashcards ----
  flashcardSets(): Observable<FlashcardSet[]> {
    return this.http.get<FlashcardSet[]>('/api/flashcard-sets');
  }
  flashcardSet(id: number): Observable<FlashcardSetDetail> {
    return this.http.get<FlashcardSetDetail>(`/api/flashcard-sets/${id}`);
  }
  createFlashcardSet(documentId: number, body: PageRange & { count: number }): Observable<FlashcardSetDetail> {
    return this.http.post<FlashcardSetDetail>(`/api/documents/${documentId}/flashcard-sets`, body);
  }
  markCard(cardId: number, known: boolean): Observable<Flashcard> {
    return this.http.patch<Flashcard>(`/api/flashcards/${cardId}`, { known });
  }
  resetFlashcardSet(id: number): Observable<FlashcardSetDetail> {
    return this.http.post<FlashcardSetDetail>(`/api/flashcard-sets/${id}/reset`, {});
  }
  deleteFlashcardSet(id: number): Observable<void> {
    return this.http.delete<void>(`/api/flashcard-sets/${id}`);
  }
  saveMatchResult(setId: number, elapsed_ms: number, misses: number): Observable<void> {
    return this.http.post<void>(`/api/flashcard-sets/${setId}/match-results`, { elapsed_ms, misses });
  }
  matchBest(setId: number): Observable<{ best_ms: number | null }> {
    return this.http.get<{ best_ms: number | null }>(`/api/flashcard-sets/${setId}/match-results/best`);
  }

  // ---- practice tests ----
  savePracticeTest(record: {
    source: string; ids: number[]; title: string; titles: string[];
    settings: { questions: number; minutes: number; formats: string[] };
    questions: number; score: number; percent: number; seconds: number; taken_at: string;
  }): Observable<void> {
    return this.http.post<void>('/api/practice-tests', record);
  }
  practiceTests(limit = 30): Observable<Array<{
    id: number; source: string; ids: number[]; title: string; titles: string[];
    settings: { questions: number; minutes: number; formats: string[] };
    questions: number; score: number; percent: number; seconds: number; taken_at: string;
  }>> {
    return this.http.get<any[]>('/api/practice-tests', { params: { limit } });
  }

  // ---- quizzes ----
  quizzes(): Observable<Quiz[]> {
    return this.http.get<Quiz[]>('/api/quizzes');
  }
  quiz(id: number): Observable<QuizDetail> {
    return this.http.get<QuizDetail>(`/api/quizzes/${id}`);
  }
  createQuiz(documentId: number, body: PageRange & { count: number }): Observable<QuizDetail> {
    return this.http.post<QuizDetail>(`/api/documents/${documentId}/quizzes`, body);
  }
  submitAttempt(quizId: number, answers: (number | null)[]): Observable<Attempt> {
    return this.http.post<Attempt>(`/api/quizzes/${quizId}/attempts`, { answers });
  }
  deleteQuiz(id: number): Observable<void> {
    return this.http.delete<void>(`/api/quizzes/${id}`);
  }
}
