/**
 * The group labels setting (#456): one switch for Rush and one for Tactical,
 * per device, both on by default. Each only shows or hides its mode's labels:
 * the controls that came with them (a box drag leaves rally points alone, and
 * so on) and the trouble glow stay.
 */
import { readKey, writeKey } from '../../common/storage';
import type { Rules, RulesetName } from '../../sim/rules';

const KEY = 'swarm.groupLabels.';

// read once: the labels ask every frame
const cached: Partial<Record<RulesetName, boolean>> = {};

export function groupLabels(mode: RulesetName): boolean {
  return (cached[mode] ??= readKey(KEY + mode) !== '0');
}

export function setGroupLabels(mode: RulesetName, on: boolean): void {
  cached[mode] = on;
  writeKey(KEY + mode, on ? '1' : '0');
}

/** The switch a match follows. By its rules, not its ruleset's name: a campaign battle's rules differ from both sets. */
export const labelMode = (rules: Partial<Rules>): RulesetName => (rules.positioning ? 'tactical' : 'rush');
