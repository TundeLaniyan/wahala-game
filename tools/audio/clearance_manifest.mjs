/**
 * The audio release-clearance manifest (docs/AUDIO_CLEARANCE.md): one entry for every audio file the default production
 * build ships (Vite copies public/ into dist/, so that is every audio file under public/audio/ except the git-ignored
 * candidates/ staging folder), built from the repository's own manifests plus the hand-written evidence table below.
 *
 *   node tools/audio/clearance_manifest.mjs           writes docs/audio/AUDIO_CLEARANCE_MANIFEST.json
 *   node tools/audio/clearance_manifest.mjs --check   exits 1 when the committed file is out of date
 *
 * It records evidence; it grants nothing and concludes nothing legal.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

const ROOT = join(dirname(new URL(import.meta.url).pathname), '../..');
const OUT = 'docs/audio/AUDIO_CLEARANCE_MANIFEST.json';
const AUDIO = 'public/audio';
const AUDIO_FILE = /\.(mp3|ogg|m4a|wav|opus|aac|flac)$/i;

const abs = (p) => join(ROOT, p);
const read = (p) => readFileSync(abs(p), 'utf8');
const json = (p) => JSON.parse(read(p));
const sha = (p) =>
  createHash('sha256')
    .update(readFileSync(abs(p)))
    .digest('hex');
const walk = (dir) =>
  readdirSync(abs(dir), { withFileTypes: true }).flatMap((e) => {
    const p = `${dir}/${e.name}`;
    if (e.isDirectory()) return p === `${AUDIO}/candidates` ? [] : walk(p);
    return AUDIO_FILE.test(e.name) ? [p] : [];
  });

// ---------------------------------------------------------------------------------------------------------------- //
// Hand-written evidence table. Change it only when the repository gains (or loses) evidence.

const STATUS = {
  'evidence-in-repo':
    'The repository holds the licence terms that apply AND a per-file record tying this file to them. Not a legal opinion.',
  'founder-authorised-only':
    'The file ships because the founder authorised or approved it. That is not a licence and proves no commercial rights.',
  unverified:
    'A licence is named, but the repository holds neither its terms as published nor per-file proof that it applies.',
};

const GROUPS = {
  pixabay: {
    commercialUse: 'unverified',
    evidence: [
      {
        file: 'public/audio/LICENSES.md',
        says: 'Names the Pixabay Content License and summarises it ("free to use, including in a game, attribution not required"; no standalone distribution). States that the licence page could not be opened from the build environment and that the summary is to be re-checked before any commercial release.',
      },
      {
        file: 'public/audio/music/manifest.json',
        says: 'Per track: licence name, licence URL, Pixabay id, uploader handle taken from the downloaded file name.',
      },
      {
        file: 'docs/AUDIO.md',
        says: 'The founder approved the tracks and supplied the files; uploader and id come from the download file names (the files carry no ID3 tags).',
      },
    ],
    missingEvidence: [
      'licence text or dated snapshot of the Pixabay Content License as published',
      'per-track download certificate or receipt (no file of this kind is in the repository)',
      'download date and downloading account',
      'check of the track page (uploader, title, licence, still listed) made from a machine that can reach pixabay.com',
      'hash of the file as downloaded, tying the shipped file to the download',
    ],
  },
  originals: {
    commercialUse: 'founder-authorised-only',
    evidence: [
      {
        file: 'public/audio/release-clearance.json',
        says: 'status "founder-authorised" (decision AU5), scoped to the SHA-256 of SHA256SUMS: a documented founder decision; NOT a legal clearance, NOT a licence, NOT a lawyer\'s opinion.',
      },
      {
        file: 'docs/AUDIO_RIGHTS_ASSESSMENT.md',
        says: "Review of Google's official pages (2026-11-25): no explicit prohibition of commercial use found; no grant of commercial use or ownership, no warranty, no indemnity found either.",
      },
      {
        file: 'docs/AUDIO_PROVENANCE.md',
        says: 'Gemini-generated per the founder; source-file hashes; model version, prompts, dates and account are not in the repository; no similarity check.',
      },
      {
        file: 'tools/audio/release/SHA256SUMS',
        says: 'The approved shipped bytes (checked by npm run audio:release-verify). Integrity only, not rights.',
      },
    ],
    missingEvidence: [
      'any grant of commercial-use or ownership rights from Google (none found)',
      'legal opinion or written Google confirmation (none exists)',
      'generation records in the repository: account, date, prompt, model version (the founder keeps them privately)',
      'similarity check of melody, lyrics and titles against existing works',
    ],
  },
  voices: {
    commercialUse: 'founder-authorised-only',
    evidence: [
      {
        file: 'public/audio/voices/recorded.json',
        says: 'Per clip: synthetic voice generated by the founder with Google Gemini API text-to-speech, founder-approved; Gemini API Additional Terms of Service apply.',
      },
      {
        file: 'docs/AUDIO.md',
        says: "Terms quoted only as reported by search results (Google's pages could not be opened): Google won't claim ownership, may generate similar content, the developer is responsible. Preview models; free-tier data use; possible SynthID watermark.",
      },
      {
        file: 'tools/audio/voices/founder_manifest.json',
        says: 'The founder plan: lines and prebuilt voices. Its own provenance note says verification of the Gemini API terms for distribution was pending.',
      },
    ],
    missingEvidence: [
      'dated copy of the Gemini API terms in force at generation, read from the official pages',
      'TTS model name and version, generation date and account tier (free or paid)',
      'confirmation that preview-model output may be used commercially',
      "a written rights decision for the voices (release-clearance.json covers only the soundtrack; the founder's approval is of the content)",
    ],
  },
};

const NOTES = [
  'public/audio/slots.json and the "Other recordings" table of public/audio/LICENSES.md still say "rights review pending" for the two stingers; release-clearance.json (decision AU5) records them as founder-authorised. Neither is a licence.',
  'The opening of public/audio/LICENSES.md names only Pixabay music and voice clips as the shipped audio; the WAHALA! originals are described further down.',
  'LICENSES.md, AUDIO.md and the manifest speak of ten approved Pixabay tracks of which nine were supplied, plus five City Rumble tracks supplied later: 14 present, 1 missing.',
];

// ---------------------------------------------------------------------------------------------------------------- //

const music = json(`${AUDIO}/music/manifest.json`);
const slots = json(`${AUDIO}/slots.json`).slots;
const recorded = json(`${AUDIO}/voices/recorded.json`).clips;
const catalogue = json(`${AUDIO}/voices/voices.json`).lines;
const provenance = json('tools/audio/release/provenance.json');
const approvedSums = new Set(
  read('tools/audio/release/SHA256SUMS')
    .trim()
    .split('\n')
    .map((l) => l.split(/\s{2}/)[1]),
);
/** "Obtained" column of LICENSES.md: the date the founder supplied a Pixabay file (not a recorded download date). */
const supplied = Object.fromEntries(
  [...read(`${AUDIO}/LICENSES.md`).matchAll(/^\| `(pixabay_\d+)\.mp3` \|(.*)$/gm)]
    .map((m) => [m[1], /(\d{4}-\d{2}-\d{2}) \(supplied/.exec(m[2])?.[1]])
    .filter(([, date]) => date),
);

function musicRole(ids) {
  const { playlists, menu = [], variants = {} } = music;
  const role = [];
  if (ids.some((i) => menu.includes(i))) role.push('main menu');
  if (ids.some((i) => playlists.default.includes(i)))
    role.push('default match pool (boards with no playlist of their own: raids, campaign)');
  for (const [arena, a] of Object.entries(playlists.arenas)) {
    if (ids.includes(a.signature)) role.push(`${arena}: signature`);
    else if (ids.some((i) => a.tracks?.includes(i))) role.push(`${arena}: arena track`);
    if (ids.some((i) => a.fallback?.includes(i))) role.push(`${arena}: fallback`);
  }
  for (const [family, id] of Object.entries(variants.suddenDeathFor ?? {}))
    if (ids.includes(id)) role.push(`Sudden Death loop (${family})`);
  (variants.boss ?? []).forEach(
    (id, i) => ids.includes(id) && role.push(`campaign boss music level ${i + 1}`),
  );
  return role;
}

function describe(path) {
  const rel = path.slice(AUDIO.length + 1);
  const name = rel.split('/').pop();
  const voice = /^voices\/recorded\/(.+)\.mp3$/.exec(rel)?.[1];
  if (voice) {
    const clip = recorded.find((c) => c.file === name);
    const line = catalogue.find((l) => l.id === clip?.id);
    if (!clip || !line) throw new Error(`no registry entry for ${path}`);
    const master = `tools/audio/voices/masters/${clip.id}.wav`;
    return {
      group: 'voices',
      role: `voice line "${line.text}" on ${line.trigger} (${line.bus}, zone ${line.zone})`,
      source: clip.license,
      provenance: {
        prebuiltVoice: /prebuilt voice (\w+)/.exec(clip.license)?.[1] ?? 'unknown',
        master: existsSync(abs(master)) ? master : null,
        masterSha256: existsSync(abs(master)) ? sha(master) : null,
        modelVersion: null,
      },
    };
  }
  if (/^lnds_(victory|defeat)\.mp3$/.test(rel)) {
    const [slot, entry] = Object.entries(slots).find(([, e]) => e.file === name) ?? [];
    if (!slot) throw new Error(`no slot for ${path}`);
    return {
      group: 'originals',
      role: `result stinger (sample slot ${slot})`,
      source: entry.source,
      provenance: originalProvenance(path, name),
    };
  }
  const lite = rel.startsWith('music/lite/');
  const tracks = music.tracks.filter((t) => (lite ? t.lite === `lite/${name}` : t.file === name));
  if (tracks.length === 0) throw new Error(`no manifest track for ${path}`);
  const t = tracks[0];
  const pixabay = t.id.startsWith('pixabay_');
  const role = musicRole(tracks.map((x) => x.id));
  return {
    group: pixabay ? 'pixabay' : 'originals',
    role: `${lite ? 'Data Saver copy (96 kbps) of: ' : ''}${role.join('; ') || 'listed, in no playlist'}`,
    trackIds: tracks.map((x) => x.id),
    title: t.title,
    source: t.source,
    provenance: pixabay
      ? {
          uploader: t.artist,
          uploaderFrom: t.artistSource ?? null,
          trackPageUrl: t.source.startsWith('https://') ? t.source : null,
          suppliedByFounderOn: supplied[t.file.replace('.mp3', '')] ?? null,
          downloadDate: null,
          licenceSnapshot: null,
          certificate: null,
          derivedFrom: lite ? `${AUDIO}/music/${name}` : null,
        }
      : originalProvenance(path, name),
  };
}

function originalProvenance(path, name) {
  const family = /^dist_([a-z]+?)(_sd)?\.mp3$/.exec(name)?.[1];
  const district = provenance.districts.find((d) => d.family === family);
  const src = district
    ? { sourceFile: district.sourceFile, sourceSha256: district.sourceSha256 }
    : { sourceFile: provenance.lagosNoDeySleep.sourceFile, sourceSha256: provenance.lagosNoDeySleep.sha256 };
  return {
    generator: 'Gemini (as stated by the founder)',
    ...src,
    inApprovedSha256Sums: approvedSums.has(path),
  };
}

function missingFiles() {
  const listed = [];
  for (const t of music.tracks)
    for (const f of [t.file, t.lite])
      if (f) listed.push([`${AUDIO}/music/${f}`, `music/manifest.json (${t.id})`]);
  for (const [slot, e] of Object.entries(slots))
    listed.push([`${AUDIO}/${e.file ?? `${slot}.ogg|mp3`}`, `slots.json (${slot})`]);
  for (const c of recorded) listed.push([`${AUDIO}/voices/recorded/${c.file}`, `recorded.json (${c.id})`]);
  const out = listed
    .filter(([p]) => !existsSync(abs(p)))
    .map(([path, referencedBy]) => ({ path, referencedBy }));
  // a track that was never supplied has no Data Saver copy either (and names none)
  for (const line of catalogue)
    if (line.status !== 'rejected' && !recorded.some((c) => c.id === line.id))
      out.push({
        path: `${AUDIO}/voices/recorded/${line.id}.mp3`,
        referencedBy: 'voices.json (planned, no clip)',
      });
  return out;
}

export function build() {
  const files = walk(AUDIO)
    .sort()
    .map((path) => {
      const d = describe(path);
      const g = GROUPS[d.group];
      return {
        path,
        distPath: path.replace(/^public\//, ''),
        sha256: sha(path),
        bytes: statSync(abs(path)).size,
        ...d,
        commercialUse: g.commercialUse,
      };
    });
  const count = (list) =>
    Object.fromEntries(Object.keys(STATUS).map((s) => [s, list.filter((f) => f.commercialUse === s).length]));
  return {
    _comment:
      'Generated by tools/audio/clearance_manifest.mjs: do not edit by hand. A record of the evidence in this repository, not a legal clearance or opinion.',
    statusDefinitions: STATUS,
    summary: {
      shippedFiles: files.length,
      bytes: files.reduce((n, f) => n + f.bytes, 0),
      byStatus: count(files),
      byGroup: Object.fromEntries(
        Object.keys(GROUPS).map((g) => [g, files.filter((f) => f.group === g).length]),
      ),
    },
    groups: GROUPS,
    synthesised: {
      what: 'Every other sound effect, warning, result sting and ambience bed: synthesised at run time, no audio file.',
      source: 'src/audio/recipes (pure DSP, no samples)',
      commercialUse: 'evidence-in-repo',
      evidence: [{ file: 'src/audio/recipes', says: 'The sounds are code in this repository.' }],
      missingEvidence: ['the repository has no LICENSE file or written assignment of the code to the studio'],
    },
    missing: missingFiles(),
    notShipped: [
      'tools/audio/voices/masters (WAV masters) and tools/audio/candidates (unapproved drafts): not under public/.',
      'public/audio/candidates/: git-ignored local staging; a local build made after staging would include it, a clean CI checkout does not.',
      'conductor_cms_01: rejected by the founder, listed in voices.json as rejected, never shipped.',
    ],
    notes: NOTES,
    files,
  };
}

const text = JSON.stringify(build(), null, 2) + '\n';
if (process.argv.includes('--check')) {
  if (!existsSync(abs(OUT)) || read(OUT) !== text) {
    console.error(`${relative(ROOT, abs(OUT))} is out of date: run node tools/audio/clearance_manifest.mjs`);
    process.exit(1);
  }
  console.log('audio clearance manifest up to date');
} else {
  mkdirSync(dirname(abs(OUT)), { recursive: true });
  writeFileSync(abs(OUT), text);
  console.log(`wrote ${OUT}`);
}
