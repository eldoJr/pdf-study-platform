import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { BRAND_NAME } from '../brand';
import { Logo } from '../logo/logo';

interface FooterColumn {
  heading: string;
  links: { label: string; href: string; route?: boolean }[];
}

@Component({
  selector: 'app-site-footer',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, Logo],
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
        { label: 'Chat with your PDF', href: '/#features' },
        { label: 'Flashcards', href: '/#features' },
        { label: 'Summaries', href: '/#features' },
        { label: 'Practice quizzes', href: '/#features' },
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
