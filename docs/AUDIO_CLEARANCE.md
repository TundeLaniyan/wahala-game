# Audio release clearance

What the repository can and cannot show about the rights to each shipped audio file, updated 2026-12-31 (decisions
RC26-RC30). It is **not** a legal clearance or an opinion, and a founder authorisation is **not** a licence.

| Record | What it holds |
| --- | --- |
| `docs/audio/AUDIO_CLEARANCE_MANIFEST.json` | every shipped file: SHA-256, size, kind, source work, where it plays, evidence, status |
| `docs/audio/PUBLIC_EVIDENCE.json` | the official pages consulted (address, date on the page, short quotes) and, as history, the public listing matched to each former Pixabay track |
| `docs/AUDIO_RIGHTS_ASSESSMENT.md`, `docs/AUDIO_PROVENANCE.md` | the originals: Google's terms in detail, source files and processing |

Regenerate the first with `node tools/audio/clearance_manifest.mjs` (`--check` verifies; the unit tests fail when a file
has no entry or its bytes differ). Re-check the quotes with `node tools/audio/public_evidence.mjs`
(`--save <folder>` keeps dated page copies; keep those private, the pages are the publishers'). Behind a proxy, Node
needs `NODE_USE_ENV_PROXY=1`.

## 1. The soundtrack: 85 files, 55 distinct works

The founder approved **one final configuration** on 2026-12-31 (decision RC29). There is no other selection.

| Category | Distinct works | Files | Status |
| --- | --- | --- | --- |
| WAHALA! originals (Gemini app) | 8 songs | 18 edits + 18 Data Saver copies + 2 result stingers = 38 | `founder-authorised-only` |
| Gemini API voice clips | 47 | 47 | `founder-authorised-only` |
| Effects, warnings, ambience, draw sting | code in `src/audio/recipes` | 0 | no recording involved |

- The 18 edits are seven district loops, seven Sudden Death loops, one menu loop and three boss levels.
- Every shipped file is used, and no listed file is missing. What plays where: `docs/AUDIO_RELEASE.md`, section 2.
- **Not in any build, but public in the repository:** the former Pixabay music (section 2), 47 voice masters
  (`tools/audio/voices/masters/`) and 21 draft files of the theme (`tools/audio/candidates/`).

## 2. The former Pixabay music

All 14 tracks and their Data Saver copies (28 files) are out of the game: no file, manifest entry or fallback is left, and
`tests/audio/assets.test.ts` fails if one returns. The source files are kept in `tools/audio/archive/pixabay/`.

**Still open:** the public repository serves that folder and its history, as it always did. The Pixabay terms bar
standalone distribution and do not address this case. Removing the folder, or making the repository private, is a founder
decision; nothing in the game depends on it. The live site keeps the old soundtrack until this release is approved.

## 3. WAHALA! originals (38 files)

- **Method:** the music feature of the consumer Gemini app, in one conversation (stated by the founder). The model
  version, dates, prompts and account are not in the repository.
- **Governing terms:** the Google Terms of Service and the Generative AI Prohibited Use Policy. The Gemini API and Cloud
  terms do **not** cover this product.
- **What "Google won't claim ownership over that content" establishes:** Google will not assert ownership. It does not
  say the user owns the song, that nobody else has a claim, or that commercial use is licensed. The terms do recognise
  business users as well as consumers, and no term read forbids commercial use.
- **Google permission letter:** no term or authority read makes one mandatory. It would reduce uncertainty, no more.
- **Provenance rule:** Google's updated policy, in force from **5 January 2027**, bars "Misrepresenting the provenance of
  generated content". The words "in order to deceive" are gone. The game now credits the music as AI-generated
  (section 6).
- **Open:** no similarity check was made; no record shows whether a prompt named an artist or used existing lyrics;
  some songs have sung lines; purely AI-made material may have no copyright of its own.

## 4. Gemini voices (47 files)

- **Service:** Gemini API text-to-speech (stated in `recorded.json`). The masters match its documented output format
  (24 kHz mono 16-bit). Prebuilt voice: Puck 22, Kore 19, not recorded 6 (`crowd_argument_01`, `crowd_laugh_01`,
  `market_bargain_exchange_01`, `market_bargain_exchange_02`, `park_fare_exchange_01`, `park_route_exchange_02`).
- **Model:** not recorded. The clips reached the repository between 24 and 28 October 2026, when generally available and
  preview speech models both existed.
- **Commercial use:** the [Gemini API terms](https://aistudio.google.com/docs/terms) in force then (23 March 2026) were
  read in full. The API is "for professional or business purposes, not for consumer use". This is a much clearer basis
  than the music has.
- **Preview models:** the ban on "Preview" services in production appears in the February 2025 terms and is absent from
  every version read from 3 April 2025 on. The earlier worry in this document is closed for clips made in 2026.
- **Ownership:** Google does not claim it and may generate similar output for others. The user is responsible for use.
- **Remaining wrinkle:** the general [Google APIs terms](https://developers.google.com/terms) restrict distributing
  "content returned from the APIs" unless the content owner permits it. The Gemini terms neither repeat nor expressly
  switch off that rule for generated output.
- **Voice rights:** prebuilt voices are Google's own catalogue. A replicated voice would need that person's consent.
- The audio credits tell players that the voices are synthetic and not recordings of real people.

## 5. Remaining risks, most severe first

No concrete evidence of an actual restriction or infringement was found for any shipped file. These risks stay open:

| # | Risk | Severity | What lowers it |
| --- | --- | --- | --- |
| 1 | **Third-party similarity.** A song could resemble an existing melody, lyric or singer. No comparison was made for any of the eight songs, it is not recorded whether a prompt named an artist or used existing lyrics, and no indemnity was found for the Gemini app. | High impact, likelihood unknown | the founder's own check of the prompts; a similarity check; removing one song quickly (section 7) |
| 2 | Commercial use of the originals rests on silence in the terms, not on a grant | Medium | a lawyer's view before a paid release |
| 3 | **Voice provenance.** The speech model is not recorded for any clip. For six the voice is not recorded either: `crowd_argument_01`, `crowd_laugh_01`, `market_bargain_exchange_01`, `market_bargain_exchange_02`, `park_fare_exchange_01`, `park_route_exchange_02`. A voice copied from a real person would need that person's consent; nothing suggests one was used. | Low to medium | the founder's records of the generation script; replacing those six clips |
| 4 | Store and regional AI-disclosure rules are not assessed | Medium | fill in each store's AI form when a store release is prepared |
| 5 | The studio cannot stop others copying the originals: purely AI-made material may have no copyright | Low to medium | keep records of the human editing; do not claim exclusivity |
| 6 | Archived Pixabay files in the public repository (section 2) | Low for the game | founder decision on the repository |

**Escalate only on evidence:** a rights complaint, a Content ID claim, a match found by a similarity check, or a change in
Google's terms that forbids this use. Then follow section 7.

## 6. Credits shown to players

Settings > Audio > **Audio credits: music and voices are AI-generated** (also in the pause menu, on every screen size):

- Music and win / lose jingles: original WAHALA! songs, AI-generated with Google Gemini and edited for the game.
- Voices: synthetic Nigerian Pidgin lines made with Google Gemini text-to-speech. They are not recordings of real people.
- Sound effects and ambience: made by the game's own sound code.

No model is named, because none is recorded. `public/audio/LICENSES.md` carries the same statement.

## 7. Taking a song or the voices out after a complaint

`WAHALA_AUDIO_EXCLUDE` on the build step removes files and their manifest entries from the built game. It is off by
default, and an unknown name fails the build.

| Value | What the player hears |
| --- | --- |
| one song, e.g. `dist_lekki` | that song's arenas play the other district songs; nothing is silent |
| `lnds` | silent menu; boss fights keep the arena song; synthesised win and lose stings |
| `originals` | no music; everything synthesised and the voices stay |
| `voices` | no spoken lines |

Several names are separated by commas. `tests/audio/audioExclude.test.ts` plays every arena without each of them.

## 8. Records only the founder has

Useful to keep privately, never in this repository. None of them blocks this build:

1. the Gemini music conversation (prompts, dates, account type);
2. the voice generation script or AI Studio record (model name, free or paid, voices used).
