import { Component, computed, DOCUMENT, effect, HostListener, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { AuthService } from '../../auth/auth.service';
import { DocumentsService } from '../../documents/documents.service';
import { FoldersService } from '../../documents/folders.service';
import { BRAND_NAME } from '../brand';
import { Icon, IconName } from '../icon/icon';
import { Logo } from '../logo/logo';
import { Credit } from '../credit/credit';
import { Assistant } from '../../assistant/assistant';

const WIDE_QUERY = '(min-width: 64rem)';

/** Frame for the signed-in area: top bar, sidebar (a drawer on small screens) and the page outlet. */
@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, Icon, Logo, Assistant, Credit],
  templateUrl: './app-shell.html',
  styleUrl: './app-shell.scss',
})
export class AppShell {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly docs = inject(DocumentsService);
  protected readonly foldersApi = inject(FoldersService);
  protected readonly brand = BRAND_NAME;
  protected readonly user = this.auth.user;
  protected readonly initials = computed(() =>
    (this.user()?.name ?? '')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0].toUpperCase())
      .join(''),
  );
  private readonly url = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map((e) => e.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );
  /** The study page (PDF + chat) needs more room than the other pages. */
  protected readonly wide = computed(() => /^\/documents\/\d+/.test(this.url()));
  private readonly path = computed(() => this.url().split(/[?#]/)[0]);
  /** The document on screen, so Ask Lumina answers from it by default. */
  protected readonly pageDocument = computed(() => {
    const m = /^\/documents\/(\d+)/.exec(this.path());
    return m ? Number(m[1]) : null;
  });

  /** Sidebar visibility. Open by default on wide screens, a closed drawer on small ones. */
  protected readonly navOpen = signal(matchMedia(WIDE_QUERY).matches);

  protected readonly links: { label: string; path: string; icon: IconName }[] = [
    { label: 'Home', path: '/dashboard', icon: 'home' },
  ];
  protected readonly startLinks: { label: string; path: string; icon: IconName; query: { tab: string } }[] = [
    { label: 'Your library', path: '/library', icon: 'library', query: { tab: 'documents' } },
    { label: 'Flashcards', path: '/library', icon: 'cards', query: { tab: 'flashcards' } },
    { label: 'Quizzes', path: '/library', icon: 'quiz', query: { tab: 'quizzes' } },
    { label: 'Summaries', path: '/library', icon: 'file', query: { tab: 'summaries' } },
  ];
  /** Planned sections with no page yet. Shown as disabled so the sidebar already reads complete. */
  protected readonly soonLinks: { label: string; icon: IconName }[] = [
  ];
  protected readonly createItems: { label: string; path: string; icon: IconName; query: { tab: string; create?: string } }[] = [
    { label: 'Upload a PDF', path: '/library', icon: 'upload', query: { tab: 'documents' } },
    { label: 'Flashcard set', path: '/library', icon: 'cards', query: { tab: 'flashcards', create: '1' } },
    { label: 'Quiz', path: '/library', icon: 'quiz', query: { tab: 'quizzes', create: '1' } },
    { label: 'Summary', path: '/library', icon: 'file', query: { tab: 'summaries', create: '1' } },
  ];

  private readonly document = inject(DOCUMENT);

  constructor() {
    this.foldersApi.load();
    // On small screens the open drawer covers the page, so the page behind it must not scroll.
    effect(() => {
      const lock = this.navOpen() && !matchMedia(WIDE_QUERY).matches;
      this.document.documentElement.style.overflow = lock ? 'hidden' : '';
    });
    // On small screens the drawer closes after every navigation.
    this.router.events
      .pipe(filter((e) => e instanceof NavigationEnd))
      .subscribe(() => {
        if (!matchMedia(WIDE_QUERY).matches) this.navOpen.set(false);
      });
  }

  /** Growing past the drawer breakpoint turns the drawer into the normal sidebar: unlock the page. */
  @HostListener('window:resize')
  protected onResize(): void {
    if (matchMedia(WIDE_QUERY).matches) this.document.documentElement.style.overflow = '';
  }

  /** Esc closes the drawer on small screens. */
  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    if (this.navOpen() && !matchMedia(WIDE_QUERY).matches) this.navOpen.set(false);
  }

  protected toggleNav(): void {
    this.navOpen.update((open) => !open);
  }

  /** True when the library is showing the given tab, so its sidebar link is the current page. */
  /** True when the library is showing the given tab (and not a single folder), so its sidebar link is the current page. */
  protected isTab(tab: string): boolean {
    const url = this.router.parseUrl(this.url());
    return url.root.children['primary']?.segments[0]?.path === 'library' && (url.queryParams['tab'] ?? 'documents') === tab && !url.queryParams['folder'];
  }

  /** True when the library is filtered to this folder. */
  protected isFolder(id: number): boolean {
    const url = this.router.parseUrl(this.url());
    return url.root.children['primary']?.segments[0]?.path === 'library' && url.queryParams['folder'] === String(id);
  }

  protected search(event: Event, input: HTMLInputElement): void {
    event.preventDefault();
    const q = input.value.trim();
    this.router.navigate(['/library'], { queryParams: { tab: 'documents', q: q || null } });
  }

  protected closePopover(el: HTMLElement): void {
    if (el.matches(':popover-open')) el.hidePopover();
  }

  protected signOut(): void {
    this.docs.reset();
    this.auth.signOut().subscribe({ complete: () => this.router.navigateByUrl('/'), error: () => this.router.navigateByUrl('/') });
  }
}
