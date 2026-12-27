// Dev flags for things still being playtested.

/**
 * Is `?groups` (#456) in the page's address? Group labels and steadier rally
 * points (game/groups/): this page's orders and drawing only, no rule, so
 * nothing travels with a setup. False outside a browser.
 */
export const groupsFlag = (): boolean => typeof location !== 'undefined' && new URLSearchParams(location.search).has('groups');
