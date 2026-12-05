import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, DestroyRef, effect, ElementRef, inject, OnInit, signal, untracked, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { catchError, debounceTime, distinctUntilChanged, filter, map, of, switchMap, tap } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import { DocumentsService } from '../documents/documents.service';
import { BRAND_NAME } from '../shared/brand';
import { Icon, IconName } from '../shared/icon/icon';
import { Logo } from '../shared/logo/logo';
import { StepProgress } from '../shared/step-progress/step-progress';
import { OnboardingOptions, OnboardingService, Profile } from './onboarding.service';
import { AiOrb } from '../shared/ai-orb/ai-orb';

type StepId = 'profile' | 'subjects' | 'insight' | 'goal' | 'frequency' | 'done';

/** Sign-up is six steps: the account form, then these five. The finish screen is the end of step six. */
const ORDER: StepId[] = ['profile', 'subjects', 'insight', 'goal', 'frequency', 'done'];
const TOTAL = 6;
const LABELS = ['Account', 'Profile', 'Subjects', 'Overview', 'Goal', 'Schedule'];
const USERNAME = /^[a-z0-9_]{3,20}$/;
const SKIPPED = 'skipped';

interface Insight {
  lead: string;
  points: { icon: IconName; text: string }[];
}

/** How Lumina helps, by kind of subject. Written once, matched to the subject chosen first. */
const INSIGHTS: Record<'stem' | 'health' | 'professional' | 'humanities', Insight> = {
  stem: {
    lead: 'Technical material is dense. Lumina helps you get through it faster.',
    points: [
      { icon: 'upload', text: 'Upload lecture slides and textbook chapters, and ask for a step-by-step explanation.' },
      { icon: 'layers', text: 'Turn formulas, definitions and methods into flashcards.' },
      { icon: 'quiz', text: 'Practise with quizzes that explain every answer and point to the page.' },
    ],
  },
  health: {
    lead: 'Long clinical chapters are easier when you can pull out what matters.',
    points: [
      { icon: 'file', text: 'Summarise whole chapters into key points and terms.' },
      { icon: 'layers', text: 'Drill terminology and processes with flashcards.' },
      { icon: 'message', text: 'Ask follow-up questions and get answers with page references.' },
    ],
  },
  professional: {
    lead: 'Reading-heavy subjects are a perfect fit for asking questions of your own notes.',
    points: [
      { icon: 'message', text: 'Ask about cases, theories or concepts in your readings and see the source.' },
      { icon: 'file', text: 'Get a structured summary before a seminar or an exam.' },
      { icon: 'quiz', text: 'Test your recall with multiple-choice and true or false questions.' },
    ],
  },
  humanities: {
    lead: 'Keep every reading, and what you took from it, in one place.',
    points: [
      { icon: 'file', text: 'Summarise long texts and keep the main arguments at hand.' },
      { icon: 'message', text: 'Ask what a passage means and jump straight to the page.' },
      { icon: 'layers', text: 'Make flashcards for names, dates, terms and quotes.' },
    ],
  },
};

const CATEGORY: Record<string, keyof typeof INSIGHTS> = {
  engineering: 'stem', 'computer-science': 'stem', mathematics: 'stem', physics: 'stem', chemistry: 'stem', biology: 'stem',
  medicine: 'health',
  business: 'professional', economics: 'professional', law: 'professional', psychology: 'professional', education: 'professional',
};

@Component({
  selector: 'app-welcome',
  imports: [AiOrb, ReactiveFormsModule, RouterLink, Icon, Logo, StepProgress],
  templateUrl: './welcome.html',
  styleUrl: './welcome.scss',
})
export class Welcome implements OnInit {
  private readonly onboarding = inject(OnboardingService);
  private readonly auth = inject(AuthService);
  private readonly docs = inject(DocumentsService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');

  protected readonly brand = BRAND_NAME;
  protected readonly total = TOTAL;
  protected readonly labels = LABELS;
  protected readonly today = new Date().toISOString().slice(0, 10);

  protected readonly state = signal<'loading' | 'ready' | 'error'>('loading');
  protected readonly options = signal<OnboardingOptions | null>(null);
  protected readonly step = signal<StepId>('profile');
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly announcement = signal('');

  // ---- step 2: profile ----
  protected readonly username = new FormControl('', { nonNullable: true });
  protected readonly birth = new FormControl('', { nonNullable: true });
  protected readonly profileTried = signal(false);
  protected readonly usernameTouched = signal(false);
  protected readonly usernameCheck = signal<'idle' | 'checking' | 'available' | 'unavailable'>('idle');
  protected readonly usernameMessage = signal<string | null>(null);
  protected readonly birthMessage = signal<string | null>(null);
  private savedUsername: string | null = null;

  // ---- steps 3 to 6 ----
  protected readonly subjects = signal<string[]>([]);
  protected readonly goal = signal<string | null>(null);
  protected readonly frequency = signal<string | null>(null);
  protected readonly peers = signal<Record<string, number>>({});

  protected readonly atLimit = computed(() => this.subjects().length >= (this.options()?.max_subjects ?? 5));
  protected readonly stepIndex = computed(() => ORDER.indexOf(this.step()));
  /** The bar counts the account form as step 1, so the questions start at step 2. */
  protected readonly progress = computed(() => (this.step() === 'done' ? TOTAL + 1 : this.stepIndex() + 2));
  protected readonly firstSubject = computed(() => {
    const id = this.subjects()[0];
    return id ? { id, label: this.labelOf(this.options()?.subjects, id) } : null;
  });
  protected readonly insight = computed(() => INSIGHTS[CATEGORY[this.firstSubject()?.id ?? ''] ?? 'humanities']);
  protected readonly peerCount = computed(() => {
    const first = this.firstSubject();
    return first ? this.peers()[first.id] ?? null : null;
  });
  protected readonly name = computed(() => this.auth.user()?.name.split(/\s+/)[0] ?? '');
  protected readonly handle = computed(() => this.auth.user()?.username ?? '');

  constructor() {
    // Move focus to the new step's heading so keyboard and screen reader users start there.
    effect(() => {
      const step = this.step();
      untracked(() => {
        const title = this.titleFor(step);
        this.announcement.set(step === 'done' ? title : `Step ${this.progress()} of ${TOTAL}: ${title}`);
        setTimeout(() => this.heading()?.nativeElement.focus({ preventScroll: true }), 30);
      });
    });

    // Live username check: instant format check, then ask the server once typing pauses.
    this.username.valueChanges
      .pipe(
        map((v) => v.trim().toLowerCase()),
        distinctUntilChanged(),
        tap((v) => {
          this.usernameMessage.set(null);
          this.usernameCheck.set(USERNAME.test(v) && v !== this.savedUsername ? 'checking' : 'idle');
        }),
        debounceTime(350),
        filter((v) => USERNAME.test(v) && v !== this.savedUsername),
        switchMap((v) => this.onboarding.usernameAvailable(v).pipe(catchError(() => of(null)))),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((result) => {
        if (!result) return this.usernameCheck.set('idle');
        this.usernameCheck.set(result.available ? 'available' : 'unavailable');
        this.usernameMessage.set(result.available ? null : result.message);
      });
  }

  ngOnInit(): void {
    this.load();
  }

  protected load(): void {
    this.state.set('loading');
    this.onboarding.options().subscribe({
      next: (options) => {
        this.options.set(options);
        this.onboarding.profile().subscribe({
          next: (profile) => this.resume(profile),
          error: () => this.state.set('error'),
        });
      },
      error: () => this.state.set('error'),
    });
  }

  /** Fill in what was saved before, and continue at the first question not answered yet. */
  private resume(p: Profile): void {
    if (p.onboarded) {
      void this.router.navigateByUrl('/dashboard');
      return;
    }
    this.savedUsername = p.username;
    this.username.setValue(p.username ?? '', { emitEvent: false });
    this.birth.setValue(p.date_of_birth ?? '', { emitEvent: false });
    this.subjects.set(p.subjects ?? []);
    this.goal.set(p.goal === SKIPPED ? null : p.goal);
    this.frequency.set(p.study_frequency === SKIPPED ? null : p.study_frequency);

    this.state.set('ready');
    if (!p.username || !p.date_of_birth) this.step.set('profile');
    else if (p.subjects === null) this.step.set('subjects');
    else if (p.goal === null) this.go('goal');
    else if (p.study_frequency === null) this.step.set('frequency');
    else this.finish(null);
  }

  // ---- navigation ----

  protected go(step: StepId): void {
    this.error.set(null);
    if (step === 'insight') this.loadPeers();
    this.step.set(step);
    window.scrollTo({ top: 0 });
  }

  protected back(): void {
    const hasSubjects = this.subjects().length > 0;
    const previous: Record<StepId, StepId> = {
      profile: 'profile',
      subjects: 'profile',
      insight: 'subjects',
      goal: hasSubjects ? 'insight' : 'subjects',
      frequency: 'goal',
      done: 'frequency',
    };
    this.go(previous[this.step()]);
  }

  protected readonly canGoBack = computed(() => this.step() !== 'profile' && this.step() !== 'done');

  // ---- step: profile ----

  protected usernameInvalid(): boolean {
    return !USERNAME.test(this.username.value.trim().toLowerCase());
  }

  protected showUsernameFormatError(): boolean {
    return (this.usernameTouched() || this.profileTried()) && this.usernameInvalid() && this.usernameCheck() === 'idle';
  }

  protected submitProfile(): void {
    this.profileTried.set(true);
    this.error.set(null);
    this.birthMessage.set(null);

    const username = this.username.value.trim().toLowerCase();
    if (!USERNAME.test(username)) return this.focusField('ob-username');
    if (!this.birth.value) {
      this.birthMessage.set('Enter your date of birth.');
      return this.focusField('ob-birth');
    }
    if (this.birth.value > this.today) {
      this.birthMessage.set('Your date of birth cannot be in the future.');
      return this.focusField('ob-birth');
    }

    this.saving.set(true);
    this.onboarding.save({ username, date_of_birth: this.birth.value }).subscribe({
      next: (user) => {
        this.saving.set(false);
        this.savedUsername = user.username;
        this.auth.update(user);
        this.go('subjects');
      },
      error: (err: HttpErrorResponse) => {
        this.saving.set(false);
        const detail = typeof err.error?.detail === 'string' ? err.error.detail : null;
        if (err.status === 409) {
          this.usernameCheck.set('unavailable');
          this.usernameMessage.set(detail);
          this.focusField('ob-username');
        } else if (err.status === 422 && detail && /years old|date of birth/i.test(detail)) {
          this.birthMessage.set(detail);
          this.focusField('ob-birth');
        } else if (err.status === 422 && detail) {
          this.usernameCheck.set('unavailable');
          this.usernameMessage.set(detail);
          this.focusField('ob-username');
        } else {
          this.error.set(this.genericError(err));
        }
      },
    });
  }

  // ---- step: subjects ----

  protected toggleSubject(id: string): void {
    this.subjects.update((list) => {
      if (list.includes(id)) return list.filter((s) => s !== id);
      return this.atLimit() ? list : [...list, id];
    });
  }

  protected saveSubjects(skip = false): void {
    const chosen = skip ? [] : this.subjects();
    if (skip) this.subjects.set([]);
    this.persist({ subjects: chosen }, () => this.go(chosen.length ? 'insight' : 'goal'));
  }

  // ---- steps: goal and frequency ----

  protected saveGoal(skip = false): void {
    const value = skip ? SKIPPED : this.goal();
    if (!value) return;
    if (skip) this.goal.set(null);
    this.persist({ goal: value }, () => this.go('frequency'));
  }

  protected saveFrequency(skip = false): void {
    const value = skip ? SKIPPED : this.frequency();
    if (!value) return;
    if (skip) this.frequency.set(null);
    this.finish(value);
  }

  /** Save the last answer, mark onboarding complete, and show the finish screen. */
  private finish(frequency: string | null): void {
    this.saving.set(true);
    this.error.set(null);
    this.onboarding.save({ ...(frequency ? { study_frequency: frequency } : {}), complete: true }).subscribe({
      next: (user) => {
        this.saving.set(false);
        this.auth.update(user);
        this.state.set('ready');
        this.go('done');
      },
      error: (err: HttpErrorResponse) => {
        this.saving.set(false);
        this.state.set('ready');
        this.step.set('frequency');
        this.error.set(this.genericError(err));
      },
    });
  }

  // ---- finish ----

  protected enter(path: string): void {
    this.docs.reset();
    void this.router.navigateByUrl(path);
  }

  protected signOut(): void {
    this.docs.reset();
    const leave = () => this.router.navigateByUrl('/');
    this.auth.signOut().subscribe({ complete: leave, error: leave });
  }

  // ---- helpers ----

  protected labelOf(list: { id: string; label: string }[] | undefined, id: string | null): string {
    return list?.find((c) => c.id === id)?.label ?? '';
  }

  protected titleFor(step: StepId): string {
    return {
      profile: 'Tell us about you',
      subjects: 'What are you studying?',
      insight: 'How Lumina can help',
      goal: 'What brings you to Lumina?',
      frequency: 'How often do you want to study?',
      done: 'You are all set',
    }[step];
  }

  private loadPeers(): void {
    this.onboarding.peers().subscribe({ next: (p) => this.peers.set(p), error: () => this.peers.set({}) });
  }

  private persist(patch: Parameters<OnboardingService['save']>[0], next: () => void): void {
    this.saving.set(true);
    this.error.set(null);
    this.onboarding.save(patch).subscribe({
      next: (user) => {
        this.saving.set(false);
        this.auth.update(user);
        next();
      },
      error: (err: HttpErrorResponse) => {
        this.saving.set(false);
        this.error.set(this.genericError(err));
      },
    });
  }

  private genericError(err: HttpErrorResponse): string {
    if (typeof err.error?.detail === 'string') return err.error.detail;
    return err.status === 0 ? 'We could not reach the server. Check your connection and try again.' : 'Something went wrong. Please try again.';
  }

  private focusField(id: string): void {
    setTimeout(() => document.getElementById(id)?.focus());
  }
}
