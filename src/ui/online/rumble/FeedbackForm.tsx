/**
 * Optional, skippable match feedback on the results screen of a founder-controlled test session (docs/ops/CONTROL_CENTRE.md):
 * overall 1-5, "did it feel smooth?", "controls ok?" and one short comment. Closed until the player opens it; nothing is sent
 * unless they press Send. Presentational: `onSend` does the sending and says whether it went.
 */
import { useState } from 'react';
import type { KeyboardEvent } from 'react';
import { FEEDBACK_COMMENT_MAX } from '../../../net/protocol';
import type { FeedbackMsg } from '../../../net/protocol';
import { PrimaryButton, SecondaryButton } from '../../menu/Frame';
import './rumble.css';

export type FeedbackAnswers = Omit<FeedbackMsg, 'matchId'>;

export interface FeedbackFormProps {
  onSend(answers: FeedbackAnswers): boolean;
  /** Start open (tests). */
  initialOpen?: boolean;
}

export const FEEDBACK_DISCLOSURE =
  'Optional. Only the test host sees it, in the match report, listed as P1, P2… without your name or account. Do not type personal details or codes.';

const SMOOTH: { value: FeedbackMsg['smooth']; label: string }[] = [
  { value: 'yes', label: 'Yes' },
  { value: 'some_lag', label: 'Some lag' },
  { value: 'lot_of_lag', label: 'A lot of lag' },
];

function Choices<T extends string | number | boolean>(p: {
  legend: string;
  name: string;
  options: { value: T; label: string }[];
  value: T | null;
  onPick(v: T): void;
}) {
  return (
    <fieldset className="ro-fb-group">
      <legend>{p.legend}</legend>
      {p.options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          className="ro-fb-choice"
          data-testid={`ro-fb-${p.name}-${String(o.value)}`}
          aria-pressed={p.value === o.value}
          onClick={() => p.onPick(o.value)}
        >
          {o.label}
        </button>
      ))}
    </fieldset>
  );
}

// the game listens for keys on the window: typing a comment must stay in the form
const keepKeys = (e: KeyboardEvent) => e.stopPropagation();

export function FeedbackForm(p: FeedbackFormProps) {
  const [open, setOpen] = useState(p.initialOpen ?? false);
  const [sent, setSent] = useState(false);
  const [failed, setFailed] = useState(false);
  const [rating, setRating] = useState<number | null>(null);
  const [smooth, setSmooth] = useState<FeedbackMsg['smooth'] | null>(null);
  const [controlsOk, setControlsOk] = useState<boolean | null>(null);
  const [comment, setComment] = useState('');

  if (!open)
    return (
      <div className="ro-fb-closed">
        <button type="button" className="ro-fb-choice" data-testid="ro-fb-open" onClick={() => setOpen(true)}>
          {sent ? 'Change your feedback' : 'Rate this match (optional)'}
        </button>
        {sent && (
          <span className="ro-small" role="status" data-testid="ro-fb-thanks">
            Feedback sent. Thank you.
          </span>
        )}
      </div>
    );

  const complete = rating !== null && smooth !== null && controlsOk !== null;
  const send = () => {
    if (rating === null || smooth === null || controlsOk === null) return;
    const ok = p.onSend({ rating, smooth, controlsOk, comment });
    setFailed(!ok);
    if (ok) {
      setSent(true);
      setOpen(false);
    }
  };

  return (
    <form
      className="ro-fb"
      data-testid="ro-fb"
      onKeyDown={keepKeys}
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <p className="ro-fb-note" data-testid="ro-fb-note">
        {FEEDBACK_DISCLOSURE}
      </p>
      <Choices
        legend="Overall (1 bad, 5 great)"
        name="rating"
        options={[1, 2, 3, 4, 5].map((n) => ({ value: n, label: String(n) }))}
        value={rating}
        onPick={(v: number) => setRating(v)}
      />
      <Choices
        legend="Did it feel smooth?"
        name="smooth"
        options={SMOOTH}
        value={smooth}
        onPick={(v: FeedbackMsg['smooth']) => setSmooth(v)}
      />
      <Choices
        legend="Controls OK?"
        name="controls"
        options={[
          { value: true, label: 'Yes' },
          { value: false, label: 'No' },
        ]}
        value={controlsOk}
        onPick={(v: boolean) => setControlsOk(v)}
      />
      <label className="ro-fb-comment">
        <span>Comment (optional)</span>
        <input
          className="ro-input"
          data-testid="ro-fb-comment"
          type="text"
          maxLength={FEEDBACK_COMMENT_MAX}
          value={comment}
          autoComplete="off"
          onChange={(e) => setComment(e.target.value)}
        />
      </label>
      <div className="ro-fb-actions">
        {failed && (
          <span className="ro-small" role="alert">
            Not sent: you are not connected.
          </span>
        )}
        <SecondaryButton testId="ro-fb-skip" onClick={() => setOpen(false)}>
          Skip
        </SecondaryButton>
        <PrimaryButton testId="ro-fb-send" disabled={!complete} onClick={send}>
          Send
        </PrimaryButton>
      </div>
    </form>
  );
}
