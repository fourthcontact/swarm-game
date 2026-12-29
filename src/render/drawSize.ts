/**
 * How big dots and nests are drawn, as a share of their size in the sim (#456).
 * Drawing only: the sim's `size` and `r` still decide collisions, capture and
 * hit tests. 1 everywhere but in matches at the smaller scale (game/scale).
 * `thin` is on top of `dot`, for Spears and Raiders: a diamond and an arrowhead
 * cover about a quarter of the area of a Swarmer's square. `wide` is added to a
 * Spear's half-width (0.38 of its size), and `crystal` is for a crystal's core
 * and shards, not the zone that charges it.
 */
import { Kind } from '../sim/constants';

/** (`nest` goes for a rally point's marker too) */
export const DRAW = { dot: 1, nest: 1, thin: 1, wide: 0, crystal: 1 };

/** The drawn share for a unit's kind (the Colossus never changes). */
export const dotScale = (kind: number): number => (kind === Kind.Colossus ? 1 : kind === Kind.Lancer || kind === Kind.Swift ? DRAW.dot * DRAW.thin : DRAW.dot);

/** The shape Renderer.unit draws for a kind: a Spear's carries its extra width as a fraction. */
export const unitShape = (kind: number): number => (kind === Kind.Lancer ? kind + DRAW.wide : kind);
