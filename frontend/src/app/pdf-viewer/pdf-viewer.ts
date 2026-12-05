import { HttpClient } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  signal,
  untracked,
  viewChild,
  viewChildren,
  ViewEncapsulation,
} from '@angular/core';
import { Icon } from '../shared/icon/icon';

// Types only: the library itself is loaded on demand so it stays out of the main bundle.
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import { AiOrb } from '../shared/ai-orb/ai-orb';

const PAGE_PADDING = 32; // horizontal breathing room around a page at "fit width"
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 3;
const ZOOM_STEP = 0.25;

type PdfJs = typeof import('pdfjs-dist');

/**
 * Continuous-scroll PDF viewer. Pages render lazily as they approach the viewport, text is
 * selectable (and readable by assistive technology) through pdf.js's text layer, and
 * `goToPage()` lets the chat jump to a cited page.
 */
@Component({
  selector: 'app-pdf-viewer',
  changeDetection: ChangeDetectionStrategy.OnPush,
  // Canvas and text-layer nodes are created imperatively, so their styles must not be scoped.
  encapsulation: ViewEncapsulation.None,
  imports: [AiOrb, Icon],
  templateUrl: './pdf-viewer.html',
  styleUrl: './pdf-viewer.scss',
})
export class PdfViewer {
  readonly documentId = input.required<number>();

  private readonly http = inject(HttpClient);
  private readonly scroller = viewChild.required<ElementRef<HTMLElement>>('scroller');
  private readonly pageEls = viewChildren<ElementRef<HTMLElement>>('pg');

  protected readonly state = signal<'loading' | 'ready' | 'error'>('loading');
  protected readonly pageCount = signal(0);
  protected readonly currentPage = signal(1);
  protected readonly zoom = signal(1);
  protected readonly flash = signal<number | null>(null);
  private readonly containerWidth = signal(0);
  private readonly aspect = signal(1.414); // page height / width, refined from page 1

  protected readonly pageNumbers = computed(() => Array.from({ length: this.pageCount() }, (_, i) => i + 1));
  protected readonly pageWidth = computed(() =>
    Math.max(240, Math.round((this.containerWidth() - PAGE_PADDING) * this.zoom())),
  );
  protected readonly pageHeight = computed(() => Math.round(this.pageWidth() * this.aspect()));
  protected readonly zoomPercent = computed(() => Math.round(this.zoom() * 100));

  private pdfjs?: PdfJs;
  private pdf?: PDFDocumentProxy;
  private loadingTask?: PDFDocumentLoadingTask;
  private renderObserver?: IntersectionObserver;
  private currentObserver?: IntersectionObserver;
  private resizeObserver?: ResizeObserver;
  private readonly tasks = new Map<number, RenderTask>();
  private readonly renderedAt = new Map<number, number>(); // page -> width it was rendered at
  private loadToken = 0;
  private pendingPage?: number; // requested while the viewer was hidden
  // After jumping to a page, keep it in place for a moment while page sizes settle (scrollbars appear,
  // the real page size replaces the estimate). Without this, a jump made early lands on the wrong page.
  private anchor?: { page: number; until: number };
  private flashTimer?: ReturnType<typeof setTimeout>;

  constructor() {
    const destroyRef = inject(DestroyRef);

    effect(() => {
      const id = this.documentId();
      untracked(() => void this.load(id));
    });

    // Re-observe pages whenever the set of page elements changes.
    effect(() => {
      const els = this.pageEls();
      untracked(() => {
        this.observePages(els.map((e) => e.nativeElement));
        // A page was requested (for example from a link) before the pages were drawn.
        if (this.pendingPage && els.length) {
          const page = this.pendingPage;
          this.pendingPage = undefined;
          queueMicrotask(() => this.goToPage(page));
        }
      });
    });

    // Size changes (zoom or container resize) invalidate every rendered page.
    effect(() => {
      this.pageWidth();
      untracked(() => {
        this.keepAnchor();
        this.rerenderAll();
      });
    });

    effect(() => {
      const el = this.scroller().nativeElement;
      this.resizeObserver?.disconnect();
      this.resizeObserver = new ResizeObserver(() => {
        this.containerWidth.set(el.clientWidth);
        if (this.pendingPage && el.clientHeight > 0) {
          const page = this.pendingPage;
          this.pendingPage = undefined;
          requestAnimationFrame(() => this.goToPage(page));
        }
      });
      this.resizeObserver.observe(el);
      this.containerWidth.set(el.clientWidth);
    });

    destroyRef.onDestroy(() => {
      clearTimeout(this.flashTimer);
      this.renderObserver?.disconnect();
      this.currentObserver?.disconnect();
      this.resizeObserver?.disconnect();
      this.tasks.forEach((t) => t.cancel());
      void this.loadingTask?.destroy();
    });
  }

  // ---- public API ----

  /** Scroll to a page (1-based) and briefly outline it. */
  goToPage(page: number): void {
    const wanted = Math.max(1, Math.round(page));
    // Asked before the document has loaded (a link with ?page=): remember it and apply it once pages exist.
    if (this.pageCount() === 0) {
      this.pendingPage = wanted;
      return;
    }
    const n = Math.min(wanted, this.pageCount());
    const el = this.pageEl(n);
    // Hidden panes have no size yet (small screens). Remember the request and apply it once shown.
    if (!el || this.scroller().nativeElement.clientHeight === 0) {
      this.pendingPage = n;
      return;
    }
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.scroller().nativeElement.scrollTo({ top: el.offsetTop - 12, behavior: reduced ? 'auto' : 'smooth' });
    this.anchor = { page: n, until: performance.now() + 1500 };
    this.currentPage.set(n);
    this.flash.set(n);
    clearTimeout(this.flashTimer);
    this.flashTimer = setTimeout(() => this.flash.set(null), 1800);
  }

  // ---- toolbar ----

  protected previous(): void {
    this.goToPage(this.currentPage() - 1);
  }

  protected next(): void {
    this.goToPage(this.currentPage() + 1);
  }

  protected onPageInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    const value = parseInt(input.value, 10);
    if (Number.isFinite(value)) this.goToPage(value);
    input.value = String(this.currentPage());
  }

  protected zoomIn(): void {
    this.zoom.update((z) => Math.min(MAX_ZOOM, Math.round((z + ZOOM_STEP) * 100) / 100));
  }

  protected zoomOut(): void {
    this.zoom.update((z) => Math.max(MIN_ZOOM, Math.round((z - ZOOM_STEP) * 100) / 100));
  }

  protected fitWidth(): void {
    this.zoom.set(1);
  }

  protected retry(): void {
    void this.load(this.documentId());
  }

  // ---- loading ----

  private async load(id: number): Promise<void> {
    const token = ++this.loadToken;
    this.state.set('loading');
    this.pageCount.set(0);
    this.tasks.forEach((t) => t.cancel());
    this.tasks.clear();
    this.renderedAt.clear();

    try {
      const [pdfjs, buffer] = await Promise.all([
        this.pdfjs ? Promise.resolve(this.pdfjs) : import('pdfjs-dist'),
        this.fetchFile(id),
      ]);
      if (token !== this.loadToken) return;
      this.pdfjs = pdfjs;
      pdfjs.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.mjs';

      void this.loadingTask?.destroy();
      const loadingTask = pdfjs.getDocument({
        data: new Uint8Array(buffer),
        standardFontDataUrl: '/pdfjs/standard_fonts/',
        cMapUrl: '/pdfjs/cmaps/',
        cMapPacked: true,
      });
      const pdf = await loadingTask.promise;
      if (token !== this.loadToken) {
        void loadingTask.destroy();
        return;
      }
      this.loadingTask = loadingTask;

      const first = (await pdf.getPage(1)).getViewport({ scale: 1 });
      this.pdf = pdf;
      this.aspect.set(first.height / first.width);
      this.currentPage.set(1);
      this.pageCount.set(pdf.numPages);
      this.state.set('ready');
    } catch {
      if (token === this.loadToken) this.state.set('error');
    }
  }

  private fetchFile(id: number): Promise<ArrayBuffer> {
    return new Promise((resolve, reject) =>
      this.http
        .get(`/api/documents/${id}/file`, { responseType: 'arraybuffer' })
        .subscribe({ next: resolve, error: reject }),
    );
  }

  // ---- lazy rendering ----

  private observePages(els: HTMLElement[]): void {
    const root = this.scroller().nativeElement;
    this.renderObserver?.disconnect();
    this.currentObserver?.disconnect();

    // Render pages within ~one screen of the viewport; free the ones that scroll far away.
    this.renderObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const n = Number((entry.target as HTMLElement).dataset['page']);
          if (entry.isIntersecting) void this.renderPage(n);
          else this.unrenderPage(n);
        }
      },
      { root, rootMargin: '900px 0px' },
    );

    // The page crossing the middle of the viewport is the "current" one.
    this.currentObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) this.currentPage.set(Number((entry.target as HTMLElement).dataset['page']));
        }
      },
      { root, rootMargin: '-50% 0px -49% 0px' },
    );

    for (const el of els) {
      this.renderObserver.observe(el);
      this.currentObserver.observe(el);
    }
  }

  /** Re-align to the page we just jumped to if the layout moved under it. */
  private keepAnchor(): void {
    const anchor = this.anchor;
    if (!anchor || performance.now() > anchor.until) return;
    const el = this.pageEl(anchor.page);
    if (el) this.scroller().nativeElement.scrollTo({ top: el.offsetTop - 12, behavior: 'auto' });
  }

  private rerenderAll(): void {
    this.renderedAt.clear();
    // Re-observing makes the browser report the current intersections again.
    this.observePages(this.pageEls().map((e) => e.nativeElement));
  }

  private pageEl(n: number): HTMLElement | undefined {
    return this.pageEls()
      .map((e) => e.nativeElement)
      .find((el) => el.dataset['page'] === String(n));
  }

  private async renderPage(n: number): Promise<void> {
    const pdf = this.pdf;
    const pdfjs = this.pdfjs;
    const el = this.pageEl(n);
    const width = this.pageWidth();
    if (!pdf || !pdfjs || !el || this.renderedAt.get(n) === width) return;
    this.renderedAt.set(n, width);
    this.tasks.get(n)?.cancel();

    try {
      const page = await pdf.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: width / base.width });
      const ratio = Math.min(window.devicePixelRatio || 1, 2);

      const canvas = el.querySelector('canvas') as HTMLCanvasElement;
      canvas.width = Math.floor(viewport.width * ratio);
      canvas.height = Math.floor(viewport.height * ratio);
      canvas.style.width = `${Math.floor(viewport.width)}px`;
      canvas.style.height = `${Math.floor(viewport.height)}px`;
      el.style.blockSize = `${Math.floor(viewport.height)}px`; // real height for pages that differ from page 1

      const task = page.render({
        canvas,
        viewport,
        transform: ratio !== 1 ? [ratio, 0, 0, ratio, 0, 0] : undefined,
      });
      this.tasks.set(n, task);
      await task.promise;

      const layer = el.querySelector('.textLayer') as HTMLElement;
      layer.replaceChildren();
      layer.style.setProperty('--total-scale-factor', String(viewport.scale));
      await new pdfjs.TextLayer({ textContentSource: page.streamTextContent(), container: layer, viewport }).render();
    } catch (error) {
      // A cancelled render (scrolled away or resized) is expected; anything else gets another chance.
      if ((error as { name?: string })?.name !== 'RenderingCancelledException') this.renderedAt.delete(n);
    }
  }

  private unrenderPage(n: number): void {
    this.tasks.get(n)?.cancel();
    this.tasks.delete(n);
    this.renderedAt.delete(n);
    const el = this.pageEl(n);
    if (!el) return;
    const canvas = el.querySelector('canvas') as HTMLCanvasElement;
    canvas.width = 0; // releases the bitmap memory
    canvas.height = 0;
    (el.querySelector('.textLayer') as HTMLElement).replaceChildren();
  }
}
