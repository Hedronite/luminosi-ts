/** R3F owed-frame queue depth the catalog publishes for hold helpers. */
export function stageFramesOwed(pending: number): 0 | 1 {
  return pending > 0 ? 1 : 0;
}
