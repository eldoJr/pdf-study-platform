import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/** Lumina mark. Sized by the parent's font-size (1em square). Decorative: pair with the wordmark text. */
@Component({
  selector: 'app-logo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true' },
  styles: `
    :host { display: inline-block; flex: none; inline-size: 1em; block-size: 1em; }
    img { display: block; inline-size: 100%; block-size: 100%; }
  `,
  template: `<img [src]="src()" alt="" width="32" height="32" />`,
})
export class Logo {
  /** Use the light variant on dark backgrounds. */
  readonly onDark = input(false);
  protected readonly src = computed(() => (this.onDark() ? 'logo-mark-light.svg' : 'logo-mark.svg'));
}
