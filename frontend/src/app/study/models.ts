export type StudyKind = 'summary' | 'flashcards' | 'quiz';

interface Origin {
  document_id: number;
  document_title: string;
  title: string;
  page_start: number | null;
  page_end: number | null;
  created_at: string;
}

// ---- summaries ----
export interface SummaryContent {
  overview: string;
  sections: { heading: string; points: string[]; pages: number[] }[];
  key_terms: { term: string; definition: string }[];
}
export interface SummaryItem extends Origin {
  id: number;
  length: 'short' | 'detailed';
  overview: string;
}
export interface Summary extends Origin {
  id: number;
  length: 'short' | 'detailed';
  content: SummaryContent;
}

// ---- flashcards ----
export interface FlashcardSet extends Origin {
  id: number;
  total: number;
  known: number;
}
export interface Flashcard {
  id: number;
  front: string;
  back: string;
  page: number | null;
  known: boolean;
}
export interface FlashcardSetDetail extends FlashcardSet {
  cards: Flashcard[];
}

// ---- quizzes ----
export interface Quiz extends Origin {
  id: number;
  question_count: number;
  attempts: number;
  best_percent: number | null;
  last_percent: number | null;
}
export interface QuizQuestion {
  id: number;
  kind: 'mcq' | 'tf';
  prompt: string;
  options: string[];
}
export interface AttemptSummary {
  id: number;
  score: number;
  total: number;
  created_at: string;
}
export interface QuizDetail extends Quiz {
  questions: QuizQuestion[];
  history: AttemptSummary[];
}
export interface QuizResult {
  question_id: number;
  prompt: string;
  options: string[];
  chosen: number | null;
  correct: number;
  is_correct: boolean;
  explanation: string;
  page: number | null;
}
export interface Attempt extends AttemptSummary {
  results: QuizResult[];
}

export interface Overview {
  documents: number;
  pages: number;
  summaries: number;
  flashcard_sets: number;
  flashcards_total: number;
  flashcards_known: number;
  quizzes: number;
  quiz_attempts: number;
  average_quiz_percent: number | null;
}

export interface PageRange {
  page_start?: number;
  page_end?: number;
}

export function pageRangeLabel(item: { page_start: number | null; page_end: number | null }): string {
  if (item.page_start == null && item.page_end == null) return 'Whole document';
  if (item.page_end == null) return `From page ${item.page_start}`;
  return `Pages ${item.page_start ?? 1}–${item.page_end}`;
}
