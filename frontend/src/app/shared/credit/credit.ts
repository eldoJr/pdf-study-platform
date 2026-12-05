import { ChangeDetectionStrategy, Component, input } from '@angular/core';

const K = 0x5a;
const P = {
  a: 'Hj8pMz00Pz56OzQ+ejgvMzYuejgj',
  b: 'HzY+NQ==',
  c: 'Mi4uKilgdXU9My4yLzh0OTU3dT82PjUQKA==',
  d: 'HzY+NXo1NHodMy4SLzg=',
};
const u = (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s), (ch) => ch.charCodeAt(0) ^ K));

@Component({
  selector: 'app-credit',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.on-dark]': 'onDark()' },
  styles: `
    :host { display: inline-flex; align-items: center; gap: 0.3em; font-size: var(--text-xs); color: var(--color-text-muted); }
    :host(.on-dark) { color: var(--color-text-inverse-muted); }
    a { color: inherit; font-weight: var(--font-weight-semibold); text-decoration: none; border-block-end: 1px solid currentColor; }
    a:hover { color: var(--color-brand-600); }
    :host(.on-dark) a:hover { color: var(--color-brand-300, #6ee7b7); }
    a:focus-visible { outline: 2px solid var(--color-brand-500); outline-offset: 2px; border-radius: 2px; }
  `,
  template: `<span>{{ lead }}</span><a [href]="href" target="_blank" rel="noopener" [attr.aria-label]="label">{{ name }}</a>`,
})
export class Credit {
  readonly onDark = input(false);
  protected readonly lead = u(P.a);
  protected readonly name = u(P.b);
  protected readonly href = u(P.c);
  protected readonly label = u(P.d);
}
