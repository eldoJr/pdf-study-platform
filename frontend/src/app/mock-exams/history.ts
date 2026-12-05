import { Format, Source } from './bank';

/** Settings a practice test was taken with, as sent to the server and in the test page address. */
export interface ExamSettings {
  questions: number;
  /** Minutes, or 0 for no timer. */
  minutes: number;
  formats: Format[];
}

/** What the page sends when a test is finished. The server works out the percentage and the time. */
export interface PracticeTestIn {
  source: Source;
  ids: number[];
  title: string;
  titles: string[];
  settings: ExamSettings;
  questions: number;
  score: number;
  seconds: number;
}

/** A saved test, as the server returns it. */
export interface PracticeTestRecord extends PracticeTestIn {
  id: number;
  percent: number;
  taken_at: string;
}

const FORMATS: Format[] = ['mcq', 'tf', 'written'];
/** The server accepts titles up to 300 characters. */
const MAX_TITLE = 300;

export function examKey(ids: number[]): string {
  return ids.join(',');
}

/** "Biology notes Practice Test", or "Biology notes + 2 more Practice Test". */
export function examTitle(titles: string[]): string {
  if (!titles.length) return 'Practice Test';
  const suffix = `${titles.length > 1 ? ` + ${titles.length - 1} more` : ''} Practice Test`;
  const room = MAX_TITLE - suffix.length;
  const first = titles[0].length > room ? `${titles[0].slice(0, room - 1)}…` : titles[0];
  return first + suffix;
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
