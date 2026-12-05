import { ChangeDetectionStrategy, Component } from '@angular/core';
import { Icon, IconName } from '../shared/icon/icon';

@Component({
  selector: 'app-how-it-works',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  templateUrl: './how-it-works.html',
  styleUrl: './how-it-works.scss',
})
export class HowItWorks {
  protected readonly steps: { icon: IconName; title: string; text: string }[] = [
    {
      icon: 'upload',
      title: 'Add your material',
      text: 'Upload lecture slides, a textbook chapter or a paper, or paste your notes. Folders keep each course together.',
    },
    {
      icon: 'search',
      title: 'We read it for you',
      text: 'The text is extracted, scanned pages included, and organised so every question finds the right pages.',
    },
    {
      icon: 'sparkles',
      title: 'Study your way',
      text: 'Ask Lumina about any page, or make a summary, flashcards or a quiz in one click.',
    },
    {
      icon: 'practiceTest',
      title: 'Test yourself',
      text: 'Sit a timed practice test across several documents, or play a quick challenge to lock it in.',
    },
  ];
}
