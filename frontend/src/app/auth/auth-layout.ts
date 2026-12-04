import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { BRAND_NAME } from '../shared/brand';
import { Icon } from '../shared/icon/icon';
import { Logo } from '../shared/logo/logo';
import { StepProgress } from '../shared/step-progress/step-progress';

/** Split-screen shell shared by the sign-up and sign-in pages. */
@Component({
  selector: 'app-auth-layout',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, Icon, Logo, StepProgress],
  templateUrl: './auth-layout.html',
  styleUrl: './auth-layout.scss',
})
export class AuthLayout {
  readonly heading = input.required<string>();
  readonly subheading = input<string>();
  /** Set to show the sign-up progress bar at this step. */
  readonly step = input<number>();

  protected readonly brand = BRAND_NAME;
  protected readonly year = new Date().getFullYear();
  protected readonly perks = [
    'Chat with any PDF and get answers that cite the page',
    'Generate flashcards, summaries and quizzes in one click',
    'Keep every course and document in one library',
  ];
}
