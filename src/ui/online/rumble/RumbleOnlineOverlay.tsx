/**
 * The online layer over the GAME screen (default export, lazy-loaded by App.tsx only while an online match or its results
 * are showing, see src/app/rumbleOverlayHost.ts): the connection chip and the reconnect banner during the match, the results
 * over the frozen board when it ends, and a failure card if the connection is lost for good. It never draws on the board's
 * rows: the chip is a small corner mark and the banner a strip at the top edge, shown only while the connection is not up.
 */
import { useEffect, useState } from 'react';
import { onlineFlow, useRumbleOnline } from '../../../app/rumbleOnline';
import type { RemoteStatus } from '../../../app/remoteMatch';
import { TelemetryCollector, browserFamily, deviceClass } from '../../../net/client/telemetry';
import { NetStatusChip, ReconnectBanner } from './NetStatus';
import { resultsModel } from './models';
import { ResultsPanel } from './ResultsPanel';
import { FeedbackForm } from './FeedbackForm';
import { ErrorBody } from './StatusScreens';
import { platformEnabled } from '../../../online/platform/enabled';
import { PlatformMatchSignals, PlatformResultsExtra } from '../platform/connected';
import './rumble.css';

/** How often a performance report goes to the test host while the player has opted in (the server reads at most one per 4 s). */
const TELEMETRY_EVERY_MS = 10_000;

/** How long the game page took to load (first request to the load event), in ms; 0 when the browser cannot say. */
function pageLoadMs(): number {
  const nav = performance.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming | undefined;
  return nav && nav.loadEventEnd > 0 ? nav.loadEventEnd : 0;
}

/**
 * The opt-in performance report (docs/ops/CONTROL_CENTRE.md): runs only while an online match is on screen, the player ticked "share
 * performance details" AND the room is a founder-controlled test that asked for it. Frame times come from the page's own animation
 * frames, ping from the match connection; nothing else is read. Cleaned up the moment any condition stops holding.
 */
function useTelemetrySender(active: boolean): void {
  useEffect(() => {
    if (!active || typeof window === 'undefined') return;
    const ua = navigator.userAgent;
    const collector = new TelemetryCollector(
      deviceClass(ua, navigator.maxTouchPoints ?? 0, Math.min(window.screen.width, window.screen.height)),
      browserFamily(ua),
      pageLoadMs(),
    );
    let raf = 0;
    let last = 0;
    const frame = (t: number) => {
      if (last > 0) collector.frame(t - last);
      last = t;
      raf = requestAnimationFrame(frame);
    };
    // the gap while the tab was hidden is not a stall
    const onVisibility = () => {
      last = 0;
    };
    document.addEventListener('visibilitychange', onVisibility);
    raf = requestAnimationFrame(frame);
    const ping = setInterval(() => collector.rtt(onlineFlow.driverStatus()?.rttMs ?? null), 1000);
    const send = setInterval(() => {
      const msg = collector.snapshot();
      if (msg) onlineFlow.sendTelemetry(msg);
    }, TELEMETRY_EVERY_MS);
    const onError = () => collector.error();
    window.addEventListener('error', onError);
    return () => {
      cancelAnimationFrame(raf);
      clearInterval(ping);
      clearInterval(send);
      window.removeEventListener('error', onError);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [active]);
}

export default function RumbleOnlineOverlay() {
  const s = useRumbleOnline();
  useTelemetrySender(s.step === 'match' && s.shareTelemetry && !!s.lobby?.controlled?.telemetry);
  const [live, setLive] = useState<RemoteStatus | null>(() => onlineFlow.driverStatus());
  // the driver's own status (ping, connection) is polled while a match runs; the timer ends with the match
  useEffect(() => {
    if (s.step !== 'match') return;
    setLive(onlineFlow.driverStatus());
    const id = setInterval(() => setLive(onlineFlow.driverStatus()), 250);
    return () => clearInterval(id);
  }, [s.step]);

  if (s.step === 'results' && s.results) {
    const me = s.lobby && s.lobby.you !== null ? s.lobby.members[s.lobby.you] : undefined;
    return (
      <ResultsPanel
        view={resultsModel(s.results, onlineFlow.youSeat())}
        isHost={!!me?.isHost}
        canRematch={s.status === 'connected' && s.lobby?.phase === 'results'}
        onRematch={onlineFlow.rematch}
        onMenu={onlineFlow.backToMenu}
        extra={
          <>
            {platformEnabled() && <PlatformResultsExtra />}
            {/* a controlled test session only: a new form for every match */}
            {s.lobby?.controlled && <FeedbackForm key={s.results.matchId} onSend={onlineFlow.sendFeedback} />}
          </>
        }
      />
    );
  }
  if (s.step === 'error') {
    return (
      <div className="mn-overlay ro-error-wrap">
        <ErrorBody
          reason={s.error?.reason ?? 'unknown'}
          detail={s.error?.detail ?? null}
          onRetry={onlineFlow.retry}
          onBack={onlineFlow.dismissError}
        />
      </div>
    );
  }
  if (s.step !== 'match') return null;
  const status = live ?? {
    connection: s.status === 'idle' ? 'connecting' : s.status,
    rttMs: null,
    detail: s.statusDetail,
  };
  return (
    <div className="mn-overlay ro-hud" data-testid="ro-hud">
      <NetStatusChip status={status} />
      {platformEnabled() && <PlatformMatchSignals />}
      <ReconnectBanner status={status} onRetry={onlineFlow.retry} onMenu={onlineFlow.backToMenu} />
    </div>
  );
}
