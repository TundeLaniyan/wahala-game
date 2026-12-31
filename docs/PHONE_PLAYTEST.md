# Phone playtest of the team-combat experiment (offline, on your Wi-Fi)

Nothing is deployed, uploaded or bought. The game runs on your MacBook; the phone opens it over the same Wi-Fi.

## Start it (one command)

First time on this Mac (a checkout of the experiment branch and its dependencies; Node 22 as in `.nvmrc`):

```bash
git fetch origin claude/wahala-team-combat-experiment-v1
git checkout claude/wahala-team-combat-experiment-v1
npm ci
```

Then, every time:

```bash
npm run phone
```

It builds the offline game (about a minute), serves it on every network interface of the Mac and prints the address:

```
  Open this on your phone (same Wi-Fi as this computer):

      http://192.168.1.23:4173/wahala-game/?testlab=1
```

The number is your Mac's Wi-Fi address; the shape is always `http://<Mac IP>:4173/wahala-game/?testlab=1`. The `?testlab=1` is already in it, so the Test Lab opens (the experiment lives there; the normal menu is untouched). Leave the terminal open; stop with Ctrl+C.

Faster restarts (nothing changed): `npm run phone -- --skip-build`. Another port: `npm run phone -- --port 4180`.

If the printed address does not load, the command also lists the Mac's other addresses; try those. Or find the Wi-Fi address yourself: System Settings, Wi-Fi, Details, IP address.

## If the phone cannot reach it

- The first run may show "Do you want the application 'node' to accept incoming network connections?" on the Mac. Choose **Allow**.
- Phone and Mac on the **same** Wi-Fi. A guest or public network, or a VPN on either device, often blocks it. A hotspot from the phone works too (connect the Mac to it).
- Turn the phone's Private Relay / "Limit IP address tracking" off for that network if the page times out on an iPhone.

## What to do on the phone (three checks, about 15 minutes)

On the Test Lab list, the three cards at the end of **Tests Requiring Review** are the experiment. On each card the **Same-target lockout** chips choose A, B or C; **in a running match, tap the pause button: the same A / B / C chips switch it live**, with no restart.

| lockout | Punch, same rival again | Shove | Daze Punch |
| --- | --- | --- | --- |
| **A** the game today | 3.0 s | 3.0 s | 4.0 s |
| **B** balanced | 2.0 s | 2.5 s | 3.0 s |
| **C** aggressive | 1.5 s | 2.0 s | 2.5 s |

1. **Does a second Punch feel like cooperation or like a chase?** Hold the Junction, Street Baller. Play two minutes on A, switch to B in the pause menu, two minutes, then C. Say which you would keep and whether any moment felt like you could not move.
2. **Can you still get away?** On C, let a rival lay a generator next to you with two teammates punching. Do you have time to walk out, every time you react?
3. **Can you tell friend from rival at a glance?** Squad Skirmish, one match: ally triangle, rival diamond, minimap shapes, squad cards.

Write the answers in the Test Lab's note box on each card, or just say them; no screenshots are needed.

## What this build is not

It is the offline game plus the Test Lab: no accounts, no online match, no Career XP, no saved progress from the experiment. Delete the site's data in the phone browser afterwards if you like.
