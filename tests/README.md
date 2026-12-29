# Wreck Rush checks

Run at the repository root with Node 24, Git, desktop Chrome with WebGL 2 and the Playwright Node package (supports routeWebSocket). No build step. Use an existing Playwright installation or install it in a separate temporary directory and set NODE_PATH to its node_modules. No runtime dependency is added. On PowerShell run

```powershell
Get-ChildItem js,tests -Recurse -Include *.js,*.mjs | ForEach-Object { node --check $_.FullName; if ($LASTEXITCODE) { throw $_.Name } }
node tests/net-sim.mjs
node tests/join-retry.mjs
node tests/combat.mjs
node tests/ai.mjs
node tests/performance.mjs
git diff --check
```

In order these test transport prediction and contact under loss, session lifetimes and recovery, shared combat rules and responses, competitive grids and races, and the diagnostic accumulator. Browser boot exercises the remaining production imports.

## Chrome

The harness intercepts static requests in isolated contexts. It reads the game from the current working directory and uses the pinned CDN scripts. For offline runs set WR_THREE and WR_PEER to absolute paths to identical local three.module.js (0.170.0) and peerjs.min.js (1.5.5). No local server is required. Local Playwright routes exchange PeerJS signalling messages. Allow native WebRTC between contexts. Chrome can still send STUN requests. Run one profile at a time.

```powershell
node tests/browser.mjs controls
node tests/browser.mjs online
node tests/browser.mjs solo 25
node tests/browser.mjs mixed 30
$env:WINDOWS='high,low'
node tests/browser.mjs stress 20
$env:MONITOR=1
$env:FINISH=1
$env:REPEAT=1
node tests/browser.mjs solo 25
```

Use a fresh shell or remove environment overrides between comparisons.

- controls exercises the range at 667×375, 844×390 and 1366×768, both comfort settings, all camera views, CDP simultaneous touches, firing, reset and a synthetic ordered-checkpoint time trial. Set SHOTS=1 to save wr64-*.png in the OS temp directory for visual review.
- online uses two isolated clients, intercepted Web Share, invitation, silent link replacement, host portrait during countdown, stationary Missile exchange, menu, synthetic visibility events and interruption. Inspect output for safe cancellation versus recovery. These fixtures do not test actual phone suspension, NAT traversal across networks or the public signalling service.
- solo and mixed run one scripted human plus five Hard AI or two plus four. Fleet seed 537, centre target 20 m ahead, attempt to fire every .5 s. stress uses three targets and adds three pooled impacts per animation frame. Default 844×390 DPR 1, High/Low twice consecutively, argument in seconds per window. WINDOWS overrides the sequence, QUALITY sets initial quality, DPR overrides scale. Use FINISH=1 for solo or mixed to wait for results and rematch. MONITOR=1 enables the optional monitor on the first client. Keep profiling windows shorter than the race. Run multiple times as traffic, GPU contention and scheduling vary.
- Set REPEAT=1 with FINISH=1 for an extra solo window after the rematch. Use SHOTS=1 only for visual review. The automated control checks do not establish physical touch feel.
- Output arrays give mean, median, p95, p99, maximum. Spike counts use strict >25, >50 and >100 ms. Peak rows give RAF interval, render CPU wall time, calls, triangles, summed timed work, program/geometry/texture counts, cumulative impacts, JS heap MB and drawing buffer width. Compare the preceding row too. Timed work wraps local car, combat, fleet, audio and session updates, excluding event callbacks and browser work. CPU wall times can include driver waits. No GPU timer, GC trace or attribution. Heap samples and log arrays include test overhead.
- For a comparison against c10f40b, export that revision to a clean temporary folder using git archive. Run the current browser.mjs by absolute path from that folder with the same dependencies, machine and options, omitting MONITOR and new feature checks. Avoid unrelated workloads. Debug access and seed changes are injected into test responses only.
