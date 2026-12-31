/**
 * The one open founder-controlled test session of this server process (docs/ops/CONTROL_CENTRE.md). The control plane creates it, the
 * room claims it by id, and everything the room cannot hold itself (the evidence record, the room code the founder shares) lives here.
 * One at a time by design: supervised testing runs one test match at once.
 */
import { randomBytes } from 'node:crypto';
import { TestSession } from './testSession';
import type { TestSessionConfig } from './testSession';

export interface ActiveTest {
  session: TestSession;
  /** The room code once the room exists. A secret (only the control plane and the platform's ticket route ever see it). */
  code: string | null;
  /** The platform was told this room is the open test session, so invited players can get a ticket for it. */
  announced: boolean;
}

export class TestRegistry {
  active: ActiveTest | null = null;
  /** Called with the room code when the test room goes away (closed by the founder, or gone for any other reason). */
  onReleased: ((code: string) => void) | null = null;

  open(config: TestSessionConfig): ActiveTest {
    if (this.active) throw new Error('a test session is already open');
    const session = new TestSession(`ts-${randomBytes(6).toString('hex')}`, config);
    this.active = { session, code: null, announced: false };
    return this.active;
  }

  /** The room that was created for session `id` attaches itself. Returns the session, or null when the id is not the open one. */
  claim(id: string, code: string): TestSession | null {
    const a = this.active;
    if (!a || a.session.id !== id || a.code !== null) return null;
    a.code = code;
    return a.session;
  }

  /** The room is gone. */
  released(code: string): void {
    if (this.active?.code !== code) return;
    this.active = null;
    this.onReleased?.(code);
  }

  clear(): void {
    this.active = null;
  }
}
