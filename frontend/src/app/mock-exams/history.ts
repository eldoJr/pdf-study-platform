/**
 * Practice test results, kept in this browser until the server stores tests itself.
 * Each entry remembers the question bank (one generated quiz per document) and the settings,
 * so the same test can be customized and taken again.
 */
export interface ExamSettings {
  questions: number;
  /** Minutes, or 0 for no timer. */
  minutes: number;
  mcq: boolean;
  tf: boolean;
}

export interface ExamRecord {
  ids: number[];
  title: string;
  documents: string[];
  settings: ExamSettings;
  questions: number;
  score: number;
  percent: number;
  seconds: number;
  at: string;
}

const KEY = 'lumina.practice-tests';
const MAX = 30;

export function loadExamHistory(): ExamRecord[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(raw) ? (raw as ExamRecord[]).filter((r) => Array.isArray(r?.ids) && r.settings) : [];
  } catch {
    return [];
  }
}

export function saveExamRecord(record: ExamRecord): void {
  try {
    localStorage.setItem(KEY, JSON.stringify([record, ...loadExamHistory()].slice(0, MAX)));
  } catch {
    // Storage can be blocked. The result still shows on screen.
  }
}

export function examKey(ids: number[]): string {
  return ids.join(',');
}

/** "Biology notes Practice Test", or "Biology notes + 2 more Practice Test". */
export function examTitle(documents: string[]): string {
  if (!documents.length) return 'Practice Test';
  return `${documents[0]}${documents.length > 1 ? ` + ${documents.length - 1} more` : ''} Practice Test`;
}

/** Settings as query params for the test page, and back. */
export function settingsToParams(s: ExamSettings): Record<string, string> {
  return { n: String(s.questions), t: String(s.minutes), types: [s.mcq && 'mcq', s.tf && 'tf'].filter(Boolean).join(',') };
}

export function settingsFromParams(p: { get(name: string): string | null }, max: number): ExamSettings {
  const types = (p.get('types') ?? 'mcq,tf').split(',');
  const n = Number(p.get('n'));
  const t = Number(p.get('t'));
  return {
    questions: Number.isInteger(n) && n > 0 ? Math.min(n, max) : max,
    minutes: Number.isInteger(t) && t >= 0 ? Math.min(t, 600) : 0,
    mcq: types.includes('mcq'),
    tf: types.includes('tf'),
  };
}
