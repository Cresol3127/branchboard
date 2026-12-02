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
  const get = async (path) => {
    const response = await fetch(`https://api.github.com/repos/${repo}/${path}`, {
      headers,
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
    return response.json();
  };
  const { version: building } = JSON.parse(
    readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
  );
  // The list endpoint can lag behind a release made minutes ago, so also ask for the latest
  // release and the one that matches this build's version; those answer immediately.
  const [list, latest, own] = await Promise.all([
    get('releases?per_page=100'),
    get('releases/latest').catch(() => null),
    get(`releases/tags/v${building}`).catch(() => null),
  ]);
  const byTag = new Map();
  for (const release of [...list, latest, own]) if (release) byTag.set(release.tag_name, release);
  const releases = [...byTag.values()]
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
