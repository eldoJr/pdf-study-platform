import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Icon, IconName } from '../shared/icon/icon';

@Component({
  selector: 'app-audience',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, Icon],
  templateUrl: './audience.html',
  styleUrl: './audience.scss',
})
export class Audience {
  protected readonly groups: { icon: IconName; title: string; text: string; examples: string[] }[] = [
    {
      icon: 'cap',
      title: 'Students',
      text: 'Turn a pile of slides and readings into something you can actually revise from.',
      examples: ['Lecture slides', 'Textbook chapters', 'Exam revision'],
    },
    {
      icon: 'flask',
      title: 'Researchers',
      text: 'Get through dense papers faster, then pull out the methods, results and key terms.',
      examples: ['Journal articles', 'Literature reviews', 'Thesis chapters'],
    },
    {
      icon: 'briefcase',
      title: 'Professionals and self-learners',
      text: 'Learn from manuals, reports and certification guides without reading every page twice.',
      examples: ['Certification guides', 'Technical manuals', 'Industry reports'],
    },
  ];
}
