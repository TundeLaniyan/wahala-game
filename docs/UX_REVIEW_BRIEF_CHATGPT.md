# Reviewer brief for ChatGPT: navigation, information architecture, onboarding, cognitive load, motivation, competitive UX

Paste this with the screenshots named below. Do not redesign the whole game; answer the questions, citing the screenshots.

**Game.** WAHALA! is a free, browser-based, top-down multiplayer-style arena fighter set in Lagos. Players place timed generators that explode and eliminate rivals; fighters also have a short-range melee (Punch / Daze Punch / Shove) that only controls a rival so a generator blast can reach them. Phone landscape is the main device. The public game today is **offline against bots**; there is no account, no career and no online play in the public build.

## ESTABLISHED FACTS (shipped, public build; screenshots in `docs/screenshots/menu-ux-audit/production/`, sizes desktop 1280x720, phone 844x390, phone 740x360)

- Home has four buttons: QUICK START ("random city rumble"), PLAY, BREAK THE RING (story campaign), LEARN TO PLAY; settings and sound icons. (`*-02-home`)
- QUICK START is always an offline City Rumble: Free-for-All or Team Deathmatch at random, 24 or 32 fighters, Standard bots, 3 minutes. PLAY opens two cards, City Rumble and Junction Blast (`*-03-play-choose-how-to-play`), then Match Setup, Fighter, Ready, Match.
- City Rumble blasts are round (diagonals burn); Junction Blast blasts are plus-shaped. Elimination power-ups only in City Rumble; crate pickups only in Junction Blast.
- Campaign: district map, mission list, briefing, checkpoints, bosses (`*-10-campaign-map` to `*-12-campaign-mission-brief`).
- Learn to Play: 24 interactive lessons in 6 sections; the first three are all a first match needs. New in this branch: the third lesson teaches the round blast and then offers PLAY A MATCH. Before/after: `docs/screenshots/tutorial-ux/`.
- Pause: Resume, Restart, Controls, Settings & Sound, Exit Match, plus a Combat Test Lab block (a tester tool). (`*-19-pause-menu`)
- Known problems we measured (ranked list in `docs/WAHALA_COMPLETE_MENU_UX_AUDIT.md` B2): campaign map mostly below the fold on phones; results actions below the fold at 844x390; Match Setup crowded on phones; the two mode cards say little about how the modes differ.

## UNFINISHED CONCEPTS (not in the public game; do not treat as shipped)

- **Fighter Builder** (branch Stage A): four named loadout slots saved in the browser only; today a slot is a name plus a fighter; experimental generator options (Quick-Fuse, Wide-Area) exist only behind a URL flag; secondary ability and cosmetics are placeholders.
- **Career XP** (branch Stage B): level, XP bar, two unlockable profile banners; XP is stored on a server and only for online matches between real players; off by default; not combined with Fighter Builder.
- **Hosted beta guest entry / Quick Match** (branch H): client UI only, a server was not run.
- **A suggested final navigation** (section B5 of the audit) is a proposal.

## QUESTIONS

1. Navigation and IA: is Home -> PLAY -> Setup -> Fighter -> Ready -> Match too long for someone who wants to play in under 30 seconds? What is the minimum path and what would you cut or merge? Is QUICK START clear enough about what it starts?
2. Onboarding: the first-visit card offers Learn to Play (skippable); lesson 3 ends with PLAY A MATCH. Is this the right first-session shape? What is missing (for a player who never plays tutorials; for one who wants to know what the campaign is)?
3. Cognitive load: two modes (City Rumble, Junction Blast) with different blast shapes, three City Rumble rule sets (Free-for-All, Team Deathmatch, Last Player Standing) and a campaign. Where does the player have to hold too many ideas? What single sentence per card would help most?
4. Motivation and progression: for a game whose public build has no progression, what should a player come back for? Given the unfinished Career XP and Fighter Builder concepts above, in what order would you introduce loadouts, XP and cosmetics, and what must exist on the server first?
5. Competitive UX: what would a competitive player need from the menus and results that is missing (rematch speed, stats, rank, match history)? Keep recommendations to what the existing screens can host.

Please separate "I can see this in the screenshots" from "I am assuming".
