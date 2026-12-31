// The menus and the screens around a match (#337).
export { campaignMenu, mainMenu, menuCard, mobileNotice, NEXT_STEP_TEXT, randomSetup, skirmishMenu } from './menu';
// The tutorial's screens (./tutorial) load with app/tutorial.ts (#197): import them from there, not here.
// The custom skirmish screen (./setup) loads on first use (#520): import it dynamically, or directly from a lazy chunk.
// Settings (./settings) load on first use (#456): import them dynamically, or directly from a lazy chunk.
// How to play and the controls list (./controls) load on first use (#493): import them dynamically, not from here.
export { pauseMenu } from './pause';
// The results screen (./end) loads on first use (#456): import it dynamically, or directly from a lazy chunk.
