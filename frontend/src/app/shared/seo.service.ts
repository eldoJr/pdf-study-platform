import { DOCUMENT } from '@angular/common';
import { inject, Injectable } from '@angular/core';
import { Meta } from '@angular/platform-browser';
import { ActivatedRouteSnapshot, NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';

/** Pages that search engines may show. Everything else is the signed-in app. */
const PUBLIC_PATHS = new Set(['/', '/login', '/signup']);

const DEFAULT_DESCRIPTION =
  'Upload your lecture slides, textbooks or papers. Ask questions with cited answers, then study with summaries, flashcards, quizzes, timed practice tests and quick challenges built from your own pages.';

/**
 * Keeps the page's meta tags in step with the route: description (from route data), social
 * titles (from the page title), an absolute canonical URL and preview image, and noindex for
 * pages behind sign-in.
 */
@Injectable({ providedIn: 'root' })
export class SeoService {
  private readonly meta = inject(Meta);
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);

  start(): void {
    this.router.events.pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd)).subscribe((e) => {
      // The title strategy sets document.title during the same navigation; read it once it has.
      queueMicrotask(() => this.update(e.urlAfterRedirects));
    });
  }

  private update(url: string): void {
    const path = url.split(/[?#]/)[0] || '/';
    const isPublic = PUBLIC_PATHS.has(path);
    const origin = this.document.location.origin;
    const title = this.document.title;
    const description = this.deepest(this.router.routerState.snapshot.root).data['description'] ?? DEFAULT_DESCRIPTION;

    this.meta.updateTag({ name: 'description', content: description });
    this.meta.updateTag({ name: 'robots', content: isPublic ? 'index, follow, max-image-preview:large' : 'noindex, nofollow' });
    this.meta.updateTag({ property: 'og:title', content: title });
    this.meta.updateTag({ name: 'twitter:title', content: title });
    this.meta.updateTag({ property: 'og:description', content: description });
    this.meta.updateTag({ name: 'twitter:description', content: description });
    this.meta.updateTag({ property: 'og:url', content: origin + path });
    // Preview images need an absolute address.
    this.meta.updateTag({ property: 'og:image', content: `${origin}/og-image.jpg` });
    this.meta.updateTag({ name: 'twitter:image', content: `${origin}/og-image.jpg` });
    this.canonical(isPublic ? origin + path : null);
  }

  private deepest(route: ActivatedRouteSnapshot): ActivatedRouteSnapshot {
    let r = route;
    while (r.firstChild) r = r.firstChild;
    return r;
  }

  private canonical(href: string | null): void {
    let link = this.document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!href) {
      link?.remove();
      return;
    }
    if (!link) {
      link = this.document.createElement('link');
      link.rel = 'canonical';
      this.document.head.appendChild(link);
    }
    link.href = href;
  }
}
