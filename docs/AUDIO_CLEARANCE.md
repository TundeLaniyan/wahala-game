# Audio release clearance

This is a record of what the repository holds about the rights to each shipped audio file. It is **not** a legal
clearance or an opinion, and a founder authorisation is **not** a licence: it proves no commercial rights.

- Per-file record (path, SHA-256, size, role, source, provenance, status): `docs/audio/AUDIO_CLEARANCE_MANIFEST.json`.
- Regenerate: `node tools/audio/clearance_manifest.mjs` (`--check` verifies). `tests/audio/clearance-manifest.test.ts`
  fails if a shipped file has no entry, its bytes differ, or an entry points at a missing file. The evidence table is at
  the top of the script; change it only when the repository gains or loses evidence.
- Shipped set: every audio file under `public/audio/` (Vite copies it into `dist/audio/`), checked against a real
  `vite build`: 113 files, about 132 MB.

## Status of the shipped files

| Status | Meaning | Files |
| --- | --- | --- |
| `evidence-in-repo` | licence terms as they apply **and** a per-file record tying the file to them | **0** |
| `founder-authorised-only` | ships because the founder authorised or approved it | **85** (38 originals, 47 voice clips) |
| `unverified` | a licence is named, but neither its published terms nor per-file proof is in the repository | **28** (14 Pixabay tracks + 14 Data Saver copies) |

Synthesised sounds (every other effect, warning, ambience bed and the draw sting) are code in `src/audio/recipes`, with
no audio file. The one gap: the repository has no LICENSE file or written assignment of its code.

## Pixabay tracks: unverified (28 files)

What is recorded: the licence name and a summary of it (`public/audio/LICENSES.md`, which says the licence page could
not be opened and must be re-checked before a commercial release), the licence URL, the Pixabay id and the uploader
handle taken from the download file name.

| Track | Track page URL | Uploader | Supplied by founder | Download date | Licence snapshot / certificate |
| --- | --- | --- | --- | --- | --- |
| 406552, 439622, 491432, 491433, 504898, 540950, 569473, 573648, 588999 | recorded (never opened from the build) | file name | 2026-10-23 | **none** | **none** |
| 455231, 515507, 554543, 601035, 623364 | **none** | file name | 2026-10-25 | **none** | **none** |

To close it, per track: open the track page; save the licence text (dated) and the download certificate or receipt;
record the download date and account; match the downloaded file's hash (the five 2026-10-25 files were re-encoded from
256 to 160 kbps, so keep the originals). `pixabay_455231` ships but is in no playlist (its arena was retired).

## WAHALA! originals: founder-authorised only (38 files)

Seven district songs with Sudden Death loops, menu and boss music, two result stingers, and Data Saver copies. All are
inside `SHA256SUMS`, the scope of `public/audio/release-clearance.json` (decision AU5). Missing: any grant of commercial
use or ownership from Google; a legal opinion or written confirmation; generation records in the repository (account,
date, prompt, model version); a similarity check. See `docs/AUDIO_RIGHTS_ASSESSMENT.md`.

## Gemini TTS voice clips: founder-authorised only (47 files)

The founder generated and approved them (masters in `tools/audio/voices/masters/`; prebuilt voice Puck 22, Kore 19,
not recorded 6). There is **no written rights decision** for them like AU5. Missing: a dated copy of the Gemini API terms
read from the official pages (the repository quotes search results); model name and version, generation date, account
tier; confirmation that preview-model output may be used commercially. A SynthID watermark and AI-disclosure rules are
also open (`docs/AUDIO.md`, "Licensing and publication").

## Missing files

- `public/audio/music/pixabay_496406.mp3`: listed in the music manifest (approved track #7), never supplied. It has no
  Data Saver copy. The player checks for it once and skips it.
- No other file named by the music manifest, `slots.json` or `recorded.json` is absent, and every planned voice line has
  a clip. `conductor_cms_01` is rejected and intentionally not shipped.

## Wording that disagrees (not changed here)

- `slots.json` and the recordings table in `LICENSES.md` still say "rights review pending" for the two stingers;
  `release-clearance.json` says founder-authorised.
- The opening of `LICENSES.md` names only Pixabay music and voices as shipped audio; the originals are further down.

## Leaving audio out of a build

```
WAHALA_AUDIO_EXCLUDE=originals,pixabay,voices npm run build     # any subset; unset = the normal build
```

The named files and the manifest entries that name them are removed from the built `audio/` folder
(`scripts/vite/audioExclude.ts`), so nothing missing is requested. An unknown name fails the build. No arena is
remapped. `public/` and the public repository still contain the files. Synthesised effects, warnings and ambience are
always there.

| Excluded | What the player hears |
| --- | --- |
| `originals` | Silent menu. Ojuelegba, Oshodi, Lagos Island and Lekki Rumble play their Pixabay fallback; Mushin, Fadeyi and Ebute-Metta play the Pixabay default pool. No Sudden Death loop or boss theme (the match track carries on). Synthesised result stingers. Other arenas unchanged. |
| `pixabay` | Standard arenas, raids and the campaign (boss fights included) have no music. The menu and the seven Rumble arenas keep the originals. |
| `voices` | No spoken lines or street talk, so no voice subtitles. The voice settings stay on screen and do nothing. |
| all three | No music and no voices; synthesised sound only, result stingers included. |

Limits:

- The publishing pipeline does not set the variable. Publishing an excluded build means setting it on the CI build step,
  and the browser audio tests (`e2e/audio*.spec.ts`, `e2e/voices.spec.ts`) expect the full audio, so they would need
  matching changes. The deploy workflow's soundtrack rights check only applies when `dist_` / `lnds_` tracks are present.
- `LICENSES.md` and `release-clearance.json` are still copied into an excluded build and still describe the full set.
