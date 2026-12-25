# Wreck Rush

Mobile-first 3D combat racing game for 2-4 friends, inspired by the arcade combat-racing genre. All names, art, tracks and sounds are original. No real car brands.

## Working rules
- Build only the batch you are asked for. Do not start the next one.
- Change only what is requested. Never remove working features.
- Read only the files you need. Edit files in place; do not rewrite unchanged files.
- Keep replies short: what changed, how to test, anything unfinished. Do not paste code into chat.
- Be honest about what you could not test.
- After each working change: bump VERSION in js/config.js, commit, and push to origin main. Never force push.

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
config.js (every tunable number and VERSION), main.js (menu, lobby, race, results), input.js (touch and keyboard), car.js (driving, health, respawn), track.js (track shape, walls, laps, pickup points), powerups.js, net.js (host, join, messages), render.js (scene, camera, effects), hud.js, audio.js.
Create a file only when a batch needs it.

## Style
3D low-poly, neon at dusk. Simple fake glow, no real-time shadows, no heavy post-processing.

## Performance
- Target 60 fps on a mid-range phone. Cap device pixel ratio.
- Fixed 60 Hz physics step with interpolated rendering, so 90/120 Hz screens drive the same.
- Avoid creating objects every frame.

## Controls (landscape)
- The car accelerates by itself.
- Left thumb: steer left and right. Right thumb: drift/brake, fire, two power-up slots.
- Drift/brake with steering drifts. Drift/brake alone slows; held at standstill, it reverses.
- Tap fire: shoot or use forward. Swipe down on fire: backward. Tap the other slot to switch.
- Laptop testing: arrows/WASD steer and brake, Space drift, E fire, Q fire backward, Tab switch.
- Multi-touch must work. Block page scroll, zoom and text selection. Respect screen safe areas.
- Show "rotate your phone" in portrait. Keep the screen awake during a race. Offer fullscreen where supported.

## Handling
Forgiving grip, easy and satisfying drifts, no spin-outs. Chase camera widens its view at speed. Walls slide the car along rather than stopping it dead.

## Race
- 1 polished closed-loop track, 3 laps. 1 car, 4 colours. No AI opponents.
- Lap counting uses ordered checkpoints, so shortcuts and reversing cannot count.
- Lobby: Host gets a short code; friends choose Join and enter it. Everyone picks a colour and taps Ready; host starts.
- Synchronised 3-2-1 countdown. After the winner finishes, others get 30 seconds. Results screen with Rematch.
- Solo time trial for practice and testing.

## Power-ups (picked up on track, hold 2)
- Boost: 2 s burst of speed
- Shot: homes on the nearest car in the fired direction, 35 damage
- Mine: dropped behind or thrown ahead, 40 damage
- Shield: blocks hits for 5 s
- Repair: +50 health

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

## Batches
1. Driving: car, track, touch and keyboard controls, chase camera, speed, lap timer, GitHub Pages ready.
2. Multiplayer race: host, join code, lobby, synced cars, countdown, laps, positions, results, rematch.
3. Combat and polish: power-ups, health, wreck and respawn, sound, effects, menus, time trial.
