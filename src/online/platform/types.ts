/**
 * The player-platform's wire shapes as this client reads them (docs/PLATFORM_CLIENT.md). COPIED from the platform's own
 * views (`player-platform/src/identity/types.ts`, `social/service.ts`, `parties/service.ts`, `comms/*`): the game never
 * imports the platform package. Only the fields this client uses are listed; the platform may send more. Online chunk only.
 */

export type PlayerKind = 'guest' | 'registered';
export type PresenceStatus = 'online' | 'away' | 'in_match' | 'offline';

/** What this account may use. The platform computes it (guest / age band); the client only greys features out. */
export interface Capabilities {
  textChat: boolean;
  voice: boolean;
  purchases: boolean;
  friendCodeOnly: boolean;
}

/** `GET /v1/me` -> `{ profile }`: the owner's own view of the account. */
export interface MyProfile {
  id: string;
  displayName: string;
  kind: PlayerKind;
  friendCode: string;
  selectedCharacter: string;
  capabilities: Capabilities;
}

/** The session tokens (`POST /v1/auth/guest` -> `{ profile, tokens }`, `POST /v1/auth/refresh` -> `{ tokens }`). */
export interface Tokens {
  sessionId: string;
  accessToken: string;
  accessExpiresAt: string;
  refreshToken: string;
  refreshExpiresAt: string;
}

/** One of the player's own recent matches, as the PLATFORM recorded it from the match server's signed report (`GET /v1/me/matches`). */
export interface HistoryView {
  matchId: string;
  game: 'survival' | 'deathmatch' | 'team';
  arenaId: string;
  endedAt: string | null;
  durationSec: number | null;
  you: { placement: number | null; kills: number | null; deaths: number | null };
  /** How many humans of that match had a platform account. */
  humans: number;
}

export interface FriendView {
  playerId: string;
  displayName: string;
  selectedCharacter: string;
  presence: PresenceStatus;
  since: string;
}

export interface RequestView {
  id: string;
  playerId: string;
  displayName: string;
  createdAt: string;
}

export interface BlockView {
  playerId: string;
  displayName: string;
  since: string;
}

export interface MuteView {
  playerId: string;
  displayName: string;
  since: string;
}

export type PartyMode = 'ffa' | 'team';

export interface PartyMemberView {
  playerId: string;
  displayName: string;
  selectedCharacter: string;
  ready: boolean;
  isLeader: boolean;
  joinedAt: string;
  presence: PresenceStatus;
}

export interface PartyView {
  id: string;
  code: string;
  codeExpiresAt: string;
  status: 'open' | 'in_match';
  mode: PartyMode;
  maxSize: number;
  leaderId: string;
  members: PartyMemberView[];
  match: { roomCode: string; openedAt: string } | null;
  /** What the CALLER may do (the platform enforces it regardless). */
  you: {
    isLeader: boolean;
    canInvite: boolean;
    canKick: boolean;
    canPromote: boolean;
    canOpenMatch: boolean;
    canLeave: boolean;
  };
}

export interface InviteView {
  id: string;
  partyId: string;
  fromId: string;
  fromName: string;
  expiresAt: string;
  members: number;
  maxSize: number;
}

/** `POST /v1/parties/{id}/match/ticket`: a signed, single-use, two-minute match ticket. */
export interface TicketView {
  ticket: string;
  /** null for a HOST ticket (the leader creates the room; its code does not exist yet). */
  roomCode: string | null;
  host: boolean;
  expiresAt: string;
  audience: string;
}

/** `POST /v1/reports`: the categories and contexts the platform accepts (`player-platform/src/comms/reports.ts`). */
export const REPORT_CATEGORIES = [
  'abusive_name',
  'harassment',
  'cheating',
  'spam',
  'inappropriate_content',
  'impersonation',
  'other',
] as const;
export type ReportCategory = (typeof REPORT_CATEGORIES)[number];
export const REPORT_CONTEXTS = ['profile', 'party', 'match', 'friend_request', 'chat'] as const;
export type ReportContext = (typeof REPORT_CONTEXTS)[number];
/** The platform refuses a longer note (after its own clean-up); the form never lets one through. */
export const REPORT_NOTE_MAX = 200;

export interface ReportInput {
  reportedId: string;
  category: ReportCategory;
  context: ReportContext;
  contextRef: string | null;
  note: string | null;
}

/** `POST /v1/test-session/ticket`: a signed, single-use, two-minute ticket for the founder-controlled test room (docs/ops/CONTROL_CENTRE.md). */
export interface TestSessionTicket {
  ticket: string;
  roomCode: string;
  expiresAt: string;
  audience: string;
}

/** `GET /v1/quick-match`: what the always-on casual match offers right now (never a room code). It is a public match: Career XP follows the public rules when the server has Career on. */
export interface QuickMatchStatus {
  /** `open`: joinable now. `busy`: at the casual limit or full. `paused`: the host is running an organised test. `off`: not offered here. */
  state: 'open' | 'busy' | 'paused' | 'off';
  humans: number;
  maxPlayers: number;
  retryAfterSec: number;
  xpAwarded: boolean;
}

// ------------------------------------------------------------------------------------------------ Career (Stage B)
// COPIED from the platform's own views (`player-platform/src/career/service.ts`); the game never imports the platform package.

export type CareerSource = 'public' | 'private' | 'beta_test' | 'simulated' | 'unknown';

export interface CareerProgress {
  level: number;
  maxed: boolean;
  xpIntoLevel: number;
  xpForNext: number;
  xpToNext: number;
  /** 0..1, the progress bar. */
  fraction: number;
}

export interface CareerNextUnlock {
  id: string;
  name: string;
  level: number;
  levelsAway: number;
  xpAway: number;
}

export interface CareerBanner {
  id: string;
  name: string;
  description: string;
  levelRequired: number;
  owned: boolean;
  equipped: boolean;
  grantedAt: string | null;
}

/** The outcome of ONE finished match for this player (`GET /v1/me/career/matches/{ref}`, and `recent` of `GET /v1/me/career`). */
export interface CareerSummary {
  matchId: string;
  source: CareerSource;
  eligible: boolean;
  reason: string;
  /** Plain words when no XP was paid ("PRACTICE MATCH — Career XP not awarded."); empty when XP was paid. */
  message: string;
  xpAwarded: number;
  participationXp: number;
  winBonusXp: number;
  won: boolean;
  reductions: string[];
  xpAfter: number;
  levelBefore: number;
  levelAfter: number;
  leveledUp: boolean;
  unlocked: { id: string; name: string }[];
  /** Outfit looks this match unlocked (absent from an older platform). */
  unlockedLooks?: { id: string; name: string }[];
  at: string;
  progress: CareerProgress;
  nextUnlock: CareerNextUnlock | null;
}

/** `GET /v1/me/career` -> `{ career }`. */
export interface CareerView {
  rulesVersion: string;
  enabled: boolean;
  xp: number;
  level: number;
  maxLevel: number;
  progress: CareerProgress;
  banners: CareerBanner[];
  equippedBanner: string | null;
  nextUnlock: CareerNextUnlock | null;
  recent: CareerSummary[];
  today: {
    awardedMatches: number;
    rate: 'full' | 'reduced' | 'tail';
    fullUntil: number;
    reducedUntil: number;
  };
}

/** `POST /v1/quick-play/ticket`: a signed, single-use, two-minute ticket for a PUBLIC match. */
export interface QuickTicket {
  ticket: string;
  expiresAt: string;
  audience: string;
}

// ------------------------------------------------------------------------------------------------ Loadouts
// COPIED from the platform's own views (`player-platform/src/loadouts/service.ts`).

export interface LoadoutSlotWire {
  slot: number;
  name: string;
  fighter: string;
  generator: string;
  secondary: string;
  look: string;
}

/** The body of `PUT /v1/me/loadouts`; `revision` is the one last seen (0 = none yet). */
export interface LoadoutBookWire {
  revision: number;
  active: number;
  slots: LoadoutSlotWire[];
}

/** `GET` / `PUT /v1/me/loadouts`. */
export interface LoadoutView {
  book: LoadoutBookWire | null;
  ownedLooks: string[];
}
