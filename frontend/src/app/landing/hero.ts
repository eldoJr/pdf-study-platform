import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Icon } from '../shared/icon/icon';
import { Logo } from '../shared/logo/logo';
import { Sparkle } from '../assistant/sparkle';

@Component({
  selector: 'app-hero',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, Icon, Logo, Sparkle],
  templateUrl: './hero.html',
  styleUrl: './hero.scss',
})
export class Hero {
  protected readonly formats = [
    'Lecture slides',
    'Textbook chapters',
    'Research papers',
    'Class notes',
    'Past exam papers',
  ];
}
