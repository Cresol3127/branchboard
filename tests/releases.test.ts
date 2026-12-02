import { describe, expect, it } from 'vitest';
import { releases } from '../src/releases';
import { appVersion } from '../src/version';

const parts = (version: string) => version.split('.').map(Number);

describe('release notes', () => {
  it('starts with the version in package.json', () => {
    expect(releases[0].version).toBe(appVersion);
  });

  it('lists versions newest first, as Major.minor.bugfix numbers', () => {
    for (const { version } of releases) expect(version).toMatch(/^\d+\.\d+\.\d+$/);
    for (let i = 1; i < releases.length; i++) {
      const [a, b] = [parts(releases[i - 1].version), parts(releases[i].version)];
      const newer = a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
      expect(newer).toBeGreaterThan(0);
    }
  });

  it('has at least one note per release', () => {
    for (const release of releases) expect(release.items.length).toBeGreaterThan(0);
  });
});
