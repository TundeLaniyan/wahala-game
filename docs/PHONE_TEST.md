# Testing a branch on your own phone (your Mac is the server)

Your phone opens the game from your Mac over Wi-Fi. Nothing is published, nothing is saved to the public site, and the phone
never needs an account. The Mac and the phone must be on the **same Wi-Fi network**.

## One-time setup (about 5 minutes)

1. Install Node 22 (Terminal): `brew install node@22` (or use nvm). Check it with `node -v`: it must start with `v22`.
2. Get the code and the branch under test:

```bash
git clone https://github.com/TundeLaniyan/wahala-game.git && cd wahala-game
git checkout claude/wahala-ui-refinement-v1
npm ci
```

## Every time (one command)

```bash
git pull && npm run phone
```

(`git pull` picks up any new commits on the branch; leave it out to test exactly what you have.) The command builds the game
and serves it. When it says **Network**, it prints an address like `http://192.168.1.23:4173/wahala-game/`. Type that address
into your phone's browser. Leave the Terminal window open while you test; press `Ctrl+C` to stop.

If the phone cannot open the address:
- macOS may ask "Allow node to accept incoming network connections": choose **Allow** (or System Settings > Network > Firewall).
- Use the same Wi-Fi on both (a "Guest" network often blocks devices from seeing each other); a VPN on either device can also block it.
- Keep the Mac awake while testing.

## Notes

- A phone browser on a plain `http://` address does not install the game for offline play; that is expected here.
- The first time on the phone you get the first-visit card. To see it again, clear the site data for that address or open a private tab.
- Turn the phone sideways: this refinement is about short landscape phones (844x390, 740x360, 667x375).
- Developer-only: add `?combatlab` to the address to see the Combat Test Lab in the Pause menu.
- To go back to the live game, just open the public address on the phone; the Mac server only changes what the Mac address shows.
