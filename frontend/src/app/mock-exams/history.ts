import { Format, Source } from './bank';

/**
 * Practice test results, kept in this browser until the server stores tests itself.
 * Each entry remembers its question bank and settings, so the test can be taken again.
 */
export interface ExamSettings {
  questions: number;
  /** Minutes, or 0 for no timer. */
  minutes: number;
  formats: Format[];
}

export interface ExamRecord {
  source: Source;
  ids: number[];
  title: string;
  titles: string[];
  settings: ExamSettings;
  questions: number;
  score: number;
  percent: number;
  seconds: number;
  at: string;
}

const KEY = 'lumina.practice-tests.v2';
const MAX = 30;
const FORMATS: Format[] = ['mcq', 'tf', 'written'];

export function loadExamHistory(): ExamRecord[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(raw) ? (raw as ExamRecord[]).filter((r) => Array.isArray(r?.ids) && r.settings && r.source) : [];
  } catch {
    return [];
  }
}

/** Adds a record, or replaces the one with the same timestamp (after a written answer is overridden). */
export function saveExamRecord(record: ExamRecord): void {
  try {
    const rest = loadExamHistory().filter((r) => r.at !== record.at);
    localStorage.setItem(KEY, JSON.stringify([record, ...rest].slice(0, MAX)));
  } catch {
    // Storage can be blocked. The result still shows on screen.
  }
}

export function examKey(ids: number[]): string {
  return ids.join(',');
}

/** "Biology notes Practice Test", or "Biology notes + 2 more Practice Test". */
export function examTitle(titles: string[]): string {
  if (!titles.length) return 'Practice Test';
  return `${titles[0]}${titles.length > 1 ? ` + ${titles.length - 1} more` : ''} Practice Test`;
}

export function examPath(source: Source, ids: number[]): string[] {
  return source === 'sets' ? ['/mock-exams', 'sets', examKey(ids)] : ['/mock-exams', examKey(ids)];
}

export function settingsToParams(s: ExamSettings): Record<string, string> {
  return { n: String(s.questions), t: String(s.minutes), types: s.formats.join(',') };
}

export function settingsFromParams(p: { get(name: string): string | null }): ExamSettings {
  const formats = (p.get('types') ?? 'mcq,tf').split(',').filter((f): f is Format => FORMATS.includes(f as Format));
  const n = Number(p.get('n'));
  const t = Number(p.get('t'));
  return {
    questions: Number.isInteger(n) && n > 0 ? n : 20,
    minutes: Number.isInteger(t) && t >= 0 ? Math.min(t, 600) : 0,
    formats: formats.length ? formats : ['mcq'],
  };
}
