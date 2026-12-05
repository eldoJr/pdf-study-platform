import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Sparkle } from '../assistant/sparkle';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Icon, IconName } from '../shared/icon/icon';

type FeatureId = 'chat' | 'flashcards' | 'summaries' | 'quizzes' | 'practice' | 'challenges';

interface Feature {
  id: FeatureId;
  label: string;
  summary: string;
  icon: IconName;
  title: string;
  description: string;
  points: string[];
}

@Component({
  selector: 'app-feature-tabs',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, Icon, Sparkle],
  templateUrl: './feature-tabs.html',
  styleUrl: './feature-tabs.scss',
})
export class FeatureTabs {
  protected readonly features: Feature[] = [
    {
      id: 'chat',
      label: 'Ask Lumina',
      summary: 'Ask questions, get cited answers',
      icon: 'message',
      title: 'Ask your document anything',
      description: 'Ask in plain language from any page, and get an answer drawn from your PDF instead of the whole internet.',
      points: [
        'Every answer links to the page it came from',
        'Ask follow-ups without repeating yourself',
        'A floating window you can move and resize',
      ],
    },
    {
      id: 'flashcards',
      label: 'Flashcards',
      summary: 'Flip, swipe and master a deck',
      icon: 'cards',
      title: 'Flashcards made from your material',
      description: 'Get a deck of question and answer cards from the chapter you are reading, without typing them out.',
      points: [
        'Generate a deck for a whole document or a page range',
        'Flip a card, then swipe or press a key to mark it',
        'Cards you miss keep coming back until you know them',
      ],
    },
    {
      id: 'summaries',
      label: 'Summaries',
      summary: 'Get the main ideas fast',
      icon: 'book',
      title: 'Summaries at the length you need',
      description: 'Understand a long document in minutes, then dig into the parts that matter.',
      points: [
        'Choose a short overview or a detailed breakdown',
        'Numbered sections with the pages each one comes from',
        'Key terms collected for quick revision',
      ],
    },
    {
      id: 'quizzes',
      label: 'Quizzes',
      summary: 'A quick check of what you remember',
      icon: 'quiz',
      title: 'Quizzes that point back to the page',
      description: 'Check what you actually remember with questions written from your own study material.',
      points: [
        'Multiple-choice and true or false questions',
        'Answer with the keyboard and jump between questions',
        'Review every answer with an explanation and its page',
      ],
    },
    {
      id: 'practice',
      label: 'Practice tests',
      summary: 'Timed tests across several documents',
      icon: 'practiceTest',
      title: 'Practice tests, exam style',
      description: 'Pick up to five documents or flashcard sets, and get a timed test with the question types you choose.',
      points: [
        'Choose the number of questions and the timer',
        'Multiple choice, true or false, and written answers',
        'A score by document shows where to revise next',
      ],
    },
    {
      id: 'challenges',
      label: 'Challenges',
      summary: 'Games that make revision stick',
      icon: 'games',
      title: 'Revise with quick games',
      description: 'Turn any flashcard set into a game, and beat your own best time or score.',
      points: [
        'Match, Memory, Speed run and Blitz',
        'Streaks, combos and a clock to race',
        'Personal bests saved for every set',
      ],
    },
  ];
  protected readonly active = signal(0);

  constructor() {
    // Links such as /#tab-quizzes (used in the footer) open that tool.
    inject(ActivatedRoute)
      .fragment.pipe(takeUntilDestroyed())
      .subscribe((fragment) => {
        const index = this.features.findIndex((f) => 'tab-' + f.id === fragment);
        if (index >= 0) this.active.set(index);
      });
  }
  protected readonly current = computed(() => this.features[this.active()]);

  protected select(index: number, focus = false): void {
    this.active.set(index);
    if (focus) {
      queueMicrotask(() => document.getElementById('tab-' + this.features[index].id)?.focus());
    }
  }

  /** Arrow keys, Home and End move between tabs (WAI-ARIA tabs pattern, vertical). */
  protected onKeydown(event: KeyboardEvent): void {
    const last = this.features.length - 1;
    const i = this.active();
    const next = {
      ArrowDown: i === last ? 0 : i + 1,
      ArrowRight: i === last ? 0 : i + 1,
      ArrowUp: i === 0 ? last : i - 1,
      ArrowLeft: i === 0 ? last : i - 1,
      Home: 0,
      End: last,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    this.select(next, true);
  }
}
