import { ChangeDetectionStrategy, Component } from '@angular/core';
import { Icon, IconName } from '../shared/icon/icon';

interface Benefit {
  icon: IconName;
  title: string;
  text: string;
  wide?: boolean;
}

@Component({
  selector: 'app-benefits',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  templateUrl: './benefits.html',
  styleUrl: './benefits.scss',
})
export class Benefits {
  protected readonly items: Benefit[] = [
    {
      icon: 'book',
      title: 'Read and ask in the same place',
      text: 'Open your PDF next to the chat. Click a cited page in an answer and the viewer takes you straight to it, so you can check the source in seconds.',
      wide: true,
    },
    {
      icon: 'link',
      title: 'Answers you can verify',
      text: 'Responses come from your document and point to the pages they used.',
    },
    {
      icon: 'layers',
      title: 'One upload, four study modes',
      text: 'Chat, summaries, flashcards and quizzes all use the same file. Nothing to import or reformat.',
    },
    {
      icon: 'chart',
      title: 'See your progress',
      text: 'A dashboard shows what you have studied and which topics need another pass.',
    },
    {
      icon: 'folder',
      title: 'A library for every course',
      text: 'Keep all your documents and the study sets built from them in one organised place.',
    },
  ];
}
