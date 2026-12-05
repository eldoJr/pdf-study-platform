import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { BRAND_NAME } from '../brand';
import { Credit } from '../credit/credit';
import { Logo } from '../logo/logo';

interface FooterColumn {
  heading: string;
  links: { label: string; href: string; route?: boolean }[];
}

@Component({
  selector: 'app-site-footer',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, Logo, Credit],
  templateUrl: './site-footer.html',
  styleUrl: './site-footer.scss',
})
export class SiteFooter {
  protected readonly brand = BRAND_NAME;
  protected readonly year = new Date().getFullYear();
  protected readonly columns: FooterColumn[] = [
    {
      heading: 'Study tools',
      links: [
        { label: 'Ask Lumina', href: '/#tab-chat' },
        { label: 'Flashcards', href: '/#tab-flashcards' },
        { label: 'Summaries', href: '/#tab-summaries' },
        { label: 'Quizzes', href: '/#tab-quizzes' },
        { label: 'Practice tests', href: '/#tab-practice' },
        { label: 'Challenges', href: '/#tab-challenges' },
      ],
    },
    {
      heading: 'Product',
      links: [
        { label: 'How it works', href: '/#how-it-works' },
        { label: 'Who it’s for', href: '/#who-its-for' },
        { label: 'FAQ', href: '/#faq' },
      ],
    },
    {
      heading: 'Account',
      links: [
        { label: 'Sign in', href: '/login', route: true },
        { label: 'Create an account', href: '/signup', route: true },
      ],
    },
  ];
}
