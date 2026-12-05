import type { PracticeTestIn, PracticeTestRecord } from '../mock-exams/history';
import type { ChallengeBest, ChallengeGame, ChallengeResultIn } from '../challenges/game';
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
  // ---- Speed run, Memory, Blitz ----
  saveChallengeResult(setId: number, game: ChallengeGame, result: ChallengeResultIn): Observable<void> {
    return this.http.post<void>(`/api/flashcard-sets/${setId}/challenges/${game}/results`, result);
  }
  challengeBest(setId: number, game: ChallengeGame): Observable<ChallengeBest> {
    return this.http.get<ChallengeBest>(`/api/flashcard-sets/${setId}/challenges/${game}/best`);
  }

  // ---- practice tests ----
  savePracticeTest(record: PracticeTestIn): Observable<PracticeTestRecord> {
    return this.http.post<PracticeTestRecord>('/api/practice-tests', record);
  }
  practiceTests(limit = 30): Observable<PracticeTestRecord[]> {
    return this.http.get<PracticeTestRecord[]>('/api/practice-tests', { params: { limit } });
  }
  /** Correct the score of a saved test, for example after a written answer is marked right. */
  updatePracticeTestScore(id: number, score: number): Observable<PracticeTestRecord> {
    return this.http.patch<PracticeTestRecord>(`/api/practice-tests/${id}`, { score });
  }
  deletePracticeTest(id: number): Observable<void> {
    return this.http.delete<void>(`/api/practice-tests/${id}`);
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
