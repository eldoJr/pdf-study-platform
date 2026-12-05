import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Icon } from '../shared/icon/icon';
import { FlashcardSet } from '../study/models';
import { StudyService } from '../study/study.service';
import { MIN_CARDS } from './game';
import { AiOrb } from '../shared/ai-orb/ai-orb';

/** The hub of study games. Every game plays on one of your flashcard sets. */
@Component({
  selector: 'app-challenges',
  imports: [AiOrb, RouterLink, Icon],
  templateUrl: './challenges.html',
  styleUrl: './challenges.scss',
})
export class Challenges implements OnInit {
  private readonly study = inject(StudyService);
  protected readonly sets = signal<FlashcardSet[]>([]);
  protected readonly state = signal<'loading' | 'ready' | 'error'>('loading');
  /** The set the games will use. Falls back to the first set. */
  protected readonly chosenId = signal<number | null>(null);
  protected readonly chosen = computed(() => this.sets().find((s) => s.id === this.chosenId()) ?? this.sets()[0] ?? null);
  /** Games that can be played at least once need three cards. */
  /** Whether the chosen set has enough cards for a game. */
  protected canPlay(game: keyof typeof MIN_CARDS): boolean {
    return (this.chosen()?.total ?? 0) >= MIN_CARDS[game];
  }

  ngOnInit(): void {
    this.load();
  }

  protected load(): void {
    this.state.set('loading');
    this.study.flashcardSets().subscribe({
      next: (sets) => {
        this.sets.set(sets);
        this.state.set('ready');
      },
      error: () => this.state.set('error'),
    });
  }
}
