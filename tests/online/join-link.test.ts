/**
 * The hosted beta's `#join=<code>` link (docs/ops/HOSTED_GUEST_ACCESS.md): open the link, the invite code rides along once and is
 * removed from the address; the player never types it. A bad link falls back to the ordinary invite form.
 */
import { describe, expect, it } from 'vitest';
import { PlatformClient } from '../../src/online/platform/client';
import { createPlatformController } from '../../src/online/platform/controller';
import type { RoomBridge } from '../../src/online/platform/controller';
import { takeJoinLinkCode } from '../../src/online/platform/joinLink';
import { createTokenStore } from '../../src/online/platform/tokens';
import { FakePlatform, memStorage } from './fakePlatform';

const GOOD = 'wb-0123456789abcdef';

describe('takeJoinLinkCode', () => {
  const loc = (hash: string) => ({ pathname: '/play/', search: '?q=low', hash });
  it('reads a well-formed code, and removes the fragment (path and query stay)', () => {
    const seen: string[] = [];
    expect(takeJoinLinkCode(loc(`#join=${GOOD}`), (u) => seen.push(u))).toBe(GOOD);
    expect(seen).toEqual(['/play/?q=low']);
  });
  it('other fragments are left alone; a malformed or oversized code is dropped (and still removed from the address)', () => {
    const seen: string[] = [];
    expect(takeJoinLinkCode(loc(''), (u) => seen.push(u))).toBeNull();
    expect(takeJoinLinkCode(loc('#settings'), (u) => seen.push(u))).toBeNull();
    expect(seen).toEqual([]);
    expect(takeJoinLinkCode(loc('#join=short'), (u) => seen.push(u))).toBeNull();
    expect(takeJoinLinkCode(loc(`#join=${'x'.repeat(65)}`), (u) => seen.push(u))).toBeNull();
    expect(takeJoinLinkCode(loc('#join=%E0%A4%A'), (u) => seen.push(u))).toBeNull();
    expect(takeJoinLinkCode(loc(`#join=${GOOD}&x=1`), (u) => seen.push(u))).toBeNull();
    expect(seen).toHaveLength(3);
  });
});

function setup(link: string | null) {
  const fake = new FakePlatform();
  fake.inviteCodes = [GOOD];
  const room: RoomBridge = {
    currentRoom: () => null,
    atEntry: () => true,
    open: () => undefined,
    name: () => 'Ada',
    setName: () => undefined,
    character: () => 'streetBaller',
  };
  const storage = memStorage();
  const client = new PlatformClient({
    baseUrl: 'http://p.test',
    tokens: createTokenStore(() => storage),
    fetch: fake.fetch,
  });
  let reads = 0;
  const c = createPlatformController({
    client,
    room,
    timers: { setInterval: () => 0, clearInterval: () => undefined },
    linkInviteCode: () => (reads++, link),
  });
  return { fake, c, s: () => c.useStore.getState(), reads: () => reads };
}

describe('the controller with a join link', () => {
  it('a valid link creates the guest account without a form; the code is sent once, to account creation only', async () => {
    const { fake, c, s, reads } = setup(GOOD);
    await c.actions.open();
    expect(s().phase).toBe('ready');
    expect(s().inviteNeeded).toBe(false);
    expect(s().me?.displayName).toBe('Ada');
    expect(reads()).toBe(1);
    const withCode = fake.requests.filter((r) => JSON.stringify(r.body ?? '').includes(GOOD));
    expect(withCode.map((r) => r.path)).toEqual(['/v1/auth/guest']);
    c.actions.close();
  });

  it('a revoked / wrong link is tried once, then the ordinary invite form appears (marked refused)', async () => {
    const { fake, c, s } = setup('wb-ffffffffffffffff');
    await c.actions.open();
    expect(s().phase).toBe('unavailable');
    expect(s().inviteNeeded).toBe(true);
    expect(s().inviteRefused).toBe(true);
    const tries = fake.requests.filter((r) => r.path === '/v1/auth/guest');
    expect(tries).toHaveLength(1);
    await c.actions.signInWithInvite(GOOD);
    expect(s().phase).toBe('ready');
    c.actions.close();
  });

  it('no link: behaviour is exactly the existing invite flow (the link source is read once and never again)', async () => {
    const { c, s, reads } = setup(null);
    await c.actions.open();
    expect(s().inviteNeeded).toBe(true);
    expect(s().inviteRefused).toBe(false);
    await c.actions.retry();
    expect(reads()).toBe(1);
    c.actions.close();
  });
});
