/**
 * What kind of match a room is playing, decided from the SERVER'S OWN state only (never from anything a client sent), and stamped into
 * the HMAC-signed report to the player platform:
 *
 *   simulated  the server runs in the test-fast mode (load harnesses, automated tests), or the founder declared the test session simulated
 *   beta_test  a founder-controlled Control Centre test session (real people, but a test)
 *   private    a private room opened by a party leader
 *   public     quick play
 *
 * Order matters and fails closed: the strictest label wins. The platform pays career XP for `public` and `private` only; every other
 * value, and a report with no value, is recorded as history and never pays.
 */
export type MatchSource = 'public' | 'private' | 'beta_test' | 'simulated';

export function matchSourceOf(room: {
  /** `RuntimeConfig.fast` (RUMBLE_TEST_FAST): the test-only mode production refuses to start in. */
  testFast: boolean;
  /** The room was opened by the control plane as a test session; `null` for an ordinary room. */
  testSession: { evidence: 'real' | 'simulated' } | null;
  isPrivate: boolean;
}): MatchSource {
  if (room.testFast) return 'simulated';
  if (room.testSession) return room.testSession.evidence === 'simulated' ? 'simulated' : 'beta_test';
  return room.isPrivate ? 'private' : 'public';
}
