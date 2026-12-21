# Reviewer brief for Gemini: visual hierarchy, mobile-landscape readability, menu presentation, character art consistency, loadout appearance

Review the existing screens and the existing art. **Do not regenerate or redesign the whole interface.** Give targeted, specific changes (which element, what to change, why) and, where useful, small mock-ups of single elements only.

**Game.** WAHALA! is a browser arena fighter set in Lagos; phone landscape is the main device. Menus use dark panels, gold primary buttons, an orange Learn to Play button, condensed display type, and painted hero art of three fighters (Street Baller, Lekki Boy, Campus Queen).

## ESTABLISHED FACTS (shipped; screenshots in `docs/screenshots/menu-ux-audit/production/`)

- Sizes captured: desktop 1280x720, phone landscape 844x390 and 740x360. Rendered in Chromium with software 3D, so the in-match 3D scene is slower and slightly different from a phone GPU.
- Hierarchy on Home: gold QUICK START dominant, teal-outlined PLAY, dark BREAK THE RING, orange LEARN TO PLAY. (`*-02-home`)
- Fighter art is painted concept art for the menus; in matches fighters are 3D models. The fighter screen says so ("Menu artwork is concept art; in the match every fighter plays as their 3D model"). (`*-05-fighter-select`)
- Measured on phone landscape: all Home buttons >= 44 px; the Story Campaign map shows as a ~150 px strip with the mission list cut; the Results action buttons are below the fold at 844x390; Match Setup shows three of seven arenas; text on some panels is 9 to 11 px (see `docs/screenshots/menu-ux-audit/experimental/FINDINGS.md` for experimental screens).
- The Learn to Play lesson panel (new layout) pins its header and buttons and leaves the board uncovered at every size. Before/after: `docs/screenshots/tutorial-ux/before` and `after`.

## UNFINISHED CONCEPTS (do not judge these as shipped; judge only their appearance)

- **Fighter Builder** (`docs/screenshots/menu-ux-audit/experimental/stage-a/`, branch Stage A): four loadout slot tabs, a generator choice, "Standard look". Only the fighter choice does anything for a normal player; the look is a placeholder. Several phone-landscape texts are hidden.
- **Career XP** (`.../stage-b/`, branch Stage B): level badge, XP bar, two profile banner designs (Danfo Stripe, Eko Night Lights), a player card. Banner art and card text legibility are the open visual question.
- **Hosted beta guest entry** (`.../hosted-beta/`, branch H): invite gate and Quick Match card; some states were produced with mocked server answers (filenames say `mocked`).
- These three branches were never combined; do not infer they will look like one product.

## QUESTIONS

1. Visual hierarchy: on Home, Choose How to Play, Match Setup and Ready, does the eye go to the right thing first? Which two or three changes (size, contrast, spacing, colour) would most improve it?
2. Mobile-landscape readability: using the 844x390 and 740x360 screens, where is text too small, too low-contrast or cut off? Give the worst five with the screenshot name.
3. Menu presentation: the Story Campaign and Results screens on phone landscape. What layout change (not a new design) would keep the map and the action buttons visible?
4. Character art consistency: do the three painted fighters, the 3D in-match models and the Fighter screen portraits feel like one cast? Name the specific differences (lighting, palette, proportion, finish) and what a consistent brief for new art would say.
5. Loadout appearance: for the Fighter Builder slot tabs, the "Standard look" panel and the Career banner cards, what visual cues would make a locked, owned and equipped state obvious on a phone? Keep to the existing components.

Please separate "visible in the screenshots" from "assumption", and list each proposed change as one line: element, change, reason.
