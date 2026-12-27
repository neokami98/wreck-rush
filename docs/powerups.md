# Wreck Rush racing combat

This is the approved racing spec. Build only the current round. Aim for responsive, repeatable races, premium low-poly neon 3D and the lowest practical latency. Protect 60 fps on mid-range phones. Pool objects and avoid per-frame allocation. All numbers are starting values. Keep tunables in `js/config.js`.

## Power-ups and counters

Each car has 100 health. Every attack has a counter.

| Item | Action | Counter |
| --- | --- | --- |
| Nitro | A 2 s burst faster than drift boost. Bursts do not stack. | — |
| Missile | 35 damage. Forward chases the next car ahead along the track. Backward or with nobody ahead it flies straight. | Shield, Shockwave, one Bolt or a Mine in its path. |
| Bolts | Three straight shots, 15 damage each. One per tap, forward or backward. Walls stop them. | Dodge or Shield. |
| Mine | 40 damage. Drop behind or throw ahead. Lasts 30 s. | Steer around it, Shield or Shockwave. |
| Shockwave (Barge) | 15 damage. Shove cars within about 10 m and destroy incoming attacks. | Keep your distance or use Shield. |
| Storm | 25 damage. Place three lightning patches ahead of the leading car, visible 1.2 s before striking. A hit also slows the car for about 2 s. Anyone can fire it, including the leader, who can also be hit. | Weave through the patches or use Shield. |
| Shield | Block attacks for 5 s. Bumps still apply. | — |
| Repair | Restore 50 health up to 100. | — |

## Inventory and race rules

- Hold three items. Duplicates are allowed. A car with three items drives past pickups without consuming them.
- Fixed rows in the map file show each pickup's icon. Each pickup returns after 3 s. Adding pickups must leave `trackVersion` unchanged.
- Wrecks clear the car's power-ups. Keep smoke below 30 health, 3 s wreck time, full-health forward respawn on the centreline and 2 s protection. Walls only slow the car.
- Own attacks never hurt the owner except Storm. Finished cars cannot attack or be hit. Remove a departing player's shots and mines. Rematch clears all combat state.
- Give trailing cars gentle speed help. Rivals can see a car's held items, Shield and Nitro.

## Controls and feedback

Tap a slot icon to select it. Tap Fire to fire forward or swipe down on Fire to fire backward. Fire on release or immediately when the swipe crosses the threshold, once per gesture. Use E forward, Q backward and Tab to switch. Keep the road clear and leave room for steering. Preserve steering and drift button sizes and driving feel. Warn of incoming attacks with direction, sound and vibration where supported. Use clear original neon effects and sounds.

## Network and test mode

The host decides who gets a pickup. The attacked player's phone decides whether it was hit. Apply each hit once. Show the shooter's own shot instantly and simulate shots from fire events without streaming their positions. Preserve the lobby, joining, ICE settings and driving. Do not add a relay or services.

Only `?testmode=1` enables the hidden solo combat mode. Include a few slow targets, no competitive AI or best-lap records. Normal solo time trial stays unchanged.

## Rounds

1. **Codex, v0.6.0** — Save this plan. Implement pickups, three slots, controls, hit and health handling, Missile, Mine, Shield, warnings and test mode. Only these three items spawn. Include their sounds and effects. Leave room for the other five.
2. **DeepSeek, v0.6.1** — Nitro, Repair, Bolts, Shockwave, Storm, catch-up, sounds and effects.
3. **Codex, v0.6.2** — Review all eight, test with four players, balance and fix defects.
4. **Later, Codex** — Graphics polish.

## Testing

Run every applicable check for the current round.

- Run `node tests/net-sim.mjs`, `node tests/join-retry.mjs` and `node tests/combat.mjs`. Cover each built power-up and counter, damage, contested pickup, full slots, wreck and respawn, mid-attack departure and rematch.
- With 50, 150 and 300 ms delays and packet loss, compare final health on both peers.
- Test two players in a real browser. Fire both directions, see warnings and check console errors.
- Check 844×390 and 667×375 landscape in Far, Near and Driver for clear road and non-overlapping buttons. Measure frame time with many effects on High and Low.
- Recheck solo lap and best lap, drift, cameras, settings, sound, shared link, lobby absence and rejoin. Stop any server started for tests.

## Report

For Round 1 write `docs/reports/v0.6.0-codex.md`. Mark every check Pass, Fail or Not tested. State how it was checked, measured numbers and why anything was untested. Never claim a pass without running the check. List changed files, known problems, chosen starting values and what Round 2 must recheck. Commit locally after each working step. After checks pass, set the round version and push main without force.
