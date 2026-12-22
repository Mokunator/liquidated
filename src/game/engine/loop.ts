import { MAX_FRAME_DT, MAX_TICKS_PER_FRAME, TICK_DT, TICK_RATE } from '../constants.ts';

const FRAME_BUDGET = 1000 / 144;

export interface Simulation {
  sampleInput(dt: number): void;
  simulate(dt: number): void;
  draw(dt: number, alpha: number): void;
}

/** Input is sampled once per display frame; physics remains independent of refresh rate. */
export class FrameLoop {
  private readonly game: Simulation;
  private handle = 0;
  private timer = 0;
  private interactive = false;
  private fastFrames = 0;
  private deadline = 0;
  private last = 0;
  private accumulator = 0;
  private ticks = 0;
  private seconds = 0;
  private readonly work = new Float32Array(300);
  private readonly intervals = new Float32Array(300);
  private count = 0;
  frameMs = 1000 / 60;
  tickRate = TICK_RATE;

  constructor(game: Simulation) {
    this.game = game;
  }

  get fps(): number { return 1000 / Math.max(0.01, this.frameMs); }
  get sampleCount(): number { return this.count; }

  setInteractive(active: boolean): void {
    if (active === this.interactive) return;
    this.interactive = active;
    this.fastFrames = 0;
    if (active && this.timer) {
      clearTimeout(this.timer);
      this.schedule();
    }
  }

  start(): void {
    if (this.handle || this.timer) return;
    this.last = performance.now();
    this.schedule();
  }

  stop(): void {
    cancelAnimationFrame(this.handle);
    clearTimeout(this.timer);
    this.handle = this.timer = this.fastFrames = 0;
    this.accumulator = 0;
  }

  resetSamples(): void { this.count = 0; }

  // Sort copies only on explicit diagnostics requests, never on the hot path.
  metrics() {
    const n = Math.min(this.work.length, this.count);
    const summarize = (values: Float32Array) => {
      const a = values.slice(0, n).sort();
      return { median: a[n >> 1], p95: a[Math.floor(n * 0.95)], max: a[n - 1] };
    };
    return { frames: n, cpuMs: summarize(this.work), intervalMs: summarize(this.intervals) };
  }

  private schedule = (): void => {
    this.timer = 0;
    this.handle = requestAnimationFrame(this.frame);
  };

  private frame = (): void => {
    const start = performance.now();
    const elapsed = start - this.last;
    this.last = start;
    const dt = Math.min(MAX_FRAME_DT, elapsed / 1000);
    this.frameMs += (elapsed - this.frameMs) * 0.08;
    this.game.sampleInput(dt);
    this.accumulator = Math.min(this.accumulator + dt, TICK_DT * MAX_TICKS_PER_FRAME);
    while (this.accumulator >= TICK_DT) {
      this.game.simulate(TICK_DT);
      this.accumulator -= TICK_DT;
      this.ticks++;
    }
    this.seconds += dt;
    if (this.seconds >= 0.5) {
      this.tickRate = this.ticks / this.seconds;
      this.ticks = this.seconds = 0;
    }
    this.game.draw(dt, this.accumulator / TICK_DT);
    const i = this.count++ % this.work.length;
    this.intervals[i] = elapsed;
    const end = performance.now();
    this.work[i] = end - start;

    // Combat follows the display directly: never gate raw aim on a timer.
    if (this.interactive) { this.schedule(); return; }
    // Limit GPU queue pressure on an uncapped, idle hangar. Normal 60–144 Hz
    // panels stay on native rAF here too.
    if (elapsed < FRAME_BUDGET - 0.35) this.fastFrames = Math.min(3, this.fastFrames + 1);
    else if (elapsed > 10 || this.fastFrames < 3) this.fastFrames = 0;
    if (this.fastFrames === 3) {
      this.deadline = Math.max(start - 1, Math.min(start + 1, this.deadline)) + FRAME_BUDGET;
      const slack = this.deadline - end;
      if (slack >= 1) {
        this.timer = window.setTimeout(this.schedule, slack);
        return;
      }
    }
    this.schedule();
  };
}
