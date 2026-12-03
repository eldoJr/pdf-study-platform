import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  inject,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { BRAND_NAME } from '../brand';
import { Icon } from '../icon/icon';
import { Logo } from '../logo/logo';

interface NavLink {
  label: string;
  href: string;
}

/**
 * Responsive site navigation. One <nav> tree at every size: a native popover when the
 * links do not fit in the header row, an inline list when they do. The switch is measured,
 * not hard-coded to a breakpoint, so longer labels or larger text move it automatically.
 */
@Component({
  selector: 'app-site-header',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, Icon, Logo],
  templateUrl: './site-header.html',
  styleUrl: './site-header.scss',
})
export class SiteHeader {
  protected readonly brand = BRAND_NAME;
  protected readonly links: NavLink[] = [
    { label: 'Features', href: '/#features' },
    { label: 'How it works', href: '/#how-it-works' },
    { label: 'Who it’s for', href: '/#who-its-for' },
    { label: 'FAQ', href: '/#faq' },
  ];

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly inner = viewChild.required<ElementRef<HTMLElement>>('inner');
  private readonly menu = viewChild.required<ElementRef<HTMLElement>>('menu');

  constructor() {
    const destroyRef = inject(DestroyRef);

    afterNextRender(() => {
      const inner = this.inner().nativeElement;
      const menu = this.menu().nativeElement;
      let lastWidth = 0;

      const update = () => {
        const width = this.host.clientWidth;
        const isWide = this.host.classList.contains('is-wide');
        // While collapsed, only remeasure when the header has grown.
        if (!isWide && width <= lastWidth) return;
        lastWidth = width;

        const wasOpen = menu.matches(':popover-open');
        this.host.classList.add('is-measuring', 'is-wide');
        menu.removeAttribute('popover'); // inline layout is measured without the popover
        const fits = inner.scrollWidth <= inner.clientWidth;
        this.host.classList.toggle('is-wide', fits);
        if (!fits) {
          menu.setAttribute('popover', 'auto');
          if (wasOpen) menu.showPopover();
        }
        requestAnimationFrame(() => this.host.classList.remove('is-measuring'));
      };

      const observer = new ResizeObserver(update);
      observer.observe(this.host);
      observer.observe(menu);
      update();
      destroyRef.onDestroy(() => observer.disconnect());
    });
  }

  /** Close the popover after following a link inside it. */
  protected closeMenu(event: Event): void {
    const menu = this.menu().nativeElement;
    if ((event.target as HTMLElement).closest('a') && menu.matches(':popover-open')) {
      menu.hidePopover();
    }
  }
}
