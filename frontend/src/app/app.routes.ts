import { Routes } from '@angular/router';
import { authGuard, guestGuard, welcomeGuard } from './auth/auth.guard';

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    title: 'Lumina | Turn any PDF into a study session',
    loadComponent: () => import('./landing/landing').then((m) => m.Landing),
  },
  {
    path: 'signup',
    title: 'Create your account | Lumina',
    data: { description: 'Create a free Lumina account and turn your first PDF into summaries, flashcards, quizzes and practice tests.' },
    canActivate: [guestGuard],
    loadComponent: () => import('./auth/signup').then((m) => m.Signup),
  },
  {
    path: 'login',
    title: 'Sign in | Lumina',
    data: { description: 'Sign in to Lumina to keep studying your documents, flashcards, quizzes and practice tests.' },
    canActivate: [guestGuard],
    loadComponent: () => import('./auth/login').then((m) => m.Login),
  },
  {
    path: 'welcome',
    title: 'Welcome | Lumina',
    canActivate: [welcomeGuard],
    loadComponent: () => import('./onboarding/welcome').then((m) => m.Welcome),
  },
  {
    // Signed-in area: shared shell with the sidebar.
    path: '',
    canActivate: [authGuard],
    loadComponent: () => import('./shared/app-shell/app-shell').then((m) => m.AppShell),
    children: [
      {
        path: 'dashboard',
        title: 'Dashboard | Lumina',
        loadComponent: () => import('./dashboard/dashboard').then((m) => m.Dashboard),
      },
      {
        path: 'library',
        title: 'Your library | Lumina',
        loadComponent: () => import('./library/library').then((m) => m.Library),
      },
      // The old list pages are tabs of the library now. Old links and bookmarks keep working.
      { path: 'documents', pathMatch: 'full', redirectTo: '/library?tab=documents' },
      { path: 'flashcards', pathMatch: 'full', redirectTo: '/library?tab=flashcards' },
      { path: 'quizzes', pathMatch: 'full', redirectTo: '/library?tab=quizzes' },
      { path: 'summaries', pathMatch: 'full', redirectTo: '/library?tab=summaries' },
      {
        path: 'documents/:id',
        title: 'Study | Lumina',
        loadComponent: () => import('./documents/document-page').then((m) => m.DocumentPage),
      },
      {
        path: 'flashcards',
        title: 'Flashcards | Lumina',
        loadComponent: () => import('./flashcards/flashcard-sets').then((m) => m.FlashcardSets),
      },
      {
        path: 'flashcards/:id',
        title: 'Study flashcards | Lumina',
        loadComponent: () => import('./flashcards/flashcard-study').then((m) => m.FlashcardStudy),
      },
      {
        path: 'summaries',
        title: 'Summaries | Lumina',
        loadComponent: () => import('./summaries/summaries').then((m) => m.Summaries),
      },
      {
        path: 'summaries/:id',
        title: 'Summary | Lumina',
        loadComponent: () => import('./summaries/summary-view').then((m) => m.SummaryView),
      },
      {
        path: 'quizzes',
        title: 'Quizzes | Lumina',
        loadComponent: () => import('./quizzes/quizzes').then((m) => m.Quizzes),
      },
      {
        path: 'quizzes/:id',
        title: 'Quiz | Lumina',
        loadComponent: () => import('./quizzes/quiz-play').then((m) => m.QuizPlay),
      },
      {
        path: 'challenges',
        title: 'Challenges | Lumina',
        loadComponent: () => import('./challenges/challenges').then((m) => m.Challenges),
      },
      {
        path: 'challenges/match/:id',
        title: 'Match | Lumina',
        loadComponent: () => import('./challenges/match').then((m) => m.Match),
      },
      {
        path: 'challenges/speed/:id',
        title: 'Speed run | Lumina',
        loadComponent: () => import('./challenges/speed-run').then((m) => m.SpeedRun),
      },
      {
        path: 'challenges/memory/:id',
        title: 'Memory | Lumina',
        loadComponent: () => import('./challenges/memory').then((m) => m.Memory),
      },
      {
        path: 'challenges/blitz/:id',
        title: 'Blitz | Lumina',
        loadComponent: () => import('./challenges/blitz').then((m) => m.Blitz),
      },
      {
        path: 'mock-exams',
        title: 'Practice tests | Lumina',
        loadComponent: () => import('./mock-exams/mock-exams').then((m) => m.MockExams),
      },
      {
        path: 'mock-exams/sets/:ids',
        title: 'Practice test | Lumina',
        data: { mode: 'test', source: 'sets' },
        loadComponent: () => import('./mock-exams/exam').then((m) => m.Exam),
      },
      {
        path: 'mock-exams/sets/:ids/bank',
        title: 'Question bank | Lumina',
        data: { mode: 'bank', source: 'sets' },
        loadComponent: () => import('./mock-exams/exam').then((m) => m.Exam),
      },
      {
        path: 'mock-exams/:ids',
        title: 'Practice test | Lumina',
        data: { mode: 'test', source: 'docs' },
        loadComponent: () => import('./mock-exams/exam').then((m) => m.Exam),
      },
      {
        path: 'mock-exams/:ids/bank',
        title: 'Question bank | Lumina',
        data: { mode: 'bank', source: 'docs' },
        loadComponent: () => import('./mock-exams/exam').then((m) => m.Exam),
      },
      {
        path: 'worked-answers',
        title: 'Worked answers | Lumina',
        loadComponent: () => import('./worked-answers/worked-answers').then((m) => m.WorkedAnswers),
      },
      {
        path: 'worked-answers/:book',
        title: 'Textbook solutions | Lumina',
        loadComponent: () => import('./worked-answers/book-page').then((m) => m.BookPage),
      },
      {
        path: 'worked-answers/:book/:exercise',
        title: 'Step-by-step solution | Lumina',
        loadComponent: () => import('./worked-answers/exercise-page').then((m) => m.ExercisePage),
      },
      {
        path: 'settings',
        title: 'Settings | Lumina',
        loadComponent: () => import('./settings/settings').then((m) => m.Settings),
      },
    ],
  },
  {
    path: '**',
    title: 'Page not found | Lumina',
    loadComponent: () => import('./shared/not-found/not-found').then((m) => m.NotFound),
  },
];
