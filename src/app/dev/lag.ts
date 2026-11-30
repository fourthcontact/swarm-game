/** `?lag=400[&jitter=80&loss=0.02]` (#162): skirmishes run over a NetSession behind a simulated link */
export function lagLink(): { latency: number; jitter: number; loss: number } | null {
  const q = new URLSearchParams(location.search);
  const lag = Number(q.get('lag'));
  if (!(lag > 0)) return null;
  return { latency: lag / 2, jitter: Number(q.get('jitter')) || 0, loss: Math.min(0.5, Number(q.get('loss')) || 0) };
}
