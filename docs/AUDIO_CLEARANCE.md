# Audio release clearance

What the repository can and cannot show about the rights to each shipped audio file, updated 2026-12-31 (decisions
RC26-RC28). It is **not** a legal clearance or an opinion, and a founder authorisation is **not** a licence.

| Record | What it holds |
| --- | --- |
| `docs/audio/AUDIO_CLEARANCE_MANIFEST.json` | every shipped file: SHA-256, size, kind, source work, where it plays, evidence, status |
| `docs/audio/PUBLIC_EVIDENCE.json` | the official pages consulted (address, date on the page, short quotes) and the public listing matched to each Pixabay track |
| `docs/AUDIO_RIGHTS_ASSESSMENT.md`, `docs/AUDIO_PROVENANCE.md` | the originals: Google's terms in detail, source files and processing |

Regenerate the first with `node tools/audio/clearance_manifest.mjs` (`--check` verifies; the unit tests fail when a file
has no entry or its bytes differ). Re-check the quotes with `node tools/audio/public_evidence.mjs`
(`--save <folder>` keeps dated page copies; keep those private, the pages are the publishers'). Behind a proxy, Node
needs `NODE_USE_ENV_PROXY=1`.

## 1. Inventory: 113 files, 69 distinct works

| Category | Distinct works | Files | Status |
| --- | --- | --- | --- |
| Pixabay tracks | 14 | 14 + 14 Data Saver copies = 28 | `licence-matched` |
| WAHALA! originals (Gemini app) | 8 songs | 18 edits + 18 Data Saver copies + 2 result stingers = 38 | `founder-authorised-only` |
| Gemini API voice clips | 47 | 47 | `founder-authorised-only` |
| Effects, warnings, ambience, draw sting | code in `src/audio/recipes` | 0 | no recording involved |

- The 18 edits are seven district loops, seven Sudden Death loops, one menu loop and three boss levels.
- No two files have the same bytes. Comparing the sound showed that every Data Saver copy matches its full version, and
  the only other close matches are edits of one original song.
- **Unused:** `pixabay_455231` ("Where the Sun Is Born") ships in both sizes, but its arena was retired.
- **Missing:** `pixabay_496406` is listed but was never supplied. The player skips it.
- **Not in any build, but public in the repository:** 47 voice masters (`tools/audio/voices/masters/`) and 21 draft
  files of the theme (`tools/audio/candidates/`).

## 2. Pixabay tracks (28 files)

**Source.** All 14 tracks, including the five without a recorded page, match a public Pixabay listing by uploader, title
and length (within 1.1 seconds). Two listings (491433, 569473) also show the numeric id in the page address; for the
other twelve the id comes from the downloaded file name. No page address has been guessed.

**How it was read.** pixabay.com answers automated requests with a bot challenge, which was respected. Listings and
licence wording therefore come from a search engine's copy of the official pages, not from pages opened here.

**Licence** ([terms](https://pixabay.com/service/terms/), [summary](https://pixabay.com/service/license-summary/),
[FAQ](https://pixabay.com/service/faq/)):

- An "irrevocable, worldwide, perpetual (or as long as allowed by law), non-exclusive and royalty-free right" to use the
  content, commercially or not. Attribution is not required.
- It is conditional: content may not be sold or distributed on a standalone basis.
- Certificates exist only for tracks registered with YouTube Content ID. For the rest the FAQ suggests keeping the
  download link, the file name and the licence summary. **A certificate per track is therefore not needed.**
- Pixabay does not promise that the uploader held every right. That risk stays with the user of the track.

**Are the raw MP3 files a standalone redistribution problem?** The terms say using content together with other media to
make a new creative work "is not Standalone use". The game does that, although the terms found do not mention games.
Two situations differ:

| Where the files can be fetched | Assessment |
| --- | --- |
| The deployed game (`/audio/music/*.mp3`) | Low concern. A web game must deliver its sound; nothing offers the tracks as downloads. |
| The public GitHub repository | **Real concern, unresolved.** The repository serves each track as a separate file in "substantially the same form". The terms do not address this case. |

Before a commercial release, move the music out of the public repository (private repository or private storage read by
the build). That is a founder decision: it may need a paid plan, and the old copies stay in the public history unless
the repository is made private. Keep the rule: no "download the soundtrack".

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
  generated content". The words "in order to deceive" are gone. The game makes no false claim, but it does not say
  the music is AI-made either.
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
- The audio settings already tell players that the voices are AI text-to-speech.

## 5. Files whose status remains uncertain

| Files | What is uncertain |
| --- | --- |
| 38 originals (`dist_*`, `lnds_*`) | express commercial permission, similarity to existing songs, content of the prompts |
| 6 of the 47 voice clips (named in section 4) | which voice was used |
| all 47 voice clips | model name, and free or paid tier (this affects data use, not permission) |
| 28 Pixabay files | distribution through the public repository; who downloaded them; Content ID registration |

No shipped file is untraceable.

## 6. Risks, most severe first

| # | Risk | Severity | What lowers it |
| --- | --- | --- | --- |
| 1 | A third party says an original song copies a melody, lyric or singer. No indemnity was found for the Gemini app. | High impact, likelihood unknown | the founder's prompt check; a similarity check; selection B |
| 2 | Raw Pixabay tracks in the public repository count as standalone distribution, which would put the licence at risk | Medium | move the music out of the public repository |
| 3 | Commercial use of the originals rests on silence in the terms, not on a grant | Medium | selection B, a lawyer, or music from a service that grants it |
| 4 | Players or stores are not told that the music is AI-made | Medium, cheap to fix | one credits line; store disclosure forms |
| 5 | The studio cannot stop others copying the originals | Low to medium | keep records of the human editing; do not claim exclusivity |
| 6 | Content ID claims on players' videos | Low | certificates for the tracks that carry the shield icon |
| 7 | Voice clips: missing model record, general API wording | Low | the founder's confirmation |

## 7. Release selections

Nothing has been switched. The publishing pipeline still builds selection A.

| | **A: current audio** | **B: conservative** |
| --- | --- | --- |
| Command | `npm run build` | `WAHALA_AUDIO_EXCLUDE=originals,pixabay_455231,pixabay_496406 npm run build` |
| Files | 113 (126 MB) | 73 (75 MB): 13 Pixabay tracks in both sizes and 47 voices |
| Left out | nothing | the 38 originals **including the approved theme**, the unused track, the entry of the missing track |
| Main menu | *Lagos No Dey Sleep* | **silent** |
| Ojuelegba, Oshodi, Lagos Island, Lekki Rumble | their original songs | the Pixabay fallback already approved for each arena |
| Mushin, Fadeyi, Ebute-Metta Rumble | their original songs | tracks of the default Pixabay pool |
| Boss fights, Sudden Death | own music | the match track carries on |
| Win and lose stings | original recordings | synthesised |
| Standard arenas, raids, voices, effects, sound settings | unchanged | unchanged |
| Open risks | 1 to 7 | 2, 6, 7 |

**Recommendation:** keep A for the free game and the closed beta, which is what the founder authorised. Use B for the
first paid release unless the founder's Gemini confirmation (section 8) is clean and the founder still accepts risks 1
and 3. The approved theme is never removed without that decision.

Selection B was built and played in a real browser on 2026-12-31: silent menu, one standard arena, all seven Rumble
arenas, the sound settings and mute on a phone-sized screen. No request for a removed file, no failed request and no
page error. Software-rendered Chromium, not a phone; nobody has listened to it.

`WAHALA_AUDIO_EXCLUDE` takes `originals`, `pixabay`, `voices` or single tracks such as `pixabay_455231`. An unknown name
fails the build. The effect of each group:

| Excluded | What the player hears |
| --- | --- |
| `originals` | as selection B |
| `pixabay` | standard arenas, raids and the campaign have no music; menu and the seven Rumble arenas keep the originals |
| `voices` | no spoken lines; the voice settings stay on screen and do nothing |
| all three | synthesised sound only |

## 8. What only the founder can provide

Three short confirmations; no certificates. Keep account details and receipts private, never in this repository.

1. **Pixabay:** the 14 files were downloaded from Pixabay by you or for you (yes or no, and roughly when).
2. **Gemini music:** in that one conversation, did any prompt name a real artist or song, or use existing lyrics or
   uploaded audio? Was the account personal or work? Save a private copy of the conversation.
3. **Voices:** the model name shown in your script or AI Studio, free or paid, and that only Google's prebuilt voices
   were used.

## 9. Changes needed

- **Before a paid release:** a founder decision on taking the music out of the public repository (section 2).
- **Before a paid release:** one credits line saying the music was made with AI (section 3). Not added yet: it is
  player-facing wording for the founder to approve.
- **If B is chosen:** set the variable on the CI build step and adapt the browser audio tests, which expect the full set
  (`e2e/audio*.spec.ts`, `e2e/voices.spec.ts`). `LICENSES.md` and `release-clearance.json` are still copied into a B build
  and describe the full set.
- The data files keep the phrase "rights review pending" for the originals on purpose: a test holds it there until a real
  clearance exists.
