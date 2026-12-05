/** Subject tabs and the "Explore" areas for Worked answers. Books come from the server. */
export const SUBJECTS = ['Chemistry', 'Calculus', 'Engineering', 'Linear Algebra', 'Physics', 'Biology', 'Languages', 'Business'] as const;
export type Subject = (typeof SUBJECTS)[number];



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


