// Capsule maths (#345): distances between points, segments and capsules.

export interface Capsule {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  r: number;
}

/** Squared distance from (x, y) to segment (x1, y1)-(x2, y2). */
export function segDist2(x: number, y: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1, dy = y2 - y1;
  const l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((x - x1) * dx + (y - y1) * dy) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const px = x1 + dx * t - x, py = y1 + dy * t - y;
  return px * px + py * py;
}

/** Signed distance from a point to a capsule's surface (negative inside). */
export function capsuleDist(c: Capsule, x: number, y: number): number {
  return Math.sqrt(segDist2(x, y, c.x1, c.y1, c.x2, c.y2)) - c.r;
}

/** Squared distance between segments p and q. */
export function segSegDist2(
  px1: number, py1: number, px2: number, py2: number,
  qx1: number, qy1: number, qx2: number, qy2: number,
): number {
  // Proper crossing: distance is zero.
  const d1 = (qx2 - qx1) * (py1 - qy1) - (qy2 - qy1) * (px1 - qx1);
  const d2 = (qx2 - qx1) * (py2 - qy1) - (qy2 - qy1) * (px2 - qx1);
  const d3 = (px2 - px1) * (qy1 - py1) - (py2 - py1) * (qx1 - px1);
  const d4 = (px2 - px1) * (qy2 - py1) - (py2 - py1) * (qx2 - px1);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return 0;
  return Math.min(
    segDist2(px1, py1, qx1, qy1, qx2, qy2),
    segDist2(px2, py2, qx1, qy1, qx2, qy2),
    segDist2(qx1, qy1, px1, py1, px2, py2),
    segDist2(qx2, qy2, px1, py1, px2, py2),
  );
}
