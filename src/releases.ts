import data from './releases.json';

export type Release = { version: string; items: string[] };

/**
 * Release notes for Help → What's new, newest first. Generated from the GitHub releases by
 * `scripts/fetch-releases.mjs` before every build; never edit `releases.json` by hand.
 */
export const releases: Release[] = data;
