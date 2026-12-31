/**
 * The online screens of a PLATFORM build (docs/PLATFORM_CLIENT.md): the existing entry / room / results / match views with
 * the platform's parts plugged into their extension slots, connected to the two stores (the online flow and the platform
 * controller, both from src/app/rumbleOnline.ts). Mounted by RumbleOnlineScreen / RumbleOnlineOverlay ONLY when
 * `platformEnabled()`; without it those screens render exactly as before. Online chunk only.
 */
import { useEffect, useState } from 'react';
import { CHARACTERS } from '../../../sim';
import type { CharacterId } from '../../../sim';
import { onlineFlow, platform, useRumbleOnline } from '../../../app/rumbleOnline';
import type { PlatformController } from '../../../online/platform/controller';
import { careerPollDelays } from '../career/poll';
import { privateBeta } from '../../../online/platform/enabled';
import { signalPlace, signalsFor } from '../../../online/platform/signals';
import { EntryScreen } from '../rumble/EntryScreen';
import type { EntryProps } from '../rumble/EntryScreen';
import { RoomScreen } from '../rumble/RoomScreen';
import type { RoomProps } from '../rumble/RoomScreen';
import { CareerResult } from '../career/CareerResult';
import type { CareerResultState } from '../career/CareerResult';
import { PlayerCard } from '../career/banners';
import { MemberMenu, MemberMenuButton, VerifiedBadge } from './MemberMenu';
import { memberTarget, partyLine } from './models';
import { PlatformPanel } from './PlatformPanel';
import { MatchSignalButton, SignalPanel } from './Signals';
import './platform.css';

/** The controller of this build (these components are only mounted when it exists). */
const pf = (): PlatformController => platform!;

/** While mounted, the platform polls the party (and invitations); it stops when the panel goes away. */
function usePlatformVisible(): void {
  useEffect(() => pf().actions.show(), []);
}

/** The room this client is in, as the party panel needs it (null at the entry). */
function useInRoom(): string | null {
  return useRumbleOnline((s) =>
    s.step === 'entry' || s.step === 'error' ? null : (s.lobby?.code ?? s.roomCode ?? null),
  );
}

/** The quick-signal picker state for the room's current phase. */
function useSignals() {
  const s = useRumbleOnline();
  const place = s.lobby ? signalPlace(s.lobby.phase, s.lobby.settings.game) : null;
  return {
    options: place ? signalsFor(place) : [],
    feed: s.signals,
    canSend: s.status === 'connected' && place !== null && !s.signalsBlocked,
    blocked: s.signalsBlocked,
    onSend: (id: string) => void onlineFlow.sendSignal(id),
  };
}

/**
 * The founder-controlled private test (docs/ops/CONTROL_CENTRE.md): shown only to a signed-in player while the test host has a test room
 * open. One button asks the platform for a ticket and joins that room; there is no code to type and no way to make another room here.
 */
function TestSessionCard() {
  const state = pf().useStore();
  const t = state.testSession;
  if (state.phase !== 'ready' || !t?.open) return null;
  const busy = state.handoff !== 'idle' || state.busy === 'handoff';
  return (
    <section className="ro-card pf-test-card" aria-label="Private test" data-testid="pf-test-card">
      <small className="mn-kicker">Private test</small>
      <h3>A test session is open</h3>
      <p className="ro-sub">
        The test host is running a multiplayer test ({t.maxPlayers} players). Join to wait in its lobby; the
        host starts the match.
      </p>
      <button
        type="button"
        className="mn-btn mn-primary"
        data-testid="pf-join-test"
        disabled={busy}
        onClick={() => void pf().actions.joinTestSession()}
      >
        Join the test session
      </button>
    </section>
  );
}

/**
 * Quick Match (docs/ops/HOSTED_QUICK_MATCH.md): on a hosted beta the server keeps one casual match open, so a guest can play without waiting for
 * anyone. One button, no code, no settings. The server says whether it pays Career XP; the card repeats it.
 */
function QuickMatchCard() {
  const state = pf().useStore();
  const q = state.quickMatch;
  if (state.phase !== 'ready' || !q) return null;
  const busy = state.handoff !== 'idle' || state.busy === 'handoff';
  const open = q.state === 'open';
  return (
    <section className="ro-card pf-quick-card" aria-label="Quick Match" data-testid="pf-quick-card">
      <small className="mn-kicker">Quick Match</small>
      <h3>Jump into a casual match</h3>
      <p className="ro-sub" role="status" data-testid="pf-quick-status">
        {open
          ? `${q.humans} of ${q.maxPlayers} players waiting. Bots fill the rest and it starts on its own.`
          : q.state === 'paused'
            ? 'The host is running an organised test right now. Quick Match returns afterwards.'
            : `Every casual match is busy right now. Try again in ${Math.max(5, q.retryAfterSec)} seconds.`}
      </p>
      <p className="ro-sub ro-keep" data-testid="pf-quick-xp">
        {q.xpAwarded
          ? 'Counts as a public match: Career XP when at least two real players finish it.'
          : 'Casual practice: no Career XP on this server.'}
      </p>
      <button
        type="button"
        className="mn-btn mn-primary"
        data-testid="pf-join-quick"
        disabled={busy || !open}
        onClick={() => void pf().actions.joinQuickMatch()}
      >
        Quick Match
      </button>
    </section>
  );
}

export function PlatformEntryScreen(props: EntryProps) {
  usePlatformVisible();
  const state = pf().useStore();
  const inRoom = useInRoom();
  const fighterName = CHARACTERS[props.fighter as CharacterId]?.name ?? props.fighter;
  return (
    <EntryScreen
      {...props}
      privateBeta={privateBeta()}
      extra={
        <>
          <QuickMatchCard />
          <TestSessionCard />
          <PlatformPanel
            state={state}
            act={pf().actions}
            fighterName={fighterName}
            inRoom={inRoom}
            privateBeta={privateBeta()}
          />
        </>
      }
    />
  );
}

/**
 * The platform's last notice (a report sent, a mute done, a refusal) inside the room: the entry screen's panel is not on screen
 * there, and an action taken from a member's menu must say that it worked.
 */
function RoomMessage() {
  const state = pf().useStore();
  const m = state.message;
  if (!m) return null;
  return (
    <div className={`pf-message ${m.tone}`} role="status" data-testid="pf-message">
      <span>{m.text}</span>
      <button
        type="button"
        className="ro-x"
        aria-label="Dismiss"
        data-testid="pf-message-dismiss"
        onClick={() => pf().actions.dismissMessage(m.id)}
      >
        ×
      </button>
    </div>
  );
}

/** The party, compact, inside the room: who is in it and whether its room is this one. */
function RoomParty({ inRoom, privateRoom }: { inRoom: string | null; privateRoom: boolean }) {
  const state = pf().useStore();
  const p = state.party;
  if (state.phase !== 'ready' || !p) return null;
  const line = partyLine(p, inRoom, state.handoff);
  return (
    <section className="ro-card pf-room-party" aria-label="Your party" data-testid="pf-room-party">
      <small className="mn-kicker">Your party</small>
      <p className="ro-sub" data-testid="pf-room-party-members">
        {p.members.map((m) => m.displayName).join(', ')}
      </p>
      <p className="ro-sub" data-testid="pf-room-party-status" role="status">
        {line.text}
      </p>
      {state.stale && (
        <p className="ro-hint bad" data-testid="pf-stale">
          The player service is not answering. The room is not affected.
        </p>
      )}
      {line.canJoin && (
        <button
          type="button"
          className="mn-btn mn-secondary"
          data-testid="pf-party-join-match"
          onClick={() => {
            onlineFlow.leaveRoom();
            void pf().actions.joinMatch();
          }}
        >
          Go to the party room
        </button>
      )}
      {line.canShare && privateRoom && inRoom && (
        <button
          type="button"
          className="mn-btn mn-secondary"
          data-testid="pf-party-share-room"
          disabled={state.handoff !== 'idle' || state.busy === 'handoff'}
          onClick={() => void pf().actions.shareRoom(inRoom)}
        >
          Send this room to my party
        </button>
      )}
    </section>
  );
}

export function PlatformRoomScreen(props: RoomProps) {
  usePlatformVisible();
  const state = pf().useStore();
  const flow = useRumbleOnline();
  const signals = useSignals();
  const inRoom = useInRoom();
  const [menuFor, setMenuFor] = useState<number | null>(null);
  const members = props.lobby.members;
  const target = menuFor !== null && members[menuFor] ? memberTarget(members[menuFor]!) : null;
  const act = pf().actions;
  return (
    <RoomScreen
      {...props}
      extra={
        <>
          <RoomMessage />
          <RoomCareerCard />
          <RoomParty inRoom={inRoom} privateRoom={props.lobby.private} />
          <SignalPanel {...signals} />
        </>
      }
      memberExtra={(i) => {
        const m = members[i];
        if (!m) return null;
        const t = memberTarget(m);
        return (
          <>
            {t.verified && <VerifiedBadge />}
            {props.lobby.you !== i && <MemberMenuButton name={m.name} onOpen={() => setMenuFor(i)} />}
          </>
        );
      }}
      overlay={
        target && (
          <MemberMenu
            target={target}
            muted={target.playerId !== null && state.mutes.some((x) => x.playerId === target.playerId)}
            blocked={target.playerId !== null && state.blocks.some((x) => x.playerId === target.playerId)}
            localMuted={flow.localMutes.includes(target.name)}
            platformReady={state.phase === 'ready'}
            busy={state.busy !== null}
            onMute={(on) => {
              if (!target.playerId) return;
              if (on) {
                onlineFlow.muteLocal(target.name); // hidden here at once; the server applies the platform mute within 30 s
                void act.mute(target.playerId);
              } else {
                onlineFlow.unmuteLocal(target.name);
                void act.unmute(target.playerId);
              }
            }}
            onBlock={() => {
              if (!target.playerId) return;
              onlineFlow.muteLocal(target.name);
              void act.block(target.playerId).then(() => setMenuFor(null));
            }}
            onLocalMute={(on) =>
              on ? onlineFlow.muteLocal(target.name) : onlineFlow.unmuteLocal(target.name)
            }
            onReport={(category, note) =>
              target.playerId
                ? act.report(target.playerId, category, note, flow.matchId)
                : Promise.resolve(false)
            }
            onClose={() => setMenuFor(null)}
          />
        )
      }
    />
  );
}

/** Under the results table: quick signals (lobby ones: "Good game", "Rematch?") and a line about the party. */
export function PlatformResultsExtra() {
  const signals = useSignals();
  const isHost = useRumbleOnline((s) => {
    const me = s.lobby && s.lobby.you !== null ? s.lobby.members[s.lobby.you] : undefined;
    return !!me?.isHost;
  });
  return (
    <div className="pf-results-extra" data-testid="pf-results-extra">
      <ResultsCareer />
      <SignalPanel {...signals} />
      <p className="ro-small" data-testid="pf-results-hint">
        {isHost
          ? 'Rematch takes everyone back to the room lobby; your party stays together.'
          : 'When the host picks Rematch, everyone goes back to the room lobby. Leaving the room does not leave your party.'}
      </p>
    </div>
  );
}

/** In a match: the signal button under the connection chip. */
export function PlatformMatchSignals() {
  const { feed: _feed, ...signals } = useSignals();
  void _feed;
  return <MatchSignalButton {...signals} />;
}

/** Your own player card (level and equipped banner) in the room lobby: the one place others in the room can see what you earned. */
function RoomCareerCard() {
  const state = pf().useStore();
  const me = state.me;
  const c = state.career;
  if (!me || state.phase !== 'ready' || !c) return null;
  return (
    <PlayerCard
      name={me.displayName}
      level={c.level}
      bannerId={c.equippedBanner}
      caption={me.kind === 'guest' ? 'Guest · Career' : 'Career'}
      testId="cr-room-card"
    />
  );
}

/**
 * The career outcome under the results table. The match server reports to the platform when the match ends, so the first look can
 * come before the platform has the result: ask again a few times, then say it is not available yet (never a made-up number).
 */
function ResultsCareer() {
  const state = pf().useStore();
  const ref = useRumbleOnline((s) => s.matchId);
  const [result, setResult] = useState<CareerResultState>({ kind: 'waiting' });
  const act = pf().actions;
  const ready = state.phase === 'ready' && !!state.me;
  useEffect(() => {
    if (!ready || !ref) return;
    let dead = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setResult({ kind: 'waiting' });
    const delays = careerPollDelays();
    const look = async (i: number): Promise<void> => {
      const summary = await act.careerForMatch(ref);
      if (dead) return;
      if (summary) return setResult({ kind: 'ready', summary });
      const wait = delays[i];
      if (wait === undefined) return setResult({ kind: 'unavailable' });
      timer = setTimeout(() => void look(i + 1), wait);
    };
    void look(0);
    return () => {
      dead = true;
      if (timer) clearTimeout(timer);
    };
  }, [ready, ref, act]);
  if (!ready || !ref || !state.me) return null;
  return (
    <CareerResult
      state={result}
      name={state.me.displayName}
      guest={state.me.kind === 'guest'}
      equippedBanner={state.career?.equippedBanner ?? null}
      busy={state.busy !== null}
      onEquip={(id) => void act.equipBanner(id)}
    />
  );
}
