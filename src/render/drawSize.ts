/**
 * How big dots and nests are drawn, as a share of their size in the sim (#456).
 * Drawing only: the sim's `size` and `r` still decide collisions, capture and
 * hit tests. 1 everywhere but in the `?scale` trials (app/dev/scale).
 */
export const DRAW = { dot: 1, nest: 1 };
