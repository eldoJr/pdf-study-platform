import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Icon, IconName } from '../shared/icon/icon';

type FeatureId = 'chat' | 'flashcards' | 'summaries' | 'quizzes';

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
  imports: [RouterLink, Icon],
  templateUrl: './feature-tabs.html',
  styleUrl: './feature-tabs.scss',
})
export class FeatureTabs {
  protected readonly features: Feature[] = [
    {
      id: 'chat',
      label: 'Chat',
      summary: 'Ask questions, get cited answers',
      icon: 'message',
      title: 'Ask your document anything',
      description:
        'Skip the scrolling. Ask in plain language and get an answer drawn from your PDF.',
      points: [
        'Every answer points to the page it came from',
        'Ask follow-ups without repeating yourself',
        'Open the cited page next to the chat to check it',
      ],
    },
    {
      id: 'flashcards',
      label: 'Flashcards',
      summary: 'Review the terms that matter',
      icon: 'layers',
      title: 'Flashcards made from your material',
      description:
        'Get a deck of term and definition cards from the chapter you are reading, without typing them out.',
      points: [
        'Generate a deck for a whole document or a page range',
        'Flip through cards and mark what you already know',
        'Keep reviewing only the cards you missed',
      ],
    },
    {
      id: 'summaries',
      label: 'Summaries',
      summary: 'Get the main ideas fast',
      icon: 'file',
      title: 'Summaries at the length you need',
      description:
        'Understand a long document in minutes, then dig into the parts that matter.',
      points: [
        'Summarise a full document or just one section',
        'Choose a short overview or a detailed breakdown',
        'See key terms and takeaways in a clear layout',
      ],
    },
    {
      id: 'quizzes',
      label: 'Quizzes',
      summary: 'Test what you remember',
      icon: 'quiz',
      title: 'Practice tests on demand',
      description:
        'Check what you actually remember with questions written from your own study material.',
      points: [
        'Multiple-choice and true or false questions',
        'Instant feedback with a short explanation',
        'Go back to the source page for anything you missed',
      ],
    },
  ];

  protected readonly active = signal(0);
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
