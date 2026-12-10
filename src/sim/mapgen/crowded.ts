// Crowded Giant maps (#482): with 7 or more sectors, every start sits on one
// circle and each has only two near neighbours, so play runs round the ring.
// These maps leave out the shapes that empty the middle (the ring form's void,
// the islands' open sea, the rim layout) and put part of each sector's nests
// in a band toward the middle, so that every start has ground to take inward
// as well as sideways.
import type { MapForm, MapLayout, MapSize } from './params';

/** fewest sectors that make a Giant map crowded */
export const CROWDED_SECTORS = 7;

/** the band's radius range (a fraction of the map ellipse), and the share of each sector's nests placed in it */
export const BAND = { r: [0.3, 0.55] as const, share: 0.4 };

export const crowded = (size: MapSize, sectors: number): boolean => size === 'giant' && sectors >= CROWDED_SECTORS;

/** Layouts a crowded map may not pick at random: rim pushes the nests out to the edge. */
export const CROWDED_NO_LAYOUTS: readonly MapLayout[] = ['rim'];

/**
 * The open forms a crowded map may pick at random, from the layout's own list:
 * no ring (its middle is a void), and no sea islands when the layout has no
 * centre nest (the sea then fills the middle). Islands in a full cave system
 * are chambers, not sea, and pickForm doesn't read this list for those.
 */
export function crowdedForms(forms: readonly MapForm[], centerNest: boolean): MapForm[] {
  return forms.filter((f) => f !== 'ring' && (centerNest || f !== 'islands'));
}

/** How many of a sector's nests go in the band. */
export const bandNests = (perSector: number): number => Math.round(perSector * BAND.share);
