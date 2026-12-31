/**
 * Opt-in beta telemetry collector (docs/ops/CONTROL_CENTRE.md). Pure data in, one `TelemetryMsg` out: frame times and ping samples go in,
 * a small summary comes out and the window restarts. It knows no clock, no DOM and no network; the overlay feeds it and sends the result.
 * What leaves the browser is only what `TelemetryMsg` can hold: frame rate, ping, jitter, a coarse device class and browser family,
 * an error count. No user agent text, no name, no address, no identifier.
 */
import { STALL_FRAME_MS, TELEMETRY_BROWSERS, TELEMETRY_DEVICES } from '../protocol';
import type { TelemetryMsg } from '../protocol';

const MAX_FRAMES = 3000;
const MAX_RTT = 600;

const r1 = (x: number): number => Math.round(x * 10) / 10;

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * p) - 1))]!;
}

export class TelemetryCollector {
  private frames: number[] = [];
  private rtts: number[] = [];
  private errors = 0;
  private stalls = 0;
  private stallMax = 0;

  constructor(
    private readonly device: TelemetryMsg['device'],
    private readonly browser: TelemetryMsg['browser'],
    private readonly loadMs = 0,
  ) {}

  /**
   * One rendered frame took `dtMs` since the previous one. A long gap (up to 10 s) is counted as a stall; gaps over 2 s are left out of
   * the frame rate. The caller must not feed the gap of a hidden tab.
   */
  frame(dtMs: number): void {
    if (!Number.isFinite(dtMs) || dtMs <= 0 || dtMs > 10_000) return;
    if (dtMs >= STALL_FRAME_MS) {
      this.stalls++;
      this.stallMax = Math.max(this.stallMax, dtMs);
    }
    if (dtMs > 2000) return;
    this.frames.push(dtMs);
    if (this.frames.length > MAX_FRAMES) this.frames.shift();
  }

  /** The match connection's latest round-trip time; null (unknown) is ignored. */
  rtt(ms: number | null): void {
    if (ms === null || !Number.isFinite(ms) || ms < 0 || ms > 60_000) return;
    this.rtts.push(ms);
    if (this.rtts.length > MAX_RTT) this.rtts.shift();
  }

  /** A page error was caught (counted only). */
  error(): void {
    this.errors++;
  }

  /** The report for the window so far, or null when there is nothing worth sending (no frames). The window restarts. */
  snapshot(): TelemetryMsg | null {
    if (this.frames.length < 30) return null;
    const total = this.frames.reduce((a, b) => a + b, 0);
    const sortedFrames = [...this.frames].sort((a, b) => a - b);
    const sortedRtt = [...this.rtts].sort((a, b) => a - b);
    let jitter = 0;
    if (this.rtts.length > 1) {
      let sum = 0;
      for (let i = 1; i < this.rtts.length; i++) sum += Math.abs(this.rtts[i]! - this.rtts[i - 1]!);
      jitter = sum / (this.rtts.length - 1);
    }
    const msg: TelemetryMsg = {
      fps: Math.min(1000, r1((this.frames.length * 1000) / total)),
      frameP95Ms: r1(percentile(sortedFrames, 0.95)),
      rttP50Ms: r1(percentile(sortedRtt, 0.5)),
      rttP95Ms: r1(percentile(sortedRtt, 0.95)),
      jitterMs: r1(jitter),
      rttSamples: this.rtts.length,
      loadMs: Math.max(0, Math.min(600_000, Math.round(this.loadMs))),
      errors: Math.min(100_000, this.errors),
      stalls: Math.min(100_000, this.stalls),
      stallMaxMs: Math.min(60_000, Math.round(this.stallMax)),
      device: this.device,
      browser: this.browser,
    };
    this.frames = [];
    this.rtts = [];
    this.errors = 0;
    this.stalls = 0;
    this.stallMax = 0;
    return msg;
  }
}

/** A coarse class from the user agent and the screen; the text itself is never kept or sent. */
export function deviceClass(ua: string, touchPoints: number, shortSide: number): TelemetryMsg['device'] {
  const u = ua.toLowerCase();
  const touch = touchPoints > 0 || /android|iphone|ipad|ipod|mobile/.test(u);
  if (!touch) return 'desktop';
  if (/ipad|tablet/.test(u) || shortSide >= 700) return 'tablet';
  return /iphone|ipod|android|mobile/.test(u) || shortSide > 0 ? 'phone' : 'other';
}

export function browserFamily(ua: string): TelemetryMsg['browser'] {
  const u = ua.toLowerCase();
  if (/edg\//.test(u)) return 'edge';
  if (/firefox|fxios/.test(u)) return 'firefox';
  if (/chrome|crios|chromium/.test(u)) return 'chrome';
  if (/safari/.test(u)) return 'safari';
  return 'other';
}

// the lists the server accepts: kept in step here so a mismatch fails a test, not a player
export const ACCEPTED_DEVICES: readonly string[] = TELEMETRY_DEVICES;
export const ACCEPTED_BROWSERS: readonly string[] = TELEMETRY_BROWSERS;
