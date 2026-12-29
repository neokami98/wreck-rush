# Wreck Rush racing combat

This is the approved racing and shared combat spec. Build only the current approved round. Aim for competitive, compelling and replayable original arcade combat, premium 3D presentation and the lowest practical latency. See [AGENTS.md](../AGENTS.md) for the V1 arena, graphics and overall gameplay acceptance requirements. Protect 60 fps on mid-range phones. Pool objects and avoid per-frame allocation. All numbers are starting values. Keep tunables in `js/config.js`.

## Power-ups and counters

Each car has 100 health. Every attack has a counter. Top speed is 36 m/s; steering, drift, drift-boost and wall values stay unchanged.

| Item | Action | Hit speed loss | Counter |
| --- | --- | --- | --- |
| Nitro | A 2 s burst faster than drift boost. Bursts do not stack. | — | — |
| Repair | Restore 50 health up to 100. | — | — |
| Missile | 35 damage. Forward chases the next car ahead along the track. Backward or with nobody ahead it flies straight. | 40%, held about 1 s | Shield, Shockwave, one Bolt or a Mine in its path. |
| Bolts | Three straight shots, 15 damage each. One per tap, forward or backward. Walls stop them. | 15%, held about 1 s | Dodge or Shield. |
| Mine | 40 damage. Drop behind or throw ahead. Lasts 30 s. | 60%, held about 1 s | Steer around it, Shield or Shockwave. |
| Shockwave (Barge) | 15 damage. Shove cars within about 10 m and destroy incoming attacks. | 25%, held about 1 s | Keep your distance or use Shield. |
| Storm | 25 damage. Place three lightning patches ahead of the leading car, visible 1.2 s before striking. A hit also slows the car for about 2 s. Anyone can fire it, including the leader, who can also be hit. | 40%, held 2 s | Weave through the patches or use Shield. |
| Shield | Block attacks for 5 s, including damage and slowdown. Bumps still apply. | — | — |

- Current v0.6.1 baseline: hits cost speed without taking away control. Each hit gives a short jolt and camera shake, cuts current speed by the listed share, cancels any drift boost or Nitro, and holds the speed cap reduced by the same share for about 1 s (Storm 2 s). Shield blocks damage, slowdown and Shockwave's shove. Preserve these baseline values until competitive playtests justify a controlled and documented change. The separately approved combat-feel refinement below adds physical feedback and recovery, not immediate arbitrary stat changes.
- After a Missile, Mine or Storm hit the car gets 1.5 s of protection from all attacks. Bolts and Shockwave do not grant this protection.
- On the hit car's own phone, apply the jolt, hit effect and speed loss immediately. Health still follows host confirmation, and a hit is never applied twice.
- Nitro, drift boost and catch-up are carried in the car physics and in the fast car state, so other phones predict speed changes without jumps. Bursts do not stack (the faster burst wins); catch-up adds up to 10% to the base top speed only.
- Catch-up: no extra speed within 25 m of the leader, rising evenly to the full 10% at 150 m behind.

## Combat and racing refinement • v0.6.3

After two v0.6.2 phone races the owner provisionally accepted AI competition and control response. Missile impact and the overall combat experience were still too light. [The v0.6.3 report](reports/v0.6.3-codex.md) separates desktop measurements from open playtest questions.

Use the existing speed losses, damage and timers above. An unblocked attack now adds a world-space velocity and briefly deflects travel relative to heading. Normal tyre grip immediately recovers the slip. The rail cancels outward pressure and the strongest permitted resultant velocity is one full Shockwave. Wreck and reset clear it. Attack velocity is independent of bump decay. When present, send its two signed components in hundredths of a metre per second after the usual 26 fast-state fields. An ordinary packet clears them. Both prediction and owner step the same Car.

Trigger the target reaction immediately once per shot or area victim. Apply health on host confirmation. Suppress the repeated local effect, show a shooter confirmation or denial and distinguish a successful interception. Warnings have HUD priority. A single Storm cast should sound once while weaving between its patches. Shield and protection flashes do not impart recoil. Suspension and camera responses, pooled flashes, shards and trails, synthesized audio and vibration never decide contacts or damage.

The owner's Dec 29, 2026 mobile playtest found improved pickup collection but insufficient competition and physical combat feel. Current test targets and primarily speed/health-based hits do not establish whether the full racing combat is enjoyable. After establishing the performance baseline and introducing credible competitive opponents, improve and test attack feedback using Wreck Rush's own original design:

| Attack | Intended feel and consequence |
| --- | --- |
| Missile | Weighty directional impact and recoverable vehicle instability, with noticeable lost momentum |
| Bolts | Distinct, smaller sharp impacts on successive hits |
| Mine | Powerful directional and upward recoil, with bounded vehicle motion and a fair recovery |
| Shockwave | Strong, readable outward displacement, body movement and defensive counter feedback |
| Storm | Electrical disruption, vehicle shudder and meaningful deceleration |
| Shield | Satisfying, unmistakable blocked-impact energy feedback without unfair attack recoil |

Use bounded directional impulses, lateral/heading disturbance and recovery where suitable to the existing car/track simulation; select stable implementations using evidence. Add suspension/body roll, pitch and compression/rebound, directional camera feedback, impact sparks/debris, distinct original sound cues, damage-state readability and suitable supported vibration. Prefer clear visual feedback for effects that need not change authoritative motion; do not assume a costly full vehicle physics rewrite is required. Preserve input responsiveness, track boundaries, recoverability, counters/protection, existing damage/speed rules unless a measured change is separately approved, and the shared simulation for human and AI. Impact motion and health must agree across peers: immediately predict local effects where applicable, scope/deduplicate events, reconcile consistently, never apply a hit twice, and preserve low latency. Do not introduce permanent spin-outs, extended control loss, unavoidable stunlock or gratuitous camera shake. Tune hit effect strength, lost time and tactical fairness through competitive playtests, not imitation or guesses.

## Inventory and race rules

- Hold three items. Duplicates are allowed. A car with three items drives past pickups without consuming them.
- Fixed rows in the map file show each pickup's icon. All eight items appear on the track. Pickup icons are large enough to read from at least 100 m. Each pickup returns after 3 s.
- Wrecks clear the car's power-ups. Keep smoke below 30 health, 3 s wreck time, full-health forward respawn on the centreline and 2 s protection. Walls only slow the car.
- Own attacks never hurt the owner except Storm. Finished cars cannot attack or be hit. Remove a departing player's shots and mines. Rematch clears all combat state.
- Rivals can see a car's held items, Shield and active Nitro.
- Pickup, hit and power-up logic must work for any car, whether driven by a person or a computer.

## Controls and feedback

Tap a slot icon to select it. Tap Fire to fire forward or swipe down on Fire to fire backward. Fire on release or immediately when the swipe crosses the threshold, once per gesture. Use E forward, Q backward and Tab to switch. Keep the road clear and leave room for steering. Preserve steering and drift button sizes and driving feel. Warn of incoming attacks with direction, sound and vibration where supported. Use clear original neon effects and sounds.

## Network and test mode

The host decides who gets a pickup. The attacked player's phone decides whether it was hit. Apply each hit once. Show the shooter's own shot instantly and simulate shots from fire events without streaming their positions. Preserve the lobby, joining, ICE settings and driving. Do not add a relay or services.

Only `?testmode=1` enables the hidden practice range. Include a few slow targets, no competitive AI or best-lap records. All eight items appear on the track and are usable there. Normal solo time trial stays unchanged. Round 3 adds a separate competitive solo race mode and optional online AI as specified in AGENTS.md; one to four humans and AI fill a configurable six-racer starting target, with larger capacities to be tested and validated, not assumed.

## Rounds

1. **Codex, v0.6.0** — Save this plan. Implement pickups, three slots, controls, hit and health handling, Missile, Mine, Shield, warnings and test mode. Only these three items spawn. Include their sounds and effects. Leave room for the other five. (Done.)
2. **DeepSeek, v0.6.1** — Hit speed loss and jolt, 36 m/s top speed with a new track version, larger readable pickup icons, catch-up, Nitro, Repair, Bolts, Shockwave, Storm, all eight items on track, held-item and Nitro visibility, sounds and effects. Record measurements and check the shortcut still saves time.
Before Round 3 independently profile the v0.6.1 baseline and investigate long frame intervals. Owner has playtested v0.6.1, but speed and meaningful combat balance remain unverified with passive targets.

3. **Codex, v0.6.2** — Competitive computer drivers and scalable race grid using shared car and power-up logic. Review combat for bots. Initial six total racers with AI enabled. Online still needs two or more humans. Only the host owns AI cars and fires from their inventory. Use the shared race address count for attack IDs, mask and pair storage. See [Round 3 report](reports/v0.6.2-codex.md). No unvalidated larger player-facing limits. Targeted combat-feel work may be combined in this batch where specifically scoped; otherwise complete the combat-feel refinement after competitive AI and before the harder-track balance phase.
4. **v0.6.3** — Combat and racing response baseline.
5. **v0.6.4** — [Performance and multiplayer reliability foundation](reports/v0.6.4-codex.md). Keep the existing combat rules. Use direct WebRTC, check host absence, freeze attack clocks during synchronized holds and void unsafe matches. Retain generation and race checks across pauses and rematches. No relay, backend or additional expenditure.
6. **v0.6.5** — Premium combat and HUD refinement.
7. **v0.7.0-A then v0.7.0-B** — Upgrade track architecture before the advanced circuit. Review the eight items, speed, shortcuts, tactics, catch-up and four-human racing on the new course.
8. **Arena, full premium graphics, final optimization and production acceptance** — All remain mandatory in V1. Validate racing and arena under sustained combat on Android and iPhone. See [the roadmap](../AGENTS.md#v1-roadmap-and-release-gates).

## v0.6.5 presentation

See the [v0.6.5 report](reports/v0.6.5-codex.md). Separate the actionable threat from pickup and outcome receipts. A victim's immediate impact is a prediction. Show an attacker hit only on the existing ordered impact, suppress duplicates and report projectile expiry only after the reporting grace interval. Keep damage, counter rules, attack protection, timings, simulation and the network protocol independent of rendering, input preferences and volume. SAFE denotes respawn protection and GUARD denotes temporary attack protection. Shield has its own timer.

The Missile uses a bright core, moving coils, coloured wake and short directional shatter. Other items reuse bounded strokes for distinct patterns. All effects and Web Audio synthesis are original project code. DEC-13 covers input latency, comparable frame tails, CPU and GPU work where observable, allocation bounds, idle activity and sustained device heat. Keep later track architecture, original course, arena, graphics and production gates separate.

## Testing

Run every applicable check for the current round.

Follow the [browser and Node reproduction guide](../tests/README.md). Check direct WebRTC failures, interrupted and resumed races, active-only frame sampling, monitor overhead and first-use resources alongside the regressions below.

- Run `node tests/net-sim.mjs`, `node tests/join-retry.mjs`, `node tests/combat.mjs` and `node tests/ai.mjs`. Cover each built power-up and counter, damage, speed loss, protection, contested pickup, full slots, wreck and respawn, mid-attack departure and rematch.
- With 50, 150 and 300 ms delays and packet loss, compare final health on both peers. Measure remote-car position error while a car is slowed and while Nitro is active.
- Measure seconds lost per hit type, clean lap time at the new top speed, and that the shortcut still saves time.
- Test two players in a real browser. Fire both directions, see warnings and check console errors.
- Check 844×390 and 667×375 landscape and a desktop viewport in Standard, Close, Wide and Driver for road visibility and non-overlapping buttons. Inspect pickups at 100 m. Test simultaneous touch, camera preferences, Shake and Motion, frame-time tails under High and Low effects and cleanup on restart.
- Recheck solo lap and best lap, drift, cameras, settings, sound, shared link, lobby absence and rejoin. Stop any server started for tests.
- For the combat-feel refinement, test each attack's directional impulse/reaction, recovery, boundary safety, impact strength, lost time, Shield/counter/protection, overlapping attacks, wreck/respawn and once-only local/remote application under latency and loss. Assess responsiveness, feedback clarity and fairness in competitive solo and mixed human/AI races; report genuine player feedback separately from deterministic technical checks. Recheck full course races and all eight power-ups under sustained load, and record frame-time tails and worst intervals as well as averages. Complete the gameplay acceptance gate in AGENTS.md before declaring V1 finished.

## Report

Round 2 is documented in the historical `docs/reports/v0.6.1-deepseek.md`; do not rewrite prior test evidence. For each subsequent approved batch create a corresponding versioned report. Mark every check Pass, Fail or Not tested. State how it was checked, measured numbers and why anything was untested. Never claim a pass without running the check. List changed files, known problems, chosen starting values and what Round 3 must recheck. Commit locally after each working step. After checks pass, set the round version and push main without force.
