// Writes src/releases.json from the GitHub releases of this repo (Help → What's new).
// Runs before every build. If GitHub can't be reached, the saved copy is kept.
import { readFileSync, writeFileSync } from 'node:fs';

const repo = 'Cresol3127/branchboard';
const file = new URL('../src/releases.json', import.meta.url);

/** Release body → list of notes (the "- " bullets). */
const bullets = (body) =>
  (body ?? '')
    .split(/\r?\n/)
    .map((line) => line.match(/^\s*[-*]\s+(.*\S)\s*$/)?.[1])
    .filter(Boolean);

try {
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'branchboard-build' };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const response = await fetch(`https://api.github.com/repos/${repo}/releases?per_page=100`, {
    headers,
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
  const releases = (await response.json())
    .filter((release) => !release.draft && !release.prerelease)
    .map((release) => ({
      version: release.tag_name.replace(/^v/, ''),
      items: bullets(release.body),
    }))
    .filter((release) => /^\d+\.\d+\.\d+$/.test(release.version) && release.items.length)
    .sort((a, b) => {
      const [x, y] = [a.version, b.version].map((v) => v.split('.').map(Number));
      return y[0] - x[0] || y[1] - x[1] || y[2] - x[2];
    });
  if (!releases.length) throw new Error('no usable releases');
  const next = JSON.stringify(releases, null, 2) + '\n';
  let current = '';
  try {
    current = readFileSync(file, 'utf8');
  } catch {}
  if (next !== current) writeFileSync(file, next);
  console.log(`releases: ${releases.length} from GitHub${next === current ? ' (unchanged)' : ''}`);
} catch (error) {
  console.warn(`releases: keeping saved copy (${error.message})`);
}
