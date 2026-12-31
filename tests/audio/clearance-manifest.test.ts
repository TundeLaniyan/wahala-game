/**
 * The audio release-clearance manifest (docs/AUDIO_CLEARANCE.md, tools/audio/clearance_manifest.mjs): every audio file
 * the default build ships has an entry with the right bytes, every entry and evidence file exists, and the record is up
 * to date with the repository's manifests.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();
const AUDIO_FILE = /\.(mp3|ogg|m4a|wav|opus|aac|flac)$/i;

interface Entry {
  path: string;
  sha256: string;
  bytes: number;
  group: 'pixabay' | 'originals' | 'voices';
  commercialUse: string;
  kind: string;
  provenance: {
    derivedFrom?: string | null;
    publicListing?: {
      id: number;
      listedLength: string;
      shippedSeconds: number;
      foundOn: string;
      idSeenInPageUrl: boolean;
    } | null;
  };
}
const manifest = JSON.parse(readFileSync(join(root, 'docs/audio/AUDIO_CLEARANCE_MANIFEST.json'), 'utf8')) as {
  statusDefinitions: Record<string, string>;
  summary: {
    shippedFiles: number;
    byStatus: Record<string, number>;
    byKind: Record<string, number>;
    distinctWorks: Record<string, number>;
    shippedButUnused: string[];
  };
  groups: Record<string, { commercialUse: string; evidence: { file: string }[]; missingEvidence: string[] }>;
  missing: { path: string }[];
  files: Entry[];
};

/** Audio files under `dir`; public/audio/candidates/ is the git-ignored local staging folder. */
const audioFiles = (dir: string): string[] =>
  readdirSync(join(root, dir), { withFileTypes: true }).flatMap((e) => {
    const p = `${dir}/${e.name}`;
    if (e.isDirectory()) return p === 'public/audio/candidates' ? [] : audioFiles(p);
    return AUDIO_FILE.test(e.name) ? [p] : [];
  });

describe('audio clearance manifest', () => {
  it('has one entry for every audio file the build ships, and none for a file that is not there', () => {
    // everything under public/ is copied into dist/; no audio is bundled from src/
    expect(manifest.files.map((f) => f.path).sort()).toEqual(audioFiles('public').sort());
    expect(audioFiles('src')).toEqual([]);
    expect(manifest.summary.shippedFiles).toBe(manifest.files.length);
  });

  it('records the bytes that are really there', () => {
    for (const f of manifest.files) {
      const path = join(root, f.path);
      expect(existsSync(path), f.path).toBe(true);
      expect(createHash('sha256').update(readFileSync(path)).digest('hex'), f.path).toBe(f.sha256);
      expect(statSync(path).size, f.path).toBe(f.bytes);
    }
  });

  it('names only evidence files that exist, says what is missing, and lists files that really are missing', () => {
    for (const g of Object.values(manifest.groups)) {
      for (const e of g.evidence) expect(existsSync(join(root, e.file)), e.file).toBe(true);
      if (g.commercialUse !== 'evidence-in-repo') expect(g.missingEvidence.length).toBeGreaterThan(0);
    }
    for (const m of manifest.missing) expect(existsSync(join(root, m.path)), m.path).toBe(false);
  });

  it('separates distinct works from copies: 113 files are 14 Pixabay tracks, 8 songs and 47 voice clips', () => {
    expect(manifest.summary.distinctWorks).toEqual({
      'Pixabay tracks': 14,
      'original source songs': 8,
      'voice clips': 47,
    });
    expect(Object.values(manifest.summary.byKind).reduce((a, b) => a + b, 0)).toBe(manifest.files.length);
    expect(manifest.summary.shippedButUnused).toEqual([
      'public/audio/music/lite/pixabay_455231.mp3',
      'public/audio/music/pixabay_455231.mp3',
    ]);
    for (const f of manifest.files)
      if (f.kind === 'Data Saver copy')
        expect(existsSync(join(root, f.provenance.derivedFrom ?? '?'))).toBe(true);
  });

  it('every Pixabay file has a public listing of the same length, and says what the listing does not show', () => {
    for (const f of manifest.files.filter((x) => x.group === 'pixabay')) {
      const listing = f.provenance.publicListing;
      if (!listing) throw new Error(`no public listing for ${f.path}`);
      const [m, s] = listing.listedLength.split(':').map(Number) as [number, number];
      expect(Math.abs(m * 60 + s - listing.shippedSeconds), f.path).toBeLessThanOrEqual(1.1);
      expect(listing.foundOn).toMatch(/^https:\/\/pixabay\.com\//);
      // an id is "seen" only when the listing address itself carries it
      expect(listing.idSeenInPageUrl).toBe(listing.foundOn.includes(String(listing.id)));
    }
    expect(manifest.statusDefinitions['licence-matched']).toMatch(/Not proved/);
  });

  it('never counts a founder authorisation as a licence', () => {
    for (const f of manifest.files) {
      expect(Object.keys(manifest.statusDefinitions)).toContain(f.commercialUse);
      if (f.group !== 'pixabay') expect(f.commercialUse, f.path).toBe('founder-authorised-only');
    }
    expect(manifest.statusDefinitions['founder-authorised-only']).toMatch(/not a licence/);
  });

  it('is up to date with the repository (node tools/audio/clearance_manifest.mjs)', () => {
    const r = spawnSync(process.execPath, ['tools/audio/clearance_manifest.mjs', '--check'], {
      cwd: root,
      encoding: 'utf8',
    });
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
  });
});
