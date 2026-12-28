# Wreck Rush

Mobile-first 3D combat racing game for 2-4 friends, inspired by the arcade combat-racing genre. All names, art, tracks and sounds are original. No real car brands.

## Working rules
- Build only the task you are asked for. Do not start the next one.
- Change only what is requested. Never remove working features.
- Read only the files you need. Edit files in place; do not rewrite unchanged files.
- Follow Testing and Report below. Stop any server you start.
- Keep replies short: what changed, how to test, anything unfinished. Do not paste code into chat.
- Be honest about what you could not test.
- Commit locally after each working step. After checks pass, bump VERSION in js/config.js and push to origin main. Never force push. If the push fails, do not retry or work around it; tell the user.

## Testing
Run every applicable check in [the combat plan](docs/powerups.md#testing), including syntax and imports, all three Node suites, delayed and lossy health agreement, two-player browser firing and warnings, console errors, all cameras at both landscape sizes, High/Low frame time under effects and the listed regressions.

## Report
Follow [the report requirements](docs/powerups.md#report). Record Pass, Fail or Not tested for each check, method, measurements and reasons for untested checks, changed files, problems, tuning choices and next-round checks. Never mark an unrun check Pass.

## Priorities
Smooth and quick to respond, lowest practical latency, quality over quantity, fun over realism.

## Tech
- Plain HTML, CSS and JavaScript ES modules. No build step, no framework, no physics library, no server of our own.
- Three.js (3D) and PeerJS (multiplayer) from a CDN, pinned to exact versions.
- Hosted on GitHub Pages from the repo root. Use relative paths only.
- Repo: https://github.com/neokami98/wreck-rush
- Live link: https://neokami98.github.io/wreck-rush/

## Files
index.html, style.css, and in js/:
config.js (every tunable number and VERSION), main.js (menu, lobby, screens, pause, settings, hint), input.js (touch and keyboard), car.js (driving, health, respawn), track.js (builds any map from its data: shape, walls, checkpoints, pickup points), maps/ (one data file per map), modes/race.js (race rules), modes/mp.js (online session: host star, lobby, join, countdown, standings, finishers, results), modes/mp-rules.js (pure online rules: state encode/decode, RemoteTrack prediction, ContactResolver bumps), net.js (PeerJS wrapper + negotiated fast car-state channel), powerups.js (fixed-step combat, inventory and solo targets), combat-view.js (pooled Three.js combat visuals), render.js (scene, camera views, remote cars, effects, graphics quality), hud.js (HUD, minimap, overlays, lobby, results, settings panel), audio.js (Web Audio synth: engine, effects, music).
Create a file only when it is needed.
More maps and modes will be added later: keep map data, mode rules, cars and power-ups separate.

## Style
3D low-poly, neon at dusk. Simple fake glow, no real-time shadows, no heavy post-processing.

## Performance
- Target 60 fps on a mid-range phone. Never trade response or 60 fps for looks.
- Cap device pixel ratio (High: 2, Low: 1).
- Fixed 60 Hz physics step with interpolated rendering, so 90/120 Hz screens drive the same.
- Avoid creating objects every frame.
- Graphics quality High/Low (default High), chosen in Settings and remembered. Low uses pixel ratio 1, hides distant scenery (mountains, skyline, floating crystals, rocks), cuts particles (no drift smoke, ~30% sparks/boost trail) and turns speed streaks off.

## Controls (landscape)
- The car accelerates by itself.
- Left thumb: steer left and right. Right thumb: drift/brake, fire, three power-up slots.
- Steer buttons are compact, bottom-left, and must not cover the road. Their invisible touch area is larger than what is drawn.
- Drift/brake with steering drifts. Drift/brake alone slows; held at standstill, it reverses.
- Tap a slot to select. Fire forward on release or backward immediately on crossing the downward swipe threshold.
- Laptop testing: arrows/WASD steer and brake, Space drift, E fire, Q fire backward, Tab switch, C camera view, Esc pause.
- Typing: while a text field (input, textarea, contenteditable) is focused, game keys are ignored so Q/W/E/A/S/D, Space, Tab and arrows type normally. Settings sliders (range inputs) are not text fields. A text field taking focus clears held driving keys, and driving keys work normally again after leaving it.
- Touch: small camera and pause buttons in the HUD next to fullscreen. Camera view and graphics can also be picked in Settings.
- Multi-touch must work. Block page scroll, zoom and text selection. Respect screen safe areas. Touch-dragging a settings slider must work (the global touchmove block leaves sliders alone).
- Show "rotate your phone" in portrait. Keep the screen awake during a solo race (released when paused or finished) and for host and guests in online lobby, waiting lobby, countdown, race and results; re-request it when the page becomes visible again and release it on leaving to the menu. Fail silently if wake lock is unsupported. Offer fullscreen where supported.
- Pause (Resume, Restart, Settings, Menu) freezes the race clock, physics and engine sound. Solo only.
- Online pause cannot freeze a multiplayer race: the menu is titled RACE MENU and offers Resume, Settings and Leave race only (no Restart, no Menu). The race keeps running while it is open; the local car ignores steering/brake input until Resume/Enter/Esc. Settings opened from it stays online and closing Settings returns to the pause menu.
- Settings panel opens from the menu and the pause screen. During a race it stays paused; closing Settings returns to the Pause screen. Esc closes Settings first. Enter does not start/resume while Settings is open.
- Show a short skippable first-race hint once (steer with left thumb, hold right to drift, release to boost).

## Handling
Forgiving grip, easy and satisfying drifts, no spin-outs. Cameras widen their view at speed. Fresh impacts bounce inward and preserve a slide along the rail. Scraping still costs noticeable speed. Riding a wall must never be faster than a clean line.
- Base top speed 36 m/s (~130 km/h) in `CONFIG.car.topSpeed` (Round 2 speed-loss rebalance; steering, drift and boost values are unchanged).
- Drift boost is much stronger than v0.3 and clearly felt: +11.9 m/s for 0.7 s (`driftBoostSpeed`, `driftBoostTime`, `driftBoostAccel` 14), cap ~47.9 m/s, with a stronger FOV kick and effects.
- Steering and drift values (`turnRate`, `turnFalloff`, `grip`, `driftGrip`, `driftTurnMul`, …) were tuned earlier and the steering/drift feel was approved on a phone. Do not change it unless asked. Do not change button sizes or wall slowdown (`wallScrub`, `wallScrapeDrag`, etc.).
- Combat hits also cost speed with a short jolt, camera shake and no loss of control; see [combat rules](docs/powerups.md). Catch-up adds up to 10% top speed at 150 m behind the leader, none within 25 m. Slow, Nitro and catch-up ride in the fast car state for remote prediction.

## Camera views
- Three views cycled by the camera button or `C`: Far (default chase), Near (closer chase, road ahead stays visible), Driver (cockpit). Far and Near are unchanged from v0.3.
- Driver view: eye just behind the windscreen; a full-width dashboard runs along the bottom of the screen, the bonnet sits ahead in the player's car colour (accent stripes and glow nose), and a low, partly hidden steering wheel at bottom centre turns with steering. The speed readout sits on the right half of the dashboard (bottom around 70% width), clear of the wheel, road, bonnet centre and touch controls. Road ahead stays clear; steering, drift and fire buttons stay fully visible and usable.
- A brief toast shows the view name when cycled with the button or `C`. The view can also be picked in Settings (Far / Near / Driver) and is remembered (localStorage).
- Cameras have gentle shake on hits/boost and an FOV change with speed, boost and drift (chase `boostFovAdd` 7; driver keeps horizontal FOV constant across screen shapes).

## Speed streaks
- Camera-space radial streaks near the screen edges only (outer band, top and sides), never across the road centre, the car, the bonnet or the dashboard/wheel.
- At normal top speed only a few faint streaks fade in (from `normalMinShare` 0.82 of top speed); during drift boost the full burst shows, brighter, longer and faster. Tunables in `CONFIG.speedFx`. Off on Low graphics.

## Sound and music
- Web Audio only (js/audio.js), no audio files: synth engine pitch follows speed, drift hiss, wall scrape, drift-boost whoosh, wall hit, lap and finish chimes; online adds car-to-car bump thud (`onBump`), wreck crunch (`onWreck`) and 3-2-1-GO beeps (`onCountdown`).
- Driving synth music loop, raised and balanced so it is clearly heard at full speed (v0.4: music bus `musicLevel` 0.5; engine, drift and scrape gains lowered to 0.02–0.05 / 0.075 / 0.06). Boost, hit and chime effects stay prominent.
- Settings has Music and Effects volume sliders (0–100%, 0 = OFF) instead of on/off toggles, remembered in localStorage (`wr_music_vol_v1`, `wr_sfx_vol_v1`; old v0.3 `wr_music_on_v1` / `wr_sound_on_v1` are read once for migration). Audio starts on the first tap or key press and is silent when the tab is hidden.
- Synth levels and BPM live in `CONFIG.audio`.

## Race
- 3 laps, each about 52–56 s for a clean driver on the main road (about 3 minutes in total). 1 car, 4 colours. No AI opponents in V1.
- Track (`js/maps/neon-loop.js`, trackVersion 4): closed loop, 2141.6 m main loop, half-width 9.1 m (wide enough for 4 cars side by side), varied corners worth drifting, a chicane and one shortcut. The shortcut is 345.4 m, half-width 5.7 m, leaves the main road at s≈1523 m and rejoins at s≈1967 m (444 m main span) with about 40 m minimum centreline radius. Track version was bumped to 4 for the v0.6.1 36 m/s top speed so old best laps reset.
- Shortcut rules: wider and gentler entry/exit so a new player can take it at speed without braking; a clean run still saves time at 36 m/s, a scraping run saves little or nothing (loses time). A warning sign sits at least 3 s before the turn at top speed (138 m ≈ 3.83 s at 36 m/s), glowing amber arrows lead into it on the road from 120 m before the fork (≈ 3.33 s), and a lit gate marks the entrance. Keep the split/join free of hard-edged patches and keep arches clear of the mouths. Tune by simulation, not guesswork.
- Lap counting uses ordered checkpoints, so cutting and reversing cannot count. The shortcut is a valid route with its own checkpoint handling.
- Finish screen shows total time, race best lap and all-time best lap. Bump `trackVersion` in map data whenever the track changes so stored best laps reset. Old best laps are per map id + track version (`wr_best_lap_<mapId>_v<trackVersion>`); the v0.4 track is v3, so v0.3 best laps no longer show.
- Solo time trial for practice and testing.

## Online race (v0.6.1)
- Menu: Solo, Host, Join. Nickname (10 chars, remembered in `wr_nickname_v1`, blank names assigned Racer 1–4 by host slot); same colour picker as solo. Host gets a 4-character room code (alphabet `ABCDEFGHJKMNPQRSTUVWXYZ23456789`, no ambiguous 0/O/1/I/L). PeerJS id is `wreckrush-neon-` + code; show the code, never the raw id.
- Lobby: player rows with name, car colour, READY/NOT READY/NEXT RACE, HOST badge (the host row shows the badge only, not also "· HOST" after the name), and smoothed fast-channel RTT in ms with Direct or Relay for each host link. Refresh every `rosterMs`. Leave the route blank if selected ICE candidate stats are unavailable. Guests pick a free colour and tap READY/CANCEL READY. Host START is enabled only with 2-4 players and every guest ready (host need not be ready); host leaving returns guests to the menu. Guests can LEAVE from the lobby/results; host leaving the results returns guests to the menu too.
- Host lobby Share code uses Web Share with "Join my Wreck Rush race! Code: XXXX" and https://neokami98.github.io/wreck-rush/?room=XXXX. Fall back to copying both and showing "Copied". Link previews describe the neon arcade racer for up to four players with room codes.
- A single valid room parameter opens the normal Join screen and submits the saved name and colour automatically. Accept exactly four characters from the room alphabet, ignoring case. Ignore malformed or duplicate parameters. Remove a used room parameter with history.replaceState before joining, preserving other parameters and the fragment. Ready stays manual.
- Join wait has a 60 s budget (`joinAttempts` 3 × `joinTimeoutMs` 20000). Ordinary timeouts use up to three attempts. Retry service/network errors with backoff within that same budget and show the exact PeerJS type on final failure. Wrong code, full room, version mismatch and missing library fail immediately. Close the previous attempt before each retry and ignore late callbacks. BACK cancels all retries. Show elapsed seconds and the current attempt.
- A guest joining mid-race waits in the lobby ("RACE IN PROGRESS — YOU WILL JOIN THE NEXT RACE", NEXT RACE tag, READY hidden) until the host starts a rematch.
- Start: synced 3-2-1-GO! countdown (`countdown` 3 s, `countdownLeadMs` delivery margin, guest clock offset from host ping/sync messages). Cars start on a 2x2 grid behind the line (`grid.slots`, `back` 9 m, `rowSpacing` 5.6 m, `side` 2.8 m); slots follow num order (host 0 front-left). 3 laps on the same track, each phone drives its own car. HUD shows health bar, live position (e.g. 2nd/4), countdown, lap toast for own car, "NAME LEFT/LOST CONNECTION" toasts.
- Finish: each phone's race rules decide its own laps/finish; a finished car coasts (no input) and sends its total + lap times on the reliable channel. Results appear `finishGrace` 30 s after the first finisher or when everyone has finished; anyone still racing is DNF. Results list place, colour, name, total time or DNF. Host sees REMATCH (returns everyone to the lobby); guests see "Waiting for the host to start a rematch…".
- Host registration is separate from player links. After registration, handle signalling errors, disconnected and close events. Reconnect with the same ID, recreate a destroyed peer and retry a taken ID with capped exponential backoff. On visibility return refresh signalling with disconnect and reconnect even if it looks open, without overlapping a pending registration. Show "Reconnecting room..." until open. Keep working player links and race state.
- No expiry in the lobby, waiting lobby or results. After 10 s of silence mark a guest Away and show Remove to the host. A broken link without goodbye marks Away immediately. Reserve the slot, name, colour and ready flag. Block Start and Rematch until everyone returns or is removed. Guests see "Host is away - m:ss" with Leave available.
- Outside active racing, a guest who receives nothing on either channel for `silentMs` tears down the link and peer even when sends succeed. Check immediately on visibility return. Keep the lobby or results and Away timer visible while retrying the same code indefinitely with backoff, including not-found, timeout and service errors. Never overlap attempts. Leave, goodbye and removal stop retries.
- Each join generates a private random token, reused for that join's attempts and returns. Never include it in rosters or match by name. On resume replace even an apparently open old link. Check link identity and attempt number, acknowledge welcome, and reject removed tokens. A returning racer stays on results until Rematch.
- Send reliable goodbye on Leave and non-persisted pagehide, never on minimise. Host goodbye returns guests to the menu. Guest goodbye frees the slot. During countdown and racing the 10 s silence rule and link-close removal still apply to active racers. Waiting guests remain exempt.

## Damage and bumps (v0.5.1)
- 100 health, HUD bar. Normal solo stays at full health. Walls only slow. See [combat rules](docs/powerups.md) for attacks, counters and hidden test mode.
- Two collision circles per car (`bump.radius` 1.02, `circleOffset` 0.95). Each phone separates its own car by up to 0.2 m per fixed step. Closing hits deliver a capped kick over 0.15 s. Sideways motion decays independently of tyre grip. Light rubbing only separates the cars. Use the rotated body footprint for rail clearance, redirect trapped overlap along the rail and cancel any remaining outward shove on impact.
- Rammer: whoever closes faster; closer than `rammerMargin` 0.6 m/s or `rammerMarginShare` 8% of closing speed (whichever is larger) is a head-on. Closing speed ≥ `solidSpeed` 5 m/s: victim 4 (`victimSolidDamage`), rammer 0. ≥ `hardSpeed` 12 m/s: victim 10 (`victimHardDamage`), rammer 5 (`rammerHardDamage`). Head-on: both take the victim value. A pair must separate by `releaseGap` beyond contact and wait at least `pairCooldown` 1 s between damaging hits. No damage in the first 3 s or while protected.
- Both phones predict local contact effects and impulse immediately. Report every qualifying impact reliably, even if the rammer takes zero damage. The host accepts the first report referencing the previous pair ID in this race and sends both owners one numbered hit with mirrored roles and normals. Each owner applies damage once. A missed contact also gets its shove and effects on confirmation.
- Effects: closing ≥ `fxSpeed` 2.2 m/s triggers sparks, impact sound and small camera shake on both phones (per-pair `fxCooldown` 0.3 s; Low graphics cuts sparks to ~30%). Below `health.low` 30 the car smokes (local and remote). At 0: wreck burst + sound, car hidden/wrecked for `wreckRespawn` 3 s, then respawns on the nearest centreline point facing forward with full health and `protection` 2 s of flashing protection (no damage dealt or taken).

## Power-ups and attack damage
Follow [docs/powerups.md](docs/powerups.md) for the approved rules, values and round order. Racing has three slots. All eight items are in racing from v0.6.1: Nitro, Repair, Missile, Bolts, Mine, Shockwave (Barge), Storm and Shield. Adding or moving pickups leaves `trackVersion` unchanged; bump it only for track or speed/record changes. Round 2 includes hit speed loss, 1.5 s attack protection after Missile/Mine/Storm, 36 m/s top speed, readable pickup icons, catch-up, and all eight items on track and in `?testmode=1`. Round 3 builds competitive computer drivers.

## Networking
- Star layout: friends connect to the host; the host relays. PeerJS 1.5.5 (exact version, CDN script tag setting `window.Peer`) is only used for signalling and the reliable lobby/event channel.
- Both Peer constructors use `CONFIG.multiplayer.ice`, the pinned PeerJS defaults. Keep Google STUN, both PeerJS TURN hosts and unified-plan.
- Each phone owns its movement and health. The host decides the lobby, picks, countdown time, shared hit IDs, pickups, positions, finishers and results.
- Reliable combat events are scoped to race.startAt. The host orders pickup grants by spawn generation. Owners fire immediately and simulate projectiles from the launch event. The target checks contact and protection. The host consumes each shot on its first claim, then the owner applies damage and shares health. The hit car's phone applies the jolt, hit effect and speed loss immediately; health waits for host confirmation and is applied once. Keep projectile positions off the network.
- Car states 20-30 times a second (`stateHz` 25): a second WebRTC data channel created on PeerJS's underlying `peerConnection` with `negotiated: true`, `ordered: false`, `maxRetransmits: 0` (label `wr-fast`, id 7). Check the channel properties on creation. The host immediately forwards accepted states with their original host-clock timestamps. Drop stale sequences, older timestamps and packets from another race. Progress rides in the same packets.
- RemoteTrack replays the same car and rail physics from source time, including both network hops, with slow, Nitro and catch-up speed state included in each fast state. The horizon adapts to packet age and jitter up to 0.52 s. Blend corrections in world space except wreck transitions and large jumps. Rendering and contact share the same pose. Skip stale contacts.
- Fast ping/pong measures RTT. Clock estimates use fast probes and reliable sync/syncAck. Net stats in Settings defaults off (`wr_net_stats_v1`). The online HUD shows host-link ping and route (worst ping on host), highest remote timing jitter and correction size.
- Reliable messages include lobby/roster, pick, sync, start, standings, finished, leave, bump/hit, and closed/removed events.
- Run `node tests/net-sim.mjs` for the seeded guest-to-guest comparison at 50/150/300 ms RTT per host link, jitter and 5–30% fast loss per hop, hit agreement and rail escape. Run `node tests/join-retry.mjs` for room URL parsing, join errors and deadlines, clean teardown, repeated silent link failures without close events, same-code host recovery, reserved slots, Remove, goodbyes, results and the race timeout.
- Refuse a join if VERSION differs or the room is full. Show VERSION on the menu, HUD and join errors.
- `js/modes/mp.js` (MpSession) is transport- and clock-injectable; keep it free of DOM/PeerJS so the Node simulation can run the same session code over a fake network (`opts.net`, `opts.now`, `opts.track`).

## Batches (V1)
1. Driving: car, track, touch and keyboard controls, camera views, speed, lap timer, Web Audio sound/music, pause, GitHub Pages. (Built; now being improved.)
2. Multiplayer race: host, join code, lobby, synced cars, countdown, laps, positions, results, rematch. (Built in v0.5, plus health and bump damage.)
3. Combat and polish: power-ups, health, wreck and respawn, sound, effects, menus, time trial.

## After V1 (do not build yet)
1. A second race map.
2. Battle mode: compact arena, 3-minute round, points for damage plus a bonus per wreck, wrecked cars respawn, highest score wins.
3. Competitive AI opponents.
4. More maps.
