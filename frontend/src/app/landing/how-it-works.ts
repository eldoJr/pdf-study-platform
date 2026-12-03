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
      title: 'Upload a PDF',
      text: 'Drop in lecture slides, a textbook chapter or a paper. It is saved to your library.',
    },
    {
      icon: 'search',
      title: 'We read it for you',
      text: 'The text is extracted and organised so any question can be matched to the right pages.',
    },
    {
      icon: 'sparkles',
      title: 'Start studying',
      text: 'Chat with the document, or generate a summary, flashcards or a quiz in one click.',
    },
  ];
}
