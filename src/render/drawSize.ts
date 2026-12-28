/**
 * How big dots and nests are drawn, as a share of their size in the sim (#456).
 * Drawing only: the sim's `size` and `r` still decide collisions, capture and
 * hit tests. 1 everywhere but in the `?scale` trials (app/dev/scale).
 * `thin` is on top of `dot`, for Spears and Raiders: a diamond and an arrowhead
 * cover about a quarter of the area of a Swarmer's square.
 */
import { Kind } from '../sim/constants';

export const DRAW = { dot: 1, nest: 1, thin: 1 };

/** The drawn share for a unit's kind (the Colossus never changes). */
export const dotScale = (kind: number): number => (kind === Kind.Colossus ? 1 : kind === Kind.Lancer || kind === Kind.Swift ? DRAW.dot * DRAW.thin : DRAW.dot);
