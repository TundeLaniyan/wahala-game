/** Waits (ms) between the looks at a finished match's career outcome: the platform gets the signed report a moment after the match ends. */
export function careerPollDelays(): number[] {
  return [1500, 3000, 5000, 8000, 12000];
}
