# WAHALA! release candidate: execution plan and inventory

The one consolidated plan for the release candidate. Decisions are RC1... in `docs/DECISIONS.md`. Nothing here is on the public site: the publishing branch is still `claude/wahala-stitch-uiux-v1`, and only the founder releases to it.

## 1. What was integrated

| Branch | Head | What it brought | State in the release candidate |
| --- | --- | --- | --- |
| `claude/wahala-stitch-uiux-v1` (production) | `10d0b263` | the public offline game | base |
| `claude/wahala-hosted-beta-foundation-v1` | `3d9d0b8c` | hosted Docker stack, guest Quick Match, hosted Control Centre, admin gate. Contains Mac first test, Control Centre (draft PR 2), tunnel, final private beta, private multiplayer, backend ops and player platform | merged |
| `claude/wahala-career-stage-b-v1` | `b7526d2f` | server-side Career XP, levels, two banners | merged |
| `claude/wahala-team-combat-experiment-v1` | `11454a6a` | Squad Skirmish, Hold the Junction, lockout profiles | merged |
| `claude/wahala-hazard-visual-polish-v1` | `666b8adb` | hazard visuals; contains Career & Arsenal Stage A (`25cc61c4`), the four loadout slots | merged |
| `claude/wahala-ui-refinement-v1` (draft PR 3) | `367874ae` | tutorial rework, short-phone menus, Free-for-All-only Quick Start | merged |

Not merged, on purpose: `gh-pages` and the two `backup/*` branches (published builds); `ccr-*`, `wahala-city-rumble-online-30w0rm`, `wahala-all-arenas-vehicle-generators-v1`, `wahala-city-rumble-researched-arenas-v1`, `wahala-vehicles-arenas-v4` (earlier drafts whose finished work reached production by another route); `determined-planck-84l1sa` (comparison pictures only). Every other branch is already an ancestor of the release candidate. No branch was deleted or force-pushed.

## 2. Workstreams

See section 3 for the evidence; statuses use the founder's five labels.
