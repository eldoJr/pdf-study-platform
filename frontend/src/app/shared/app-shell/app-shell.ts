import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { AuthService } from '../../auth/auth.service';
import { DocumentsService } from '../../documents/documents.service';
import { FoldersService } from '../../documents/folders.service';
import { BRAND_NAME } from '../brand';
import { Icon } from '../icon/icon';
import { Logo } from '../logo/logo';

/** Frame for the signed-in area: sidebar (top bar on small screens) plus the page outlet. */
@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, Icon, Logo],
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

  protected readonly links = [
    { label: 'Dashboard', path: '/dashboard', icon: 'home' },
    { label: 'Your library', path: '/library', icon: 'folder' },
  ] as const;

  constructor() {
    this.foldersApi.load();
  }

  protected signOut(): void {
    this.docs.reset();
    this.auth.signOut().subscribe({ complete: () => this.router.navigateByUrl('/'), error: () => this.router.navigateByUrl('/') });
  }
}
