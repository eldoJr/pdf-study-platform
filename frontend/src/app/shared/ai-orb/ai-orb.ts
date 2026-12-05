import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { MODE_FRAMES, paintFrame, resolvePreset, type OrbState } from 'thinking-orbs/engine';

/** What the app is doing. Screens speak in these; only the table below knows the animations. */
export const AI_ORB_STATES = [
  'idle',
  'listening',
  'thinking',
  'reasoning',
  'tool-call',
  'tool-result',
  'streaming',
  'waiting-approval',
  'error',
  'done',
] as const;
export type AiOrbState = (typeof AI_ORB_STATES)[number];

/** Tint of the orb, always a theme token. */
export type AiOrbTone = 'muted' | 'primary' | 'attention' | 'critical';
export type AiOrbSize = 'sm' | 'md' | 'lg';

interface OrbVisual {
  orb: OrbState;
  tone: AiOrbTone;
  /** Multiplier on the library's tuned speed. */
  speed: number;
  /** A frozen frame instead of an animation. */
  paused: boolean;
  /** A resting state: it moves for `settleMs`, then holds still. */
  settles: boolean;
}

const CALM = 0.6;
const live = (orb: OrbState): OrbVisual => ({ orb, tone: 'primary', speed: 1, paused: false, settles: false });

const VISUALS: Record<AiOrbState, OrbVisual> = {
  idle: { orb: 'breathing', tone: 'muted', speed: CALM, paused: false, settles: true },
  done: { orb: 'breathing', tone: 'primary', speed: CALM, paused: false, settles: true },
  error: { orb: 'breathing', tone: 'critical', speed: 1, paused: true, settles: false },
  listening: { orb: 'listening', tone: 'primary', speed: 1, paused: false, settles: true },
  thinking: live('working'),
  reasoning: live('solving'),
  streaming: live('composing'),
  'tool-call': live('searching'),
  'tool-result': live('connecting'),
  'waiting-approval': { orb: 'shaping', tone: 'attention', speed: 0.8, paused: false, settles: true },
};

/** Theme variables per tone. The first one that resolves wins. */
const TONE_TOKENS: Record<AiOrbTone, readonly string[]> = {
  attention: ['--color-warning', '--color-amber-500'],
  critical: ['--color-danger'],
  muted: ['--color-text-muted', '--color-slate-500'],
  primary: ['--color-brand-600', '--color-primary'],
};

export const AI_ORB_LABELS: Record<AiOrbState, string> = {
  done: 'Finished',
  error: 'Something went wrong',
  idle: 'Ready',
  listening: 'Listening',
  reasoning: 'Working it out',
  streaming: 'Writing',
  thinking: 'Thinking',
  'tool-call': 'Searching your material',
  'tool-result': 'Reading results',
  'waiting-approval': 'Waiting for your answer',
};

const SIZE_PX: Record<AiOrbSize, 20 | 32 | 64> = { sm: 20, md: 32, lg: 64 };

type Tint = { r: number; g: number; b: number };

let painter: CanvasRenderingContext2D | null | undefined;

/**
 * The orb paints on a canvas and takes its tint as RGB, while the theme defines tokens in any CSS
 * colour syntax. The browser resolves the token on a hidden probe and a 1×1 canvas converts it.
 */
function resolveTint(tokens: readonly string[], host: HTMLElement): Tint | undefined {
  const probe = document.createElement('span');
  probe.style.display = 'none';
  probe.style.color = tokens.reduceRight((fallback, token) => `var(${token}, ${fallback})`, 'transparent');
  host.append(probe);
  const computed = getComputedStyle(probe).color;
  probe.remove();

  if (painter === undefined) {
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    painter = canvas.getContext('2d', { willReadFrequently: true });
  }
  if (!painter || !computed) return undefined;
  painter.clearRect(0, 0, 1, 1);
  painter.fillStyle = 'transparent';
  painter.fillStyle = computed;
  painter.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = painter.getImageData(0, 0, 1, 1).data;
  return a ? { r, g, b } : undefined;
}

/**
 * Animated activity indicator over the `thinking-orbs` engine. Pass what is happening; the orb
 * picks the animation, its pace and a theme tint. Resting states stop moving after a few seconds
 * (WCAG 2.2.2), `prefers-reduced-motion` gets a still frame, and it pauses while off screen.
 */
@Component({
  selector: 'app-ai-orb',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<canvas #cv></canvas>`,
  styles: `
    :host { position: relative; display: inline-block; flex: none; line-height: 0; vertical-align: middle; }
    canvas { display: block; inline-size: 100%; block-size: 100%; }
  `,
  host: {
    '[attr.data-state]': 'state()',
    '[attr.data-orb]': 'visual().orb',
    '[attr.role]': 'decorative() ? null : "img"',
    '[attr.aria-hidden]': 'decorative() ? "true" : null',
    '[attr.aria-label]': 'decorative() ? null : (label() ?? defaultLabel())',
    '[style.inline-size.px]': 'px()',
    '[style.block-size.px]': 'px()',
  },
})
export class AiOrb {
  readonly state = input<AiOrbState>('thinking');
  /** `sm` sits inline with text (20 px), `md` is a compact avatar (32 px), `lg` an avatar (64 px). */
  readonly size = input<AiOrbSize>('sm');
  /** Accessible name; defaults to a short phrase describing the state. */
  readonly label = input<string>();
  /** Hide from assistive technology when nearby text already says the same. */
  readonly decorative = input(false);
  /** A theme variable that replaces the state's tint, e.g. `--color-brand-700`. */
  readonly colorToken = input<string>();
  /** How long a resting state keeps moving before it holds still, ms. */
  readonly settleMs = input(5000);

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('cv');
  private readonly settledState = signal<AiOrbState | null>(null);
  private readonly reduced =
    typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)').matches : false;

  protected readonly visual = computed(() => VISUALS[this.state()]);
  protected readonly defaultLabel = computed(() => AI_ORB_LABELS[this.state()]);
  protected readonly px = computed(() => SIZE_PX[this.size()]);

  constructor() {
    // A resting state moves for `settleMs`, then holds still. Any state change starts over.
    effect((onCleanup) => {
      const state = this.state();
      this.settledState.set(null);
      if (!this.visual().settles) return;
      const timer = setTimeout(() => this.settledState.set(state), this.settleMs());
      onCleanup(() => clearTimeout(timer));
    });

    effect((onCleanup) => {
      const canvas = this.canvas().nativeElement;
      const visual = this.visual();
      const px = this.px();
      const paused = visual.paused || this.reduced || this.settledState() === this.state();
      const token = this.colorToken();
      const tint = resolveTint(token ? [token] : TONE_TOKENS[visual.tone], this.host.nativeElement);

      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(px * dpr);
      canvas.height = Math.round(px * dpr);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const { mode, speed: baseSpeed, opts } = resolvePreset(visual.orb, px);
      const speed = baseSpeed * visual.speed;
      const draw = (t: number) => {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, px, px);
        paintFrame(ctx, MODE_FRAMES[mode](px, t, opts), false, tint);
      };

      // A still frame for reduced motion, resting states and the error state.
      if (this.reduced) {
        draw(0.6);
        return;
      }
      draw(performance.now() / 1000 * speed);

      let raf = 0;
      let running = false;
      let visible = true;
      const loop = () => {
        draw(performance.now() / 1000 * speed);
        if (running) raf = requestAnimationFrame(loop);
      };
      const start = () => {
        if (running || paused) return;
        running = true;
        raf = requestAnimationFrame(loop);
      };
      const stop = () => {
        running = false;
        cancelAnimationFrame(raf);
      };
      const io = new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
        if (visible && document.visibilityState !== 'hidden') start();
        else stop();
      });
      io.observe(canvas);
      const onVisibility = () => {
        if (document.visibilityState === 'hidden') stop();
        else if (visible) start();
      };
      document.addEventListener('visibilitychange', onVisibility);

      onCleanup(() => {
        stop();
        io.disconnect();
        document.removeEventListener('visibilitychange', onVisibility);
      });
    });
  }
}
