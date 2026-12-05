import { FlashcardSetDetail, QuizDetail } from '../study/models';

/**
 * A question bank for practice tests, from one of two sources:
 * - documents: one generated quiz per document, graded by the server;
 * - flashcard sets: questions made from the cards, graded here.
 * Each item can be asked in one or more formats (multiple choice, true or false, written).
 */
export type Source = 'docs' | 'sets';
export type Format = 'mcq' | 'tf' | 'written';

export interface BankItem {
  key: string;
  prompt: string;
  sourceTitle: string;
  formats: Format[];
  /** Quiz questions only. */
  quiz?: { quizId: number; questionId: number; kind: 'mcq' | 'tf'; options: string[]; documentId: number };
  /** Flashcard items only. */
  card?: { front: string; back: string; page: number | null; documentId: number };
}

export interface Bank {
  source: Source;
  ids: number[];
  titles: string[];
  items: BankItem[];
}

export interface TestQuestion {
  key: string;
  format: Format;
  prompt: string;
  /** Choices for mcq and tf. */
  options: string[];
  /** Known up front for flashcard questions; for quiz questions the server reveals it on submit. */
  correctIndex: number | null;
  /** The expected written answer, for flashcard questions. */
  answer: string | null;
  item: BankItem;
}

export interface TestResult {
  n: number;
  key: string;
  format: Format;
  prompt: string;
  options: string[];
  chosen: number | null;
  correct: number | null;
  written: string | null;
  answer: string | null;
  isCorrect: boolean;
  /** Written answers marked correct by the student after review. */
  overridden: boolean;
  explanation: string;
  page: number | null;
  documentId: number | null;
  sourceTitle: string;
}

/** Prompts that only make sense with the choices in front of you can't be asked as written questions. */
const NEEDS_CHOICES = /\b(which of the following|all of the above|none of the above|which one|which statement|select|choose)\b/i;

export function bankFromQuizzes(quizzes: QuizDetail[]): Bank {
  return {
    source: 'docs',
    ids: quizzes.map((q) => q.id),
    titles: [...new Set(quizzes.map((q) => q.document_title))],
    items: quizzes.flatMap((quiz) =>
      quiz.questions.map((q): BankItem => {
        const choiceOnly = NEEDS_CHOICES.test(q.prompt) || q.options.some((o) => NEEDS_CHOICES.test(o));
        return {
          key: `q${quiz.id}-${q.id}`,
          prompt: q.prompt,
          sourceTitle: quiz.document_title,
          formats: q.kind === 'tf' ? ['tf'] : choiceOnly ? ['mcq'] : ['mcq', 'written'],
          quiz: { quizId: quiz.id, questionId: q.id, kind: q.kind, options: q.options, documentId: quiz.document_id },
        };
      }),
    ),
  };
}

export function bankFromSets(sets: FlashcardSetDetail[]): Bank {
  const total = sets.reduce((n, s) => n + s.cards.length, 0);
  return {
    source: 'sets',
    ids: sets.map((s) => s.id),
    titles: sets.map((s) => s.title),
    items: sets.flatMap((set) =>
      set.cards.map((c): BankItem => ({
        key: `c${set.id}-${c.id}`,
        prompt: c.front,
        sourceTitle: set.title,
        // Multiple choice needs other cards' answers as distractors.
        formats: total >= 4 ? ['mcq', 'tf', 'written'] : total >= 2 ? ['tf', 'written'] : ['written'],
        card: { front: c.front, back: c.back, page: c.page, documentId: set.document_id },
      })),
    ),
  };
}

export function available(bank: Bank, format: Format): number {
  return bank.items.filter((i) => i.formats.includes(format)).length;
}

/** How many questions a test can have with these formats switched on. */
export function maxQuestions(bank: Bank, formats: Format[]): number {
  return bank.items.filter((i) => i.formats.some((f) => formats.includes(f))).length;
}

function shuffled<T>(list: T[]): T[] {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/** Draws `count` questions, giving each one a random format among those switched on. */
export function buildTest(bank: Bank, formats: Format[], count: number): TestQuestion[] {
  const pool = shuffled(bank.items.filter((i) => i.formats.some((f) => formats.includes(f)))).slice(0, count);
  const answers = bank.items.filter((i) => i.card).map((i) => i.card!.back);
  return pool.map((item) => {
    const allowed = item.formats.filter((f) => formats.includes(f));
    const format = allowed[Math.floor(Math.random() * allowed.length)];
    if (item.quiz) {
      return { key: item.key, format, prompt: item.prompt, options: format === 'written' ? [] : item.quiz.options, correctIndex: null, answer: null, item };
    }
    const card = item.card!;
    const others = shuffled(answers.filter((a) => a !== card.back));
    if (format === 'mcq') {
      const options = shuffled([card.back, ...others.slice(0, 3)]);
      return { key: item.key, format, prompt: card.front, options, correctIndex: options.indexOf(card.back), answer: card.back, item };
    }
    if (format === 'tf') {
      const honest = Math.random() < 0.5 || !others.length;
      const shown = honest ? card.back : others[0];
      return { key: item.key, format, prompt: `${card.front}\n${shown}`, options: ['True', 'False'], correctIndex: honest ? 0 : 1, answer: card.back, item };
    }
    return { key: item.key, format, prompt: card.front, options: [], correctIndex: null, answer: card.back, item };
  });
}

// ---- written answers ----
const STOP = new Set(['a', 'an', 'the', 'of', 'to', 'in', 'on', 'and', 'or', 'is', 'are', 'it', 'its', 'for', 'by', 'with', 'as', 'that', 'this', 'be']);

function words(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !STOP.has(w));
}

/**
 * Lenient check of a written answer: right when it says the same thing, contains the expected
 * answer, or covers most of its key words. Students can override the result after review.
 */
export function gradeWritten(given: string | null, expected: string): boolean {
  if (!given?.trim()) return false;
  const g = words(given);
  const e = words(expected);
  if (!e.length) return given.trim().toLowerCase() === expected.trim().toLowerCase();
  const gs = g.join(' ');
  const es = e.join(' ');
  if (gs === es || gs.includes(es) || (es.includes(gs) && g.length >= Math.ceil(e.length * 0.6))) return true;
  const have = new Set(g);
  const hits = e.filter((w) => have.has(w)).length;
  return hits / e.length >= (e.length <= 3 ? 1 : 0.6);
}
