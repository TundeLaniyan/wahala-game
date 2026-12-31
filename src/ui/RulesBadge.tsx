/**
 * Which rules a lesson teaches (tutorial UX audit): a small badge in the lesson column and the Learn to Play list, so a
 * player never carries a Junction Blast habit (the plus never reaches a diagonal) into City Rumble (the disc always
 * does), and never mistakes a Generator Tactics pilot for a rule of a normal match. Pure presentation of `Lesson.rules`.
 */
import type { LessonRules } from '../tutorial';
import './RulesBadge.css';

export const RULES_LABEL: Record<LessonRules, string> = {
  all: 'All modes',
  junction: 'Junction Blast',
  rumble: 'City Rumble',
  pilot: 'Pilot · not a match rule',
};

export function RulesBadge({ rules = 'all' }: { rules?: LessonRules }) {
  return (
    <em className={`rules-badge ${rules}`} data-rules={rules} data-testid="rules-badge">
      {RULES_LABEL[rules]}
    </em>
  );
}
