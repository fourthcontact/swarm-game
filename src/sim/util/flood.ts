/**
 * Breadth-first flood fill over a cols × rows grid, 4-connected (#325).
 * Cells are row-major indices. `open(k)` says whether the fill may enter k;
 * seeds are taken as given (callers that need open seeds filter them first)
 * and skipped if already in `seen`. With `wrap`, columns wrap round (a
 * polar grid's angle). Reached cells are set to 1 in `seen` and written to
 * `queue` in visit order; returns how many were written.
 * Pass `seen` and `queue` to reuse them across fills: `seen` then marks
 * every fill so far, and the queue holds this fill's cells only.
 */
export function floodGrid(
  cols: number,
  rows: number,
  seeds: ArrayLike<number>,
  open: (k: number) => boolean,
  wrap = false,
  seen: Uint8Array = new Uint8Array(cols * rows),
  queue: Int32Array = new Int32Array(cols * rows),
): number {
  let head = 0, tail = 0;
  for (let s = 0; s < seeds.length; s++) {
    const k = seeds[s];
    if (seen[k]) continue;
    seen[k] = 1;
    queue[tail++] = k;
  }
  const visit = (v: number) => {
    if (seen[v] || !open(v)) return;
    seen[v] = 1;
    queue[tail++] = v;
  };
  while (head < tail) {
    const k = queue[head++];
    const i = (k / cols) | 0, j = k - i * cols;
    if (i > 0) visit(k - cols);
    if (i < rows - 1) visit(k + cols);
    if (j > 0) visit(k - 1);
    else if (wrap && cols > 1) visit(k + cols - 1);
    if (j < cols - 1) visit(k + 1);
    else if (wrap && cols > 1) visit(k - cols + 1);
  }
  return tail;
}

/** The cells a flood fill from `seeds` reaches, as a 0/1 mask. */
export function floodMask(cols: number, rows: number, seeds: ArrayLike<number>, open: (k: number) => boolean, wrap = false): Uint8Array {
  const seen = new Uint8Array(cols * rows);
  floodGrid(cols, rows, seeds, open, wrap, seen);
  return seen;
}
