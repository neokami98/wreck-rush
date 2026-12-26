# Wreck Rush

Mobile-first 3D combat racing game for 2-4 friends, inspired by the arcade combat-racing genre. All names, art, tracks and sounds are original. No real car brands.

## Working rules
- Build only the task you are asked for. Do not start the next one.
- Change only what is requested. Never remove working features.
- Read only the files you need. Edit files in place; do not rewrite unchanged files.
- Keep testing lean: syntax and import checks plus a short logic test of what changed. No elaborate browser harnesses; the user tests on a real phone. Stop any server you start.
- Keep replies short: what changed, how to test, anything unfinished. Do not paste code into chat.
- Be honest about what you could not test.
- After each working change: bump VERSION in js/config.js, commit, and push to origin main. Never force push. If the push fails, do not retry or work around it; tell the user.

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
config.js (every tunable number and VERSION), main.js (menu, lobby, screens, pause, settings, hint), input.js (touch and keyboard), car.js (driving, health, respawn), track.js (builds any map from its data: shape, walls, checkpoints, pickup points), maps/ (one data file per map), modes/race.js (race rules), powerups.js, net.js (host, join, messages), render.js (scene, camera views, shortcut guides, effects, graphics quality), hud.js (HUD, minimap, overlays, settings panel), audio.js (Web Audio synth: engine, effects, music).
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
- Left thumb: steer left and right. Right thumb: drift/brake, fire, two power-up slots.
- Steer buttons are compact, bottom-left, and must not cover the road. Their invisible touch area is larger than what is drawn.
- Drift/brake with steering drifts. Drift/brake alone slows; held at standstill, it reverses.
- Tap fire: shoot or use forward. Swipe down on fire: backward. Tap the other slot to switch.
- Laptop testing: arrows/WASD steer and brake, Space drift, E fire, Q fire backward, Tab switch, C camera view, Esc pause.
- Touch: small camera and pause buttons in the HUD next to fullscreen. Camera view and graphics can also be picked in Settings.
- Multi-touch must work. Block page scroll, zoom and text selection. Respect screen safe areas. Touch-dragging a settings slider must work (the global touchmove block leaves sliders alone).
- Show "rotate your phone" in portrait. Keep the screen awake during a race. Offer fullscreen where supported.
- Pause (Resume, Restart, Settings, Menu) freezes the race clock, physics and engine sound.
- Settings panel opens from the menu and the pause screen. During a race it stays paused; closing Settings returns to the Pause screen. Esc closes Settings first. Enter does not start/resume while Settings is open.
- Show a short skippable first-race hint once (steer with left thumb, hold right to drift, release to boost).

## Handling
Forgiving grip, easy and satisfying drifts, no spin-outs. Cameras widen their view at speed. Walls slide the car along rather than stopping it dead, but scraping costs noticeable speed: riding a wall must never be faster than a clean line.
- Base top speed 39.6 m/s (~143 km/h) in `CONFIG.car.topSpeed`.
- Drift boost is much stronger than v0.3 and clearly felt: +11.9 m/s for 0.7 s (`driftBoostSpeed`, `driftBoostTime`, `driftBoostAccel` 14), cap ~51.5 m/s (about 30% above top speed), with a stronger FOV kick and effects.
- Steering and drift values (`turnRate`, `turnFalloff`, `grip`, `driftGrip`, `driftTurnMul`, …) were tuned for the higher speed and the steering/drift feel was approved on a phone. Do not change it unless asked. Do not change button sizes or wall slowdown (`wallScrub`, `wallScrapeDrag`, etc.).

## Camera views
- Three views cycled by the camera button or `C`: Far (default chase), Near (closer chase, road ahead stays visible), Driver (cockpit). Far and Near are unchanged from v0.3.
- Driver view: eye just behind the windscreen; a full-width dashboard runs along the bottom of the screen, the bonnet sits ahead in the player's car colour (accent stripes and glow nose), and a low, partly hidden steering wheel at bottom centre turns with steering. The speed readout sits on the right half of the dashboard (bottom around 70% width), clear of the wheel, road, bonnet centre and touch controls. Road ahead stays clear; steering, drift and fire buttons stay fully visible and usable.
- A brief toast shows the view name when cycled with the button or `C`. The view can also be picked in Settings (Far / Near / Driver) and is remembered (localStorage).
- Cameras have gentle shake on hits/boost and an FOV change with speed, boost and drift (chase `boostFovAdd` 7; driver keeps horizontal FOV constant across screen shapes).

## Speed streaks
- Camera-space radial streaks near the screen edges only (outer band, top and sides), never across the road centre, the car, the bonnet or the dashboard/wheel.
- At normal top speed only a few faint streaks fade in (from `normalMinShare` 0.82 of top speed); during drift boost the full burst shows, brighter, longer and faster. Tunables in `CONFIG.speedFx`. Off on Low graphics.

## Sound and music
- Web Audio only (js/audio.js), no audio files: synth engine pitch follows speed, drift hiss, wall scrape, drift-boost whoosh, wall hit, lap and finish chimes.
- Driving synth music loop, raised and balanced so it is clearly heard at full speed (v0.4: music bus `musicLevel` 0.5; engine, drift and scrape gains lowered to 0.02–0.05 / 0.075 / 0.06). Boost, hit and chime effects stay prominent.
- Settings has Music and Effects volume sliders (0–100%, 0 = OFF) instead of on/off toggles, remembered in localStorage (`wr_music_vol_v1`, `wr_sfx_vol_v1`; old v0.3 `wr_music_on_v1` / `wr_sound_on_v1` are read once for migration). Audio starts on the first tap or key press and is silent when the tab is hidden.
- Synth levels and BPM live in `CONFIG.audio`.

## Race
- 3 laps, each about 52–56 s for a clean driver on the main road (about 3 minutes in total). 1 car, 4 colours. No AI opponents in V1.
- Track (`js/maps/neon-loop.js`, trackVersion 3): closed loop, 2141.6 m main loop, half-width 9.1 m (wide enough for 4 cars side by side), varied corners worth drifting, a chicane and one shortcut. The shortcut is 345.4 m, half-width 5.7 m, leaves the main road at s≈1523 m and rejoins at s≈1967 m (444 m main span) with about 40 m minimum centreline radius.
- Shortcut rules: wider and gentler entry/exit so a new player can take it at speed without braking; a clean run saves 2–3 s per lap (~2.5 s in simulation), a scraping run saves little or nothing (loses time). A warning sign sits at least 3 s before the turn at top speed (138 m ≈ 3.48 s at 39.6 m/s), glowing amber arrows lead into it on the road from 120 m before the fork (≈ 3.03 s), and a lit gate marks the entrance. Keep the split/join free of hard-edged patches and keep arches clear of the mouths. Tune by simulation, not guesswork.
- Lap counting uses ordered checkpoints, so cutting and reversing cannot count. The shortcut is a valid route with its own checkpoint handling.
- Finish screen shows total time, race best lap and all-time best lap. Bump `trackVersion` in map data whenever the track changes so stored best laps reset. Old best laps are per map id + track version (`wr_best_lap_<mapId>_v<trackVersion>`); the v0.4 track is v3, so v0.3 best laps no longer show.
- Lobby: Host gets a short code; friends choose Join and enter it. Everyone picks a colour and taps Ready; host starts.
- Synchronised 3-2-1 countdown. After the winner finishes, others get 30 seconds. Results screen with Rematch.
- Solo time trial for practice and testing.

## Power-ups (picked up on track, hold 2)
- Boost: 2 s burst of speed
- Shot: homes on the nearest car in the fired direction, 35 damage, able to reach a distant leader
- Mine: dropped behind or thrown ahead, 40 damage
- Shield: blocks hits for 5 s
- Repair: +50 health
Pickups sit in rows at fixed points so nobody goes without. Cars that fall behind get a gentle speed help.

## Damage
100 health. Shots, mines, hard wall hits and heavy car contact reduce it. Below 30 the car smokes. At 0 it is wrecked, respawns on track after 3 s and is protected for 2 s.

## Networking
- Star layout: friends connect to the host; the host relays.
- Each phone decides its own car's movement, health, and whether it was hit.
- The host decides pickups, countdown, positions and results.
- Car states 20-30 times a second on a second WebRTC data channel: negotiated, ordered:false, maxRetransmits:0, created on PeerJS's underlying peerConnection. Drop stale packets by sequence number.
- Fire, hit, pickup and race events on the reliable channel.
- Remote cars: about 100 ms interpolation buffer, short prediction if data is late.
- A player who drops is removed. If the host drops, the race ends and everyone returns to the menu.
- Refuse a join if VERSION differs. Show VERSION on the menu.

## Batches (V1)
1. Driving: car, track, touch and keyboard controls, camera views, speed, lap timer, Web Audio sound/music, pause, GitHub Pages. (Built; now being improved.)
2. Multiplayer race: host, join code, lobby, synced cars, countdown, laps, positions, results, rematch.
3. Combat and polish: power-ups, health, wreck and respawn, sound, effects, menus, time trial.

## After V1 (do not build yet)
1. A second race map.
2. Battle mode: compact arena, 3-minute round, points for damage plus a bonus per wreck, wrecked cars respawn, highest score wins. Adds Barge (shockwave that knocks nearby cars back) and Bolt (three unguided missiles).
3. Competitive AI opponents.
4. More maps. Shock (storms that slow the leading cars) may be added for racing.
