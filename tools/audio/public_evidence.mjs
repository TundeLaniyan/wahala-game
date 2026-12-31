/**
 * Re-checks the public sources quoted in docs/audio/PUBLIC_EVIDENCE.json (docs/AUDIO_CLEARANCE.md). For every source
 * that was opened directly it downloads the page again and looks for each quoted sentence and the date on the page.
 *
 *   node tools/audio/public_evidence.mjs                   prints one line per source; exits 1 when a quote is gone
 *   node tools/audio/public_evidence.mjs --save <folder>   also keeps a dated copy of each page (private records: the
 *                                                          pages are Google's; do not commit the copies)
 *
 * Needs the network, so it is not part of the tests. It never contacts Pixabay: that site answers automated requests
 * with a bot challenge, which is respected.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const FILE = new URL('../../docs/audio/PUBLIC_EVIDENCE.json', import.meta.url);
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ', '#39': "'", '#8217': "'", rsquo: "'" };

/** Page text on one line: markup and scripts removed, quotes and spaces normalised. */
export function plain(html) {
  return html
    .replace(/<(script|style|noscript)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(#?\w+);/g, (all, name) => ENTITIES[name] ?? all)
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\*\*/g, '')
    .replace(/\s+/g, ' ');
}

const save = process.argv.includes('--save') ? process.argv[process.argv.indexOf('--save') + 1] : null;
if (process.argv.includes('--save') && !save) throw new Error('--save needs a folder');
if (save) mkdirSync(save, { recursive: true });
const today = new Date().toISOString().slice(0, 10);

const sources = JSON.parse(readFileSync(FILE, 'utf8')).sources.filter((s) => s.access === 'opened');
const results = await Promise.all(
  sources.map(async (s) => {
    try {
      const res = await fetch(s.url, { signal: AbortSignal.timeout(40_000) });
      if (!res.ok) return `UNREACHABLE ${s.id}: HTTP ${res.status}`;
      const body = await res.text();
      const text = plain(body);
      if (save) {
        const sha = createHash('sha256').update(body).digest('hex');
        writeFileSync(join(save, `${s.id}_${today}.html`), body);
        writeFileSync(
          join(save, `${s.id}_${today}.txt`),
          `${s.url}\nread ${today}\nsha256 ${sha}\n\n${text}\n`,
        );
      }
      const gone = [s.dateOnPage, ...s.quotes].filter((q) => q && !text.includes(plain(q)));
      return gone.length === 0 ? `ok ${s.id}` : `CHANGED ${s.id}: ${gone.map((q) => `"${q}"`).join('; ')}`;
    } catch (e) {
      return `UNREACHABLE ${s.id}: ${e.message}`;
    }
  }),
);
for (const line of results) console.log(line);
if (results.some((l) => !l.startsWith('ok '))) process.exitCode = 1;
