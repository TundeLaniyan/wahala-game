# Career & Arsenal Stage A: phone preview for the founder playtest

_Branch `claude/wahala-career-arsenal-v1`. Nothing here publishes anything: it is a web server on your MacBook that your phone opens over the same Wi-Fi. The public site, `gh-pages` and the multiplayer beta checkout are not touched._

## 1. Start it (MacBook, about 3 minutes the first time)

The feature branch is checked out in a **separate folder**, so the checkout you use for the multiplayer test keeps its branch, its `node_modules` and its running servers.

If you already have a clone of the game (any branch):

```bash
cd ~/path/to/your/wahala-game
git fetch origin claude/wahala-career-arsenal-v1
git worktree add ../wahala-arsenal origin/claude/wahala-career-arsenal-v1
cd ../wahala-arsenal
npm ci
npm run preview:phone
```

If you have no clone:

```bash
git clone --branch claude/wahala-career-arsenal-v1 https://github.com/TundeLaniyan/wahala-game.git wahala-arsenal
cd wahala-arsenal
npm ci
npm run preview:phone
```

It builds the offline game (the online adapter is not compiled in), starts the server and prints:

```text
READY. Open on the phone (same Wi-Fi):
  Fighter Builder + generators   http://192.168.x.y:4180/wahala-game/?arsenal
  Test Lab (founder scenario list) http://192.168.x.y:4180/wahala-game/?testlab=1
  Normal game (Standard only)    http://192.168.x.y:4180/wahala-game/
```

Type the first address into the phone browser. Leave the Terminal window open; Ctrl-C stops it. To pick up a newer commit later, inside `wahala-arsenal` run `git fetch origin claude/wahala-career-arsenal-v1 && git checkout --detach origin/claude/wahala-career-arsenal-v1`, then `npm ci` and `npm run preview:phone` again.

Needs Node 20 or newer (`node -v`). Port 4180 is used on purpose, so it does not collide with the beta (5173, 2567); `npm run preview:phone -- --port 4200` picks another.

### If the phone cannot open it
1. **Same network.** Phone and Mac on the same Wi-Fi, not a "Guest" network (guest networks often isolate devices).
2. **macOS firewall.** The first run may ask "Do you want the application node to accept incoming network connections?": choose **Allow**.
3. **iPhone.** If Safari asks to find devices on the local network, allow it.
4. **Use the numbers.** Open the printed `192.168...` address. A `MacBook.local` name is refused by the server on purpose.
5. **Check from the Mac** in its own browser: the `Normal game` link should load.

## 2. What the preview is, and is not

- It is the **same code and build** as the branch, served over plain `http` on your network. Nothing is uploaded.
- `?arsenal` must stay on the address: it is what switches the three experimental generators on. A bookmark or Home Screen shortcut of the full link keeps it. Without it you get the normal game with Standard only.
- The game, loadouts and settings are saved **per address**. If the Mac's Wi-Fi address changes (it can after a router restart) the phone sees empty slots again. Nothing is lost on the Mac side.
- Plain `http` has no service worker, so there is **no offline cache and no "install to Home Screen" as an app**; the first load of each stage may be slower than the live site. This does not change gameplay.
- Multiplayer is **not** in this build. The online server is not started and the experimental generators cannot reach it.
- It stops when you press Ctrl-C or close the Mac's lid.

## 3. Alternative: a hosted preview (not set up, needs your approval)

A hosted link would be easier on a phone (HTTPS, a stable address, works away from home, offline cache), but it must never touch the live site. The plan I would follow after your go-ahead:

- A **separate** static host (a new private repository's Pages site, or a Netlify / Cloudflare Pages preview) so the live site's repository Pages setting, `gh-pages` and the `claude/wahala-stitch-uiux-v1` publishing branch are not involved. The existing `deploy.yml` only ever publishes that one branch; this branch's runs are dry runs and stay that way.
- Build from `claude/wahala-career-arsenal-v1` with the offline build, no `WAHALA_ONLINE_*` values, and a base-path override (the config fixes `/wahala-game/`).
- A different origin, so saved games, settings and loadouts do not mix with the live game's; an unlisted address plus `noindex`.
- Removed when the playtest ends.

Cost: one account and one token that only you can create. I have not done any of it.
