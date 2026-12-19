/**
 * The hosted beta's join link: `https://<beta page>/#join=<code>` (docs/ops/HOSTED_GUEST_ACCESS.md).
 *
 * The code is an ordinary invite code of the platform (random, revocable, compared in constant time), carried in the URL FRAGMENT: a
 * browser never sends the fragment to any server, so it is in no edge log, no referrer and no proxy. It is read once, removed from the
 * address bar at once (so a screenshot, a shared tab or the history does not keep it), and kept in memory only. The player still just
 * opens the link, picks a nickname and joins: nothing is typed.
 */
const CODE = /^[A-Za-z0-9_-]{10,64}$/;

export interface LinkLocation {
  pathname: string;
  search: string;
  hash: string;
}

/** The code in `#join=...`, or null (absent, malformed or too long). Removes the fragment through `replace` whenever one was present. */
export function takeJoinLinkCode(loc: LinkLocation, replace: (url: string) => void): string | null {
  const m = /^#join=([^&]*)$/.exec(loc.hash);
  if (!m) return null;
  replace(`${loc.pathname}${loc.search}`);
  const code = decodeURIComponentSafe(m[1] ?? '');
  return CODE.test(code) ? code : null;
}

function decodeURIComponentSafe(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return '';
  }
}
