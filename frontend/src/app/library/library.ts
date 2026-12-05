import { ChangeDetectionStrategy, Component, computed, effect, inject, untracked, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { Documents } from '../documents/documents';
import { FoldersTab } from '../documents/folders-tab';
import { FlashcardSets } from '../flashcards/flashcard-sets';
import { IconName, Icon } from '../shared/icon/icon';
import { Quizzes } from '../quizzes/quizzes';
import { Summaries } from '../summaries/summaries';

type TabId = 'documents' | 'flashcards' | 'quizzes' | 'summaries' | 'folders';

interface Tab {
  id: TabId;
  label: string;
  icon: IconName;
  /** The text of the create row. Documents has its own upload row inside the tab. */
  prompt: string;
  action: string;
}

const TABS: Tab[] = [
  { id: 'documents', label: 'Documents', icon: 'file', prompt: 'Upload a PDF', action: 'Upload' },
  { id: 'flashcards', label: 'Flashcards', icon: 'cards', prompt: 'Create a flashcard set', action: 'Create' },
  { id: 'quizzes', label: 'Quizzes', icon: 'quiz', prompt: 'Create a quiz', action: 'Create' },
  { id: 'summaries', label: 'Summaries', icon: 'book', prompt: 'Create a summary', action: 'Create' },
  { id: 'folders', label: 'Folders', icon: 'folder', prompt: 'Create a folder', action: 'Create' },
];

/** One page for everything a student has: documents, what is made from them, and folders. */
@Component({
  selector: 'app-library',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, Icon, Documents, FlashcardSets, Quizzes, Summaries, FoldersTab],
  templateUrl: './library.html',
  styleUrl: './library.scss',
})
export class Library {
  private readonly route = inject(ActivatedRoute);
  private readonly flashcards = viewChild(FlashcardSets);
  private readonly quizzes = viewChild(Quizzes);
  private readonly summaries = viewChild(Summaries);
  private readonly folders = viewChild(FoldersTab);

  protected readonly tabs = TABS;
  /** The tab in the address (?tab=quizzes). Anything unknown falls back to documents. */
  protected readonly tabId = toSignal(
    this.route.queryParamMap.pipe(map((p): TabId => TABS.find((t) => t.id === p.get('tab'))?.id ?? 'documents')),
    { initialValue: 'documents' as TabId },
  );
  protected readonly tab = computed(() => TABS.find((t) => t.id === this.tabId()) ?? TABS[0]);

  private readonly router = inject(Router);
  private readonly createParam = toSignal(this.route.queryParamMap.pipe(map((p) => p.get('create') === '1')), { initialValue: false });

  constructor() {
    // "+ > Quiz" in the top bar links here with ?create=1: open the create dialog once the tab is shown.
    effect(() => {
      if (!this.createParam()) return;
      const ready = this.tabId() === 'flashcards' ? this.flashcards() : this.tabId() === 'quizzes' ? this.quizzes() : this.tabId() === 'summaries' ? this.summaries() : null;
      if (!ready) return;
      untracked(() => {
        this.create();
        void this.router.navigate([], { relativeTo: this.route, queryParams: { create: null }, queryParamsHandling: 'merge', replaceUrl: true });
      });
    });
  }

  protected create(): void {
    switch (this.tabId()) {
      case 'flashcards': return this.flashcards()?.create();
      case 'quizzes': return this.quizzes()?.create();
      case 'summaries': return this.summaries()?.create();
      case 'folders': return this.folders()?.create();
    }
  }
}
