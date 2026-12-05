/**
 * Textbook catalog for Worked answers. Static until the server has a solutions library.
 * Only books with worked solutions in solutions.ts belong here; subjects without books show an empty state.
 */
export interface Book {
  title: string;
  edition: string;
  isbn: string | null;
  /** Other ISBNs for the same edition (shown as "(3 more)"). */
  moreIsbns: number;
  authors: string;
  solutions: number | null;
}

export const SUBJECTS = ['Chemistry', 'Calculus', 'Engineering', 'Linear Algebra', 'Physics', 'Biology', 'Languages', 'Business'] as const;
export type Subject = (typeof SUBJECTS)[number];

const b = (title: string, edition: string, authors: string, isbn: string | null = null, solutions: number | null = null, moreIsbns = 0): Book => ({
  title,
  edition,
  isbn,
  moreIsbns,
  authors,
  solutions,
});

export const CATALOG: Record<Subject, Book[]> = {
  Chemistry: [],
  Calculus: [],
  Engineering: [],
  'Linear Algebra': [],
  Physics: [],
  Biology: [],
  Languages: [],
  Business: [],
};

export interface Area {
  name: string;
  icon: 'book' | 'message' | 'chart' | 'flask' | 'cap' | 'briefcase';
  topics: string[];
}

export const AREAS: Area[] = [
  { name: 'Arts and Humanities', icon: 'book', topics: ['Philosophy', 'History', 'English', 'Visual arts'] },
  { name: 'Languages', icon: 'message', topics: ['Languages', 'Spanish', 'French', 'Japanese'] },
  { name: 'Math', icon: 'chart', topics: ['Calculus', 'Linear Algebra', 'Statistics', 'Algebra'] },
  { name: 'Science', icon: 'flask', topics: ['Chemistry', 'Biology', 'Physics', 'Engineering'] },
  { name: 'Social Science', icon: 'cap', topics: ['Psychology', 'Sociology', 'Economics', 'Anthropology'] },
  { name: 'Other', icon: 'briefcase', topics: ['Business', 'Computer science', 'Medicine', 'Law'] },
];

export function bookSlug(book: Book): string {
  return `${book.title} ${book.edition}`
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

export function findBook(slug: string): { book: Book; subject: Subject } | null {
  for (const subject of SUBJECTS) {
    const book = CATALOG[subject].find((b) => bookSlug(b) === slug);
    if (book) return { book, subject };
  }
  return null;
}
