import { describe, expect, it } from 'vitest';
import { validateTelemetry } from '../../src/net/protocol';
import { TelemetryCollector, browserFamily, deviceClass } from '../../src/net/client/telemetry';

describe('opt-in telemetry collector', () => {
  it('summarises a window into a message the server accepts, then starts a new window', () => {
    const c = new TelemetryCollector('phone', 'safari', 2400);
    for (let i = 0; i < 120; i++) c.frame(i % 40 === 0 ? 40 : 16.7);
    for (const r of [30, 34, 31, 80, 33]) c.rtt(r);
    c.error();
    const msg = c.snapshot();
    expect(msg).not.toBeNull();
    expect(validateTelemetry(msg)).toEqual(msg);
    expect(msg).toMatchObject({ device: 'phone', browser: 'safari', rttSamples: 5, errors: 1, loadMs: 2400 });
    expect(msg!.fps).toBeGreaterThan(50);
    expect(msg!.rttP50Ms).toBe(33);
    expect(msg!.jitterMs).toBeGreaterThan(0);
    expect(c.snapshot()).toBeNull(); // nothing new since
  });
  it("sends nothing without enough frames and ignores a hidden tab's huge gaps and unknown pings", () => {
    const c = new TelemetryCollector('desktop', 'chrome');
    for (let i = 0; i < 10; i++) c.frame(16.7);
    expect(c.snapshot()).toBeNull();
    c.frame(30_000);
    c.rtt(null);
    c.rtt(Number.NaN);
    for (let i = 0; i < 40; i++) c.frame(16.7);
    const m = c.snapshot()!;
    expect(m.rttSamples).toBe(0);
    expect(m.fps).toBeCloseTo(59.9, 0);
    expect(validateTelemetry(m)).not.toBeNull();
  });
  it('counts long frames as main-thread stalls, not the gap of a sleeping page', () => {
    const c = new TelemetryCollector('phone', 'chrome');
    for (let i = 0; i < 40; i++) c.frame(16.7);
    c.frame(250);
    c.frame(3000);
    c.frame(60_000);
    const m = c.snapshot()!;
    expect(m).toMatchObject({ stalls: 2, stallMaxMs: 3000 });
    expect(validateTelemetry(m)).toEqual(m);
    for (let i = 0; i < 40; i++) c.frame(16.7);
    expect(c.snapshot()).toMatchObject({ stalls: 0, stallMaxMs: 0 });
  });
  it('classes devices and browsers coarsely, without keeping the user agent', () => {
    const iphone =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
    const mac =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15';
    const chrome =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';
    expect(deviceClass(iphone, 5, 390)).toBe('phone');
    expect(deviceClass(mac, 0, 900)).toBe('desktop');
    expect(deviceClass('Mozilla/5.0 (iPad)', 5, 820)).toBe('tablet');
    expect(browserFamily(iphone)).toBe('safari');
    expect(browserFamily(chrome)).toBe('chrome');
    expect(browserFamily('Mozilla/5.0 Gecko/20100101 Firefox/120.0')).toBe('firefox');
    expect(browserFamily(`${chrome} Edg/120.0`)).toBe('edge');
  });
});
