# Audio licence notes

The audio files shipped are the founder's approved Pixabay music, the founder-approved WAHALA! originals (made with
Google Gemini) and the founder-approved Gemini text-to-speech voice clips, all listed below. Every sound effect,
warning and ambience bed is synthesised at runtime by `src/audio/recipes` (pure DSP, no samples). The generated music, Kokoro TTS Pidgin voice clips and generated
ambience beds that the `claude/wahala-lagos-audio` branch put here were rejected and removed.

## Music: the founder's approved Pixabay playlist

Licence for all of them: **Pixabay Content License** (<https://pixabay.com/service/license-summary/>): free to use
as part of a larger creative work (the terms do not name games), attribution not required. It does **not** allow selling or distributing the music **on a
standalone basis**. These files are therefore part of WAHALA! only: they are loaded by the game's music player
(`src/audio/music.ts`) as the in-game soundtrack, are named by game slot (`pixabay_<id>.mp3`), and are not offered as a
download, album, pack or separate collection anywhere in this project. Do not extract them for other use, do not
publish them on their own, and do not add a "soundtrack download". Anyone wanting the tracks should get them from
the source pages below. Pixabay blocks automated reading, so this summary was checked on 2026-12-31 against a search
engine's copy of the official terms, not the page itself (`docs/AUDIO_CLEARANCE.md`).

The founder supplied nine of the ten approved tracks on 2026-10-23 (two uploads in the Claude Code session). Their
original file names were Pixabay's download names, `<uploader>-<title>-<id>.mp3`; the uploader and the Pixabay id
below come from those names (the files carry no ID3 tags); on 2026-12-31 every track was matched to a public Pixabay
listing by uploader, title and length (`docs/audio/PUBLIC_EVIDENCE.json`). All nine are distinct (content hashes differ) and decode
(MPEG-1 layer III, 256 kbps).

### Files present

| File | Title | Uploader (Pixabay) | Source page | Licence | Obtained | Attribution required? | Length / size |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `pixabay_569473.mp3` | Afrobeat (Afro Beat) | arpmedia | https://pixabay.com/music/afrobeat-afrobeat-afro-beat-569473/ | Pixabay Content License | 2026-10-23 (supplied by the founder) | No (credited here anyway) | 145 s, 4.6 MB |
| `pixabay_573648.mp3` | Afrobeat Instrumental Summer Groove | alex-morgan | https://pixabay.com/music/modern-jazz-afrobeat-instrumental-summer-groove-573648/ | Pixabay Content License | 2026-10-23 (supplied by the founder) | No (credited here anyway) | 143 s, 4.6 MB |
| `pixabay_588999.mp3` | Afrobeat (Afro Beat) | solarflex | https://pixabay.com/music/afrobeat-afrobeat-afro-beat-588999/ | Pixabay Content License | 2026-10-23 (supplied by the founder) | No (credited here anyway) | 96 s, 3.1 MB |
| `pixabay_491433.mp3` | Afrobeat (Afro Beat) | apalonbeats | https://pixabay.com/music/afrobeat-afrobeat-afro-beat-491433/ | Pixabay Content License | 2026-10-23 (supplied by the founder) | No (credited here anyway) | 183 s, 5.8 MB |
| `pixabay_439622.mp3` | Afrobeat (Afro Beat) | sigmamusicart | https://pixabay.com/music/afrobeat-afrobeat-afro-beat-439622/ | Pixabay Content License | 2026-10-23 (supplied by the founder) | No (credited here anyway) | 110 s, 3.5 MB |
| `pixabay_491432.mp3` | Afrobeat (Afro Beat) 2 | apalonbeats | https://pixabay.com/music/beats-afrobeat-afro-beat-2-491432/ | Pixabay Content License | 2026-10-23 (supplied by the founder) | No (credited here anyway) | 174 s, 5.6 MB |
| `pixabay_406552.mp3` | Pause | audiolibraryinfinite | https://pixabay.com/music/afrobeat-pause-406552/ | Pixabay Content License | 2026-10-23 (supplied by the founder) | No (credited here anyway) | 240 s, 7.7 MB |
| `pixabay_540950.mp3` | Afro Beat Afrobeat Instrumental | hitslab | https://pixabay.com/music/afrobeat-afro-beat-afrobeat-instrumental-540950/ | Pixabay Content License | 2026-10-23 (supplied by the founder) | No (credited here anyway) | 111 s, 3.6 MB |
| `pixabay_504898.mp3` | Afrobeat (Afro Beat) | freemusicforvideo | https://pixabay.com/music/electronic-afrobeat-afro-beat-504898/ | Pixabay Content License | 2026-10-23 (supplied by the founder) | No (credited here anyway) | 141 s, 4.5 MB |
| `pixabay_601035.mp3` | Afrobeat Type Beat 2026 - Reach (Afrobeat Instrumental) | dmsoundworks | Pixabay track 601035 by dmsoundworks (founder download; exact page URL not reachable from the build environment). Public listing with this uploader, title and length: https://pixabay.com/music/search/afrobeat%202026/ | Pixabay Content License | 2026-10-25 (supplied by the founder, V2) | No (credited here anyway) | 172 s, 3.4 MB |
| `pixabay_554543.mp3` | Afro Beat Groovy Instrumental | rediskasound | Pixabay track 554543 by rediskasound (founder download; exact page URL not reachable from the build environment). Public listing with this uploader, title and length: https://pixabay.com/music/search/afrobeat%20instrumental/ | Pixabay Content License | 2026-10-25 (supplied by the founder, V2) | No (credited here anyway) | 217 s, 4.3 MB |
| `pixabay_455231.mp3` | Where the Sun Is Born | ruslansikunov | Pixabay track 455231 by ruslansikunov (founder download; exact page URL not reachable from the build environment). Public listing with this uploader, title and length: https://pixabay.com/music/search/instrumental%20africa/ | Pixabay Content License | 2026-10-25 (supplied by the founder, V2) | No (credited here anyway) | 233 s, 4.7 MB |
| `pixabay_515507.mp3` | Afrobeat (Afro Beat) | solarflex | Pixabay track 515507 by solarflex (founder download; exact page URL not reachable from the build environment). Public listing with this uploader, title and length: https://pixabay.com/music/search/afrobeat/ | Pixabay Content License | 2026-10-25 (supplied by the founder, V2) | No (credited here anyway) | 108 s, 2.2 MB |
| `pixabay_623364.mp3` | Afrobeat Groove | sonican | Pixabay track 623364 by sonican (founder download; exact page URL not reachable from the build environment). Public listing with this uploader, title and length: https://pixabay.com/users/sonican-38947841/ | Pixabay Content License | 2026-10-25 (supplied by the founder, V2) | No (credited here anyway) | 81 s, 1.6 MB |

The five City Rumble V2 tracks above came as `WAHALA_RUMBLE_MUSIC.zip` (2026-10-25) with Pixabay download names
(`<uploader>-<title>-<id>.mp3`), from the same source as the rest of the soundtrack per the founder. Their Pixabay pages
could not be opened from the build environment, so the id comes from the file names only. They were re-encoded from 256 kbps to 160 kbps MP3 (smaller downloads; levels set
by `gain` in the manifest, measured with ffmpeg ebur128). All five are distinct from each other and from the nine
earlier tracks (content hashes differ).

### Missing

| Expected file | Source page | Status |
| --- | --- | --- |
| `pixabay_496406.mp3` | https://pixabay.com/music/afrobeat-afrobeat-afro-beat-496406/ | Approved track #7; not supplied yet. Its slot is in the manifest (no arena uses it as its signature track); dropping the file in enables it with no code change. |

### Public repository and GitHub Pages

The game is deployed as static files on GitHub Pages from a public repository, so the MP3s can be fetched by anyone
who inspects the page or the repository; they are not technically protected from download and nobody should claim
they are. They are used only as WAHALA!'s in-game soundtrack (one signature track per arena, loaded by the game's own
player), never presented or linked as a separate collection. Keep it that way: no "download the soundtrack" link,
no music page, no ZIP. Whether to keep the files in the public repository long term (versus private storage or a CDN
for a commercial release) is a founder decision; see `docs/AUDIO.md`.

## WAHALA! original music (founder-approved 2026-11-25, decision AU4)

Generated by the founder with Google Gemini (the seven district songs, delivered 2026-11-24; the song "Lagos No Dey
Sleep", SHA-256 `e4b6314d4c27cc27...`), mastered by `tools/audio/production/` into game-ready loops, approved by the
founder for WAHALA!. **Commercial-use rights of the Gemini recordings and of these derivatives: released on the founder's documented authorisation of 2026-11-25, not a legal clearance (Google's official terms were reviewed: no explicit prohibition of commercial use was found, but no grant of commercial use or ownership, no warranty and no indemnity either; see `release-clearance.json` and `docs/AUDIO_RIGHTS_ASSESSMENT.md`; the generation conversation is referenced in `docs/AUDIO_PROVENANCE.md` by hash only)**:
the residual risks (no exclusivity, no non-infringement warranty, unreviewed AI-disclosure rules, no similarity check) and the exact provenance are in `docs/AUDIO_PROVENANCE.md`.
The files are listed with checksums in `tools/audio/release/SHA256SUMS`.

| Files (`music/` and `music/lite/`) | What it is | Plays |
| --- | --- | --- |
| `dist_ojuelegba.mp3`, `dist_ojuelegba_sd.mp3` | "Asphalt Throne": song and its Sudden Death loop | Ojuelegba Rumble |
| `dist_oshodi.mp3`, `dist_oshodi_sd.mp3` | "Oshodi Transit" | Oshodi Rumble |
| `dist_mushin.mp3`, `dist_mushin_sd.mp3` | "Mushin Heat" | Mushin Rumble |
| `dist_fadeyi.mp3`, `dist_fadeyi_sd.mp3` | "We Still Dey Move" (Fadeyi-Somolu) | Fadeyi Rumble |
| `dist_ebute.mp3`, `dist_ebute_sd.mp3` | "Steel and Skin" (Ebute-Metta) | Ebute-Metta Rumble |
| `dist_lagosisland.mp3`, `dist_lagosisland_sd.mp3` | "Lagos Market Swagger" | Lagos Island Rumble |
| `dist_lekki.mp3`, `dist_lekki_sd.mp3` | "Lekki Power Move" | Lekki Rumble |
| `lnds_menu.mp3` | Lagos No Dey Sleep, instrumental menu loop | main menu |
| `lnds_boss_1.mp3`, `lnds_boss_2.mp3`, `lnds_boss_3.mp3` | Lagos No Dey Sleep, boss levels 1 to 3 | campaign boss fights |
| `lnds_victory.mp3`, `lnds_defeat.mp3` (this folder) | result stingers (`win_sting`, `lose_sting`) | match result |

The Pixabay tracks above remain the fallback of each arena (and the music of every standard arena).

## Voice clips (founder-approved Gemini TTS, 2026-10-24)

Synthetic Nigerian Pidgin voices generated by the founder with the **Google Gemini API text-to-speech** models
(prebuilt voices "Puck" and "Kore"), approved by the founder for WAHALA! and supplied as WAV masters
(`tools/audio/voices/masters/`, encoded to MP3 by `tools/audio/voices/import_voices.py`). **They are not recordings
of people**: never describe them as recorded or authentic Lagos voices. Terms: Gemini API Additional Terms of Service
and the Generative AI Prohibited Use Policy (Google does not claim ownership of generated content; the developer is
responsible for its use). Open points before a commercial release (preview-model status, free-tier data use, a
possible SynthID watermark, AI-content disclosure rules): `docs/AUDIO.md`, "Licensing and publication". Not shipped:
the rejected conductor clip `conductor_cms_01` (both versions).

| File | Line | Length |
| --- | --- | --- |
| `voices/recorded/danfo_hit_01.mp3` | `danfo_hit_01` | 1.70 s |
| `voices/recorded/danfo_hit_02.mp3` | `danfo_hit_02` | 1.54 s |
| `voices/recorded/danfo_hit_03.mp3` | `danfo_hit_03` | 3.14 s |
| `voices/recorded/danger_explosion_01.mp3` | `danger_explosion_01` | 0.97 s |
| `voices/recorded/danger_explosion_02.mp3` | `danger_explosion_02` | 1.73 s |
| `voices/recorded/danger_explosion_03.mp3` | `danger_explosion_03` | 2.00 s |
| `voices/recorded/danger_run_01.mp3` | `danger_run_01` | 1.06 s |
| `voices/recorded/danger_run_02.mp3` | `danger_run_02` | 1.23 s |
| `voices/recorded/danger_run_03.mp3` | `danger_run_03` | 1.75 s |
| `voices/recorded/elimination_01.mp3` | `elimination_01` | 4.59 s |
| `voices/recorded/elimination_02.mp3` | `elimination_02` | 2.56 s |
| `voices/recorded/elimination_03.mp3` | `elimination_03` | 1.63 s |
| `voices/recorded/escape_01.mp3` | `escape_01` | 2.58 s |
| `voices/recorded/escape_02.mp3` | `escape_02` | 1.20 s |
| `voices/recorded/escape_03.mp3` | `escape_03` | 2.26 s |
| `voices/recorded/keke_approach_01.mp3` | `keke_approach_01` | 0.57 s |
| `voices/recorded/keke_approach_02.mp3` | `keke_approach_02` | 1.82 s |
| `voices/recorded/keke_approach_03.mp3` | `keke_approach_03` | 2.01 s |
| `voices/recorded/market_come_buy_01.mp3` | `market_come_buy_01` | 2.38 s |

## Other recordings (sample slots)

For every other file you add to this folder, add a row here (and a matching `license` field in `slots.json`, which
the game requires before it will use a recording):

| Slot | File | What it is | Author / source URL | Licence (name + link) | Date obtained | Attribution text required? |
| --- | --- | --- | --- | --- | --- | --- |
| `win_sting` | `lnds_victory.mp3` | victory stinger, outro of Lagos No Dey Sleep | Gemini-generated, founder (see WAHALA! original music above) | Founder-approved original; rights review pending | 2026-11-25 | No |
| `lose_sting` | `lnds_defeat.mp3` | defeat stinger, tape-stop on the groove | Gemini-generated, founder (see WAHALA! original music above) | Founder-approved original; rights review pending | 2026-11-25 | No |

Rules of thumb:

- Only add recordings you are allowed to redistribute inside a public GitHub Pages build
  (CC0, CC-BY with attribution shown, the Pixabay Content License, or purchased with a licence that permits
  redistribution in a game). "Free to download" is not a licence.
- Do not label a recording as something it is not (for example, do not describe a stock crowd track
  as "recorded in Lagos" unless that is documented by the source).
- Keep the original licence text or receipt alongside the project records.
