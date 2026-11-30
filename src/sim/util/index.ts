// Small helpers shared across the sim (#325). They stay under src/sim/ so the
// determinism lint covers them.
export { weightedIndex } from './pick';
export { UnionFind } from './unionFind';
export { floodGrid, floodMask } from './flood';
export { pushSectorCopies, type SectorFrame } from './sectors';
