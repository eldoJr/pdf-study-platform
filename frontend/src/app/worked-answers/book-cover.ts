import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
/** All a cover needs; both the static catalog and the server's book types have these. */
export interface CoverBook {
  title: string;
  edition: string;
}

/** A generated cover in place of the publisher's artwork, with a stable colour per book. */
@Component({
  selector: 'app-book-cover',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true', '[style.--h]': 'hue()' },
  styles: `
    :host {
      position: relative;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      flex: none;
      inline-size: 5.5rem;
      block-size: 7.25rem;
      padding: 0.5rem 0.4375rem;
      border-radius: 0.25rem 0.5rem 0.5rem 0.25rem;
      background:
        radial-gradient(circle at 80% 70%, hsl(calc(var(--h) + 40) 70% 60% / 0.7), transparent 45%),
        linear-gradient(160deg, hsl(var(--h) 55% 38%), hsl(calc(var(--h) + 25) 60% 18%));
      box-shadow: inset 4px 0 0 rgb(0 0 0 / 0.18), 0 6px 14px -6px rgb(0 0 0 / 0.4);
      color: #fff;
      overflow: hidden;
      box-sizing: border-box;
    }
    :host(.large) { inline-size: 8.5rem; block-size: 11rem; padding: 0.75rem 0.625rem; }
    .t { font-family: Georgia, 'Times New Roman', serif; font-size: 0.625rem; font-weight: 700; line-height: 1.15; text-transform: uppercase; letter-spacing: 0.02em; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 4; line-clamp: 4; overflow: hidden; }
    :host(.large) .t { font-size: 0.875rem; }
    .e { font-size: 0.5rem; opacity: 0.8; }
    :host(.large) .e { font-size: 0.6875rem; }
  `,
  template: `<span class="t">{{ book().title }}</span><span class="e">{{ book().edition }}</span>`,
})
export class BookCover {
  readonly book = input.required<CoverBook>();
  protected readonly hue = computed(() => {
    let h = 0;
    for (const ch of this.book().title + this.book().edition) h = (h * 31 + ch.charCodeAt(0)) % 360;
    return h;
  });
}
