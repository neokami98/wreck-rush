# Wreck Rush checks

Run at the repository root with Node 24, Git, desktop Chrome with WebGL 2 and the Playwright Node package (supports routeWebSocket). No build step. Use an existing Playwright installation or install it in a separate temporary directory and set NODE_PATH to its node_modules. No runtime dependency is added. On PowerShell run

```powershell
Get-ChildItem js,tests -Recurse -Include *.js,*.mjs | ForEach-Object { node --check $_.FullName; if ($LASTEXITCODE) { throw $_.Name } }
node tests/net-sim.mjs
node tests/join-retry.mjs
node tests/combat.mjs
node tests/ai.mjs
node tests/performance.mjs
node tests/track-definitions.mjs
node tests/track-geometry.mjs
node tests/track-curves.mjs
node tests/track-junctions.mjs
node tests/track-surface.mjs
node tests/surface-validity.mjs
node tests/surface-reference.mjs
node tests/deck-validity.mjs
node tests/deck-query.mjs
node tests/deck-reference.mjs
node tests/body-fit.mjs
node tests/body-motion.mjs
node tests/body-reference.mjs
git diff --check
```

In order these test transport prediction and contact under loss, session lifetimes and recovery, shared combat rules and responses, competitive grids and races, the diagnostic accumulator, circuit compatibility, isolated planar geometry and isolated spatial surfaces. Browser boot exercises the remaining production imports.

## A2C.3 motion precision

Keep the 18 suites above unchanged. Run these four too (67 files for syntax, including the timing scripts).

```powershell
node tests/body-audit.mjs
node tests/body-precision.mjs --gate
node tests/body-hull.mjs
node tests/body-turns.mjs
```

The first is the [approved Appendix A](../docs/Wreck-Rush-v0.7.0-A2C.3-Codex-Prompt.md) with test-relative imports. The second checks exact denominators, minimum acceptance, atomic state and independent corner extrema, including the 400 stationary cases after 1200 × 9 draws. Use --gate --fixed for checkpoint A only. The last two exercise independent polygon clipping and transformed seed 734021, precision bands, ownership, inclines, decks and exhaustion. See [contract](../docs/tracks.md#a2c3-swept-support-and-turn-refinement) and [report](../docs/reports/v0.7.0-a2c3-codex.md).

Compare separate processes without browser load. Keep the archive's own source, fixtures, reference and body-bench. Add only the comparison drivers. Run the following in PowerShell, alternating baseline/candidate order over repeated rounds. Preserve complete output, including the two different safe checksums where additional moves succeed.

```powershell
$dir = New-Item -ItemType Directory -Path (Join-Path $env:TEMP ([guid]::NewGuid()))
git archive -o "$dir/base.tar" 939352a04a8a3ebf6d921ce2e8e75ed7907a579a
tar -xf "$dir/base.tar" -C $dir
Copy-Item tests/body-audit.mjs,tests/body-precision.mjs,tests/body-tails.mjs "$dir/tests"
foreach ($root in @($dir.FullName, (Get-Location).Path)) {
  Push-Location $root
  try {
    node tests/body-fit.mjs
    node tests/body-motion.mjs
    node tests/body-reference.mjs
    node tests/body-audit.mjs
    node --expose-gc tests/body-bench.mjs
    node --expose-gc tests/body-precision.mjs
    node --expose-gc tests/body-tails.mjs
    node --expose-gc tests/body-tails.mjs --profile
  } finally { Pop-Location }
}
```

The supplemental scripts print six-call median/p95/max batch means then individual p95/p99/max, all µs. Work distributions are median/p95/max. The optional profile separately samples thread time and checks GC overlap for wall times above 3 ms. Ignore profile times for the primary comparisons. Use the same Chrome and Browser regression setup below. No collision module is reachable from the game.

## A2C.3-C1 interval filtering

Run the 22 suites above and both new scripts below (69 syntax checks total). The prefilter test uses Node 24 module hooks in a separate test instance to execute skipped separators, compare full move results and check reuse. The custom-body script is the [C1 Appendix A](../docs/Wreck-Rush-v0.7.0-A2C.3-C1-Codex-Prompt.md) with relative imports adjusted. Compare on the same laptop without Chrome. Use a single PowerShell session for the temporary export.

```powershell
node tests/body-prefilter.mjs
$dir=New-Item -ItemType Directory -Path (Join-Path $env:TEMP ([guid]::NewGuid()))
git archive -o "$dir/base.tar" 22441dcfaaaef3f85fd9c70def057fce58135719
tar -xf "$dir/base.tar" -C $dir
Copy-Item tests/body-custom.mjs "$dir/tests"
node "$dir/tests/body-custom.mjs"
node tests/body-custom.mjs
foreach ($root in @($dir.FullName,$PWD.Path,$PWD.Path,$dir.FullName,$dir.FullName,$PWD.Path)) {
  foreach ($name in 'tails','bench','precision') {
    node --expose-gc "$root/tests/body-$name.mjs"
    if ($LASTEXITCODE) { throw $name }
  }
}
```

Compare checksums, accepted and blocked counts, then six-move batches and individual tails. For the two dense arcs the test pins root size, intervals, support, trace, endpoint calls and candidate visits. Count actual turn SAT as `turnVisits - aabbSkips`, total primitive work as `tests + aabbSkips`. See the [bounds](../docs/tracks.md#a2c3-c1-interval-obstacle-filtering).

## A2C.2B finite collision queries

Run the full sequence above (62 syntax checks and 18 suites at this checkpoint). See the [contract](../docs/tracks.md#a2c2b-finite-collision-queries) and [report](../docs/reports/v0.7.0-a2c2b-codex.md). The final three scripts test static fit, continuous translation, ownership, turns, rejection and independent geometry. The reference suite uses seed 38819, exhaustive AABB sets, a three-variable linear feasibility oracle, projected line clipping, analytical rotating support and integer shallow crossings. All fixtures stay outside boot.

Run `node --expose-gc tests/body-bench.mjs` alone, before Chrome. Five warmups then 21 batches. Times are median/p95/worst batch means in µs. Work columns give mean candidates, support cells, path intervals, contacts and safe fraction. Acquisition uses bucket entries, tested cells and tested faces instead. Unused columns are zero. Six means six consecutive geometry queries. Build memory uses five retained worlds after GC.

Use the Chrome commands below and the local Browser smoke from A2C.1, including resume. Verify synchronized development and unchanged production refs, the oracle blob, boot imports and cleanup. The historical counts below apply to their named checkpoints.

## A2C.2A declared crossings

Run the full sequence above (53 syntax checks and 15 suites). The last three test [schema 5](../docs/tracks.md#a2c2a-declared-crossings) directly. deck-validity covers strict parity, threshold, stacked and conflicting regions, folds, contacts and budgets. deck-query checks tokens, wrap, incident faces, exact edges and complete traversals. deck-reference uses seed 27183, convex clipping, affine heights, exhaustive cell pairs, independent normals, reconstructed stations and exhaustive columns. Fixtures are technical inputs only.

Run `node --expose-gc tests/deck-bench.mjs` separately, with no browser load. Five warmups then 21 batches of two builds, 4096 samples, 2048 column or acquisition calls or one rejected build. Times are median/p95/max batch means in µs. Approximate retained heap uses 12 live copies after GC. Mesh payload is calculated separately. Use the legacy smoke below including resume, then online and stress 20 with WINDOWS=high,low per Chrome instructions.

## A2C.1 spatial surfaces

At A2C.1 the sequence through surface-reference had 45 syntax checks and 12 suites. The three surface suites cover [schema 4](../docs/tracks.md#a2c1-spatial-surfaces) without a server. Inputs in surface-fixture.mjs are test data only.

- track-surface tests constant slopes and banks, closure, API boundaries, output reuse and winding.
- surface-validity tests schema isolation, invalid geometry, budgets and projection against exhaustive interval projections (seed 4613).
- surface-reference compares Bernstein positions and derivatives, a trigonometric guide, composite Simpson lengths and every facet centroid at 25 and 5 mm. Arrays are count, maximum and RMS in metres or radians. Also compares A2B at matched parameter and checks arbitrary triangle weights and diagonal samples (seed 9017).

Run `node --expose-gc tests/surface-bench.mjs` separately on an idle machine. Five warmups then 21 batches per operation. Median/p95/max of batch means in µs per call, two builds or 8192 queries per batch. Compare the same 90 m flat input on A2B and A2C.1, then the 24-knot technical and 128-knot fine fixtures. Approximate retained heap and ArrayBuffer KiB from 12 live copies after GC. Release each group before the next case. No timing assertions.

For scoped legacy smoke run `node tests/browser.mjs controls` and in a fresh PowerShell with DEFAULT_AI=1 and WINDOWS=high run `node tests/browser.mjs solo 5` per Chrome setup below. Check the six HP entries and console. For manual Browser use a temporary loopback static preview of the unmodified root, 844×390, RACE AI with Medium, camera, fire after a pickup and pause. Stop the preview.

## A2B smooth strips

Run `node tests/track-curves.mjs` for independent Hermite/Simpson references, offset and heading errors, two tolerances, seam, forward/reverse traversal, footprint, forbidden gap and malformed inputs. Run `node tests/track-junctions.mjs` for ray parity and split-by-midpoint boundaries from public sections, numerical first-contact search, route transitions, corrections and malformed mouths (seed 7721). Both slices together have 37 syntax checks and nine Node suites.

For same-machine A2 / A2B timings run these separately from browser tests. Use an empty temporary export. Recovery probes are exposed rail midpoints with a 2.5 m radius. Cases are the 17-cell fixture and 512 ring for both, then tight 12 m bend, joined and dense variable-width curves on A2B only.

```powershell
$a2 = New-Item -ItemType Directory -Path (Join-Path $env:TEMP ([guid]::NewGuid()))
git archive --format=tar -o "$a2/base.tar" bbbc98eb384e11dc6c4a9b77d5273fce8caceff0 js/track-geometry.js js/maps/planar.js
tar -xf "$a2/base.tar" -C $a2
node --expose-gc tests/geometry-bench.mjs $a2
node --expose-gc tests/geometry-bench.mjs
```

## A2 planar queries

Run `node tests/track-geometry.mjs` for seeded segment and swept-distance references, route continuity, joined rails, footprint, correction and rejection cases. See [schema 2 limits](../docs/tracks.md). Fixtures are test-only. Run `node --expose-gc tests/geometry-bench.mjs` separately on an idle machine. The benchmark prints segment and wall counts, measured calls and min/median/p95/max batch means after five warmups. Retained heap estimates use 16 live builds after explicit GC. The checksum makes the workload observable. No timing threshold.

For paired Chrome reproduction use the archived A1 `374fca7` with its own harness then the candidate, High/Low, followed by candidate then A1 with QUALITY=low and WINDOWS=low,high. Run solo 25 and mixed 30 separately per build as below. Keep full Medium and mixed FINISH, controls, track, online and feedback outside those comparisons.

## A1 circuit compatibility

Run `node tests/track-definitions.mjs` against the checked-in v4 oracle. It covers direct and registry construction, two isolated test maps, rejected data and registry independence. To reproduce the oracle, export commit `b6d2e30ddf00d70c343f221aef39859a6f1dc474` with git archive to a clean temporary directory. Copy only `tests/track-baseline.mjs` there under tests and run `node tests/track-baseline.mjs` in that export. Compare its output to `tests/neon-loop-v4.json`. Never regenerate expected results from a changed solver. Original definition fields and scalar outputs compare exactly on Node 24. Bulk numeric outputs are rounded to millionths before hashing to keep the fixture small and ignore insignificant floating point noise. A changed bucket fails even when the two values straddle a rounding boundary.

With the Chrome setup below, run `node tests/browser.mjs track`. It seeds an existing v4 record, checks a map query has no effect, places the Time Trial car before the fork and steers through the shortcut with real fixed-step physics. Two intercepted broken module responses must each produce one specific caught boot error, show the error panel and preserve the record. All other errors fail. Controls also checks the exact record key. Two-client tests check that each client uses the Neon Loop configuration and shares its track with combat, race and session.

For default Medium completion set DEFAULT_AI=1, FINISH=1, MONITOR=1, REPEAT=1 and WINDOWS=high,low for `node tests/browser.mjs solo 25`. Clear the overrides afterwards. Use the normal seeded Hard run for matched measurements.

## A3.1 grounded driving

[Contract](../docs/tracks.md#a31-grounded-driving) · [Report](../docs/reports/v0.7.0-a3.1-codex.md). Use Node 24 from the repository root. Run the 18 suites above, four A2C.3 precision commands including literal --gate, then body-prefilter and body-custom from C1 in this checkout. Historical comparison exports and Chrome are outside this isolated check. Include the archived C2 diagnostics driver in the syntax sweep.

```powershell
$files=@((Get-ChildItem js,tests,docs -Recurse -File -Include *.js,*.mjs)); foreach($file in $files) {node --check $file.FullName; if ($LASTEXITCODE) {throw $file.Name}}; Write-Output "PASS syntax $($files.Count)"
node tests/grounded-driving.mjs
node tests/grounded-routes.mjs
node --expose-gc tests/grounded-bench.mjs
# One bounded reverse-order repeat for noisy evidence
node --expose-gc tests/grounded-bench.mjs --reverse
```

Run the timing commands alone. Record power, processes and environment at the boundaries. No browser, other workload or profiler. The API suite includes a real 31-interval turn stop and a test-only altered height using a Node import hook. The route suite generates steering from committed poses, checks direct solver and fit parity, then replays all four six-actor streams with changed order. Seed 3101 sets phase offsets. Compare SHA256 of actor index and flat snapshot JSON at each tick in canonical order. Owner identity is checked separately. Near denotes outward and inward lateral pulses in two lanes.

Timing JSON lines give ms throughout. Each scored run uses the same starts and ordered inputs on both paths, 260 warm groups then 21 alternating paired blocks of 52 groups and 16 paired blocks of 128 separate single calls from the start. Reverse swaps fixture, workload and within-pair order. The solver-only path receives the exact stored arguments for move. The bridge includes integration, solver, metadata and state updates. Look-ahead, equality checks, hashing and snapshots stay outside timers. Raw arrays follow each summary in stream order. ms arrays are nearest-rank median/p95/p99/max, over counts strict >2/3/4/16⅔ ms and peak is a zero-based sample index. Means list bridge then solver, pairedDelta summarizes within-block mean differences. Build, six placements, first six steps and approximate post-GC retained heap/ArrayBuffers in KiB are separate. No forced GC in hot loops.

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

- controls exercises the range at 667×375, 844×390 and 1366×768, both comfort settings, all camera views, CDP simultaneous touches, firing, reset and a synthetic ordered-checkpoint time trial. Set SHOTS=1 to save wr65-*.png in the OS temp directory for visual review.
- online uses two isolated clients, intercepted Web Share, invitation, silent link replacement, host portrait during countdown, stationary Missile exchange, menu, synthetic visibility events and interruption. Inspect output for safe cancellation versus recovery. These fixtures do not test actual phone suspension, NAT traversal across networks or the public signalling service.
- solo and mixed run one scripted human plus five Hard AI or two plus four. Fleet seed 537, centre target 20 m ahead, attempt to fire every .5 s. stress uses three targets and adds three pooled impacts per animation frame. Default 844×390 DPR 1, High/Low twice consecutively, argument in seconds per window. WINDOWS overrides the sequence, QUALITY sets initial quality, DPR overrides scale. Use FINISH=1 for solo or mixed to wait for results and rematch. MONITOR=1 enables the optional monitor on the first client. Keep profiling windows shorter than the race. Run multiple times as traffic, GPU contention and scheduling vary.
- Set REPEAT=1 with FINISH=1 for an extra solo window after the rematch. Use SHOTS=1 only for visual review. The automated control checks do not establish physical touch feel.
- Output arrays give mean, median, p95, p99, maximum. Spike counts use strict >25, >50 and >100 ms. Peak rows give RAF interval, render CPU wall time, calls, triangles, summed timed work, program/geometry/texture counts, cumulative impacts, JS heap MB and drawing buffer width. Compare the preceding row too. Timed work wraps local car, combat, fleet, audio and session updates, excluding event callbacks and browser work. CPU wall times can include driver waits. No GPU timer, GC trace or attribution. Heap samples and log arrays include test overhead.
- For a comparison against c10f40b, export that revision to a clean temporary folder using git archive. Run the current browser.mjs by absolute path from that folder with the same dependencies, machine and options, omitting MONITOR and new feature checks. Avoid unrelated workloads. Debug access and seed changes are injected into test responses only.

## v0.6.5 responsive and combat checks

Run `node tests/browser.mjs layout` at DPR 1, then set `$env:DPR=2` and repeat. Clear DPR before comparisons. Layout exercises Chrome's document fullscreen API, programmatic browser exit, denial/unsupported fixtures, viewport changes, injected safe areas (38 px each side, 8 top and 20 bottom), both trigger layouts, larger pads, opacity, cancellation, three concurrent touch points and all difficulty starts. Each layout waits for the actual resize, checks bounds and overlaps and samples nine points per interactive pad using elementFromPoint. Include 667×240 and 844×260 landscape. Run `node tests/browser.mjs feedback` for idle, audio, eight-item presentation and recovery fixtures. Set SHOTS=1 on visual runs only. The ordinary controls, online and finish commands also check fullscreen from gameplay, overlays or results. All modes fail on uncaught page errors, console errors and failed requests other than navigation cancellation.

Reproduce BUG-FS-01 against 3fac09c with that revision's browser harness. In controlsQA after starting the range, exit document fullscreen if active, set 667×240 then 844×260, wait for resize and sample each HUD button's centre with document.elementFromPoint and closest('button'). Compare the owner to the intended button. Also intersect each slot's bounding box with the map. Repeat on a real device with native browser exit and returning bars. For the before/after idle comparison count renderer.frame calls over two seconds after opening and closing Settings and again in solo pause. Keep measurement wrappers separate.

For matched captures run solo 25, stress 20 and mixed 30 with WINDOWS=high,low, DPR 1 and MONITOR, FINISH, REPEAT and SHOTS unset. Use the matching revision's harness. Run the full races separately with FINISH and use MONITOR and REPEAT for a local summary and subsequent solo window. The scripted timing does not lock traffic or GPU scheduling.

For the v0.6.5 comparison, export `3fac09c` with its own tests/browser.mjs. Run mixed 30 on production then candidate. Set both `QUALITY=low` and `WINDOWS=low,high`, then run candidate followed by production. This places each quality first on each build. Close other test browsers between runs. Clear both overrides before the default four-window full races. Keep heavy tests, screenshots and interactive previews out of the measured runs.

Candidate FINISH runs also log host finish events in order and compare IDs, places and elapsed times with results. Elapsed time starts on each car's first line crossing. Once a second the host samples local racers for DNF diagnosis (simulation time, first crossing, lap, next checkpoint, distance along track, speed and HP). The guest owns its own car. A supported Chrome Long Animation Frames observer reports the five longest frames per client, including blocking time and longest script. These are separate from RAF intervals. No diagnostics ship in the game.

Layout now exercises normal and large pads independently for each firing mode, with a selected Shockwave and a projected Driver wheel rim check. It also tests text focus, touch scrolling, warning priority over the hint, held steering and a pending trigger during fullscreen. Feedback deliberately blocks main.js until the real loading fallback appears, then checks removal and three pause/restart cycles with pending wreck audio. Allow the extra nine seconds.

Controls also checks clustered markers across the lap line, shared tire geometry with independent transforms, and wheel matrices against the original pivot and spin. Online checks Repair on both the reliable and movement paths. Mixed snapshots sample movement, so an update can be in flight. On a difference the harness prints reliable health and asserts agreement on another sample 250 ms later. A mixed FINISH run additionally compares each racer's entire ordered health history on both clients, retained before results reset combat. Keep this check separate from the matched timing runs.

## A3.2 driving intent

[API and limitations](../docs/tracks.md#a32-driving-intent) · [Verification](../docs/reports/v0.7.0-a3.2-codex.md) · [Evidence](../docs/diagnostics/a3.2/)

From the repository root on Node 24 run the following sequentially. The first command includes all three new correctness suites. It checks normalized working files and Git entries against b9c1a02, walks the 20 boot modules, checks syntax including the C2 driver, runs the prior 24 suites with literal body-precision --gate and both A3.1 suites, and compares all ten route outputs to the archive. A VM experimental warning is expected. No browser or server required.

```powershell
node --experimental-vm-modules tests/intent-checks.mjs
node tests/intent-bench.mjs
node tests/intent-bench.mjs --reverse
```

To isolate a failure run node tests/intent-core.mjs, node tests/intent-replay.mjs or node tests/intent-bridge.mjs. The oracle validates the LF Git blob of car.js and both unique insertion points before loading separate Node instances. No tracked source is rewritten. Compare records in the final section of checks.txt. Inputs are deterministic from grid index, tick and the explicit phase formula in intent-stream.mjs. No random seed. Each trace uses 1040 × 6 ticks. Replay hashes canonical JSON in actor order per tick including entry, controls, context, candidate state, request and event. Grouping is 1, 2, 8 and repeating 8/2/1/4/3. The latter three reorder actors. The full legacy trace has real walls. The independent prefix chain deliberately has none.

The bridge places each original world heading and velocity frame at a trusted independent pose. It checks each denial separately. For timing only, supplement each incompatible row with that actor's legal tick-zero sample at the same location, separately relocated. The two measured paths receive identical legal proposals. Check fixture digests against the proof and capture hashes between runs.

Run timing alone. Log powercfg /getactivescheme, PowerStatus and background load before and after each process. JSON lines give ms, nearest-rank median/p95/p99/max, strict counts above .25/.5/2/4/16⅔ ms and zero-based peak indices. Raw arrays and block means follow path order. Five warm and twenty scored blocks of 52 groups alternate path order. Reverse swaps scenario, fixture and path order. Singles use the same rows one by one. Sum2 and sum8 are non-overlapping sums of consecutive timed groups. PairedDelta uses first minus second mean within each scored block. Preloading legacy cars, independent placement, output comparisons and hashes are outside timers. The timed prefix only returns before walls. It lacks validation and separate intent publication. No integrated frame or release claim.

## Stage 2A Switchglass

[Scope and measurements](../docs/reports/v0.7.0-a3.3-f-stage-2a-codex.md) · [Raw results](../docs/diagnostics/a3.3-f-stage-2a/)

From the repo root on Node 24 with Git, run sequentially. No installation or build. The checks driver runs the original VM regression plus syntax and all four focused replays against the tracked records. Use --tree alone for quick identity and syntax checks. The separate pilot is optional for independent review. Record powercfg /getactivescheme and Windows Forms PowerStatus before and after each run. Use --phases only for separate diagnostic attribution. Do not overwrite archived data.

```powershell
node experiments/stage-2a/checks.mjs
node experiments/stage-2a/pilot.mjs
node experiments/stage-2a/pilot.mjs --phases
node experiments/stage-2a/preview.mjs
```

Open [the loopback page](http://127.0.0.1:8876/experiments/stage-2a/) in a landscape WebGL 2 browser. Start applies auto throttle. Steer with arrows or A/D. Hold Down, S or Space to brake then reverse, combine with steering at speed to drift and release for boost. Pointer pads also work. P pauses or resumes, R restarts paused. Auto drive resets and uses scripted steering until manual input. Check both crossed labels, bank, ground and base, unwrapped s in m, rail counts and seam. A refusal stops the run. Frame, simulation and CPU draw submission are in ms. Due is pending ticks after up to eight per frame, overload counts frames with debt.

For the optional Chrome smoke in another terminal use node experiments/stage-2a/chrome.mjs with the existing Chrome and external NODE_PATH setup above. Stop the preview with Ctrl+C. Run node tests/browser.mjs controls separately for the unchanged legacy smoke. No published entry, settings storage or runtime dependencies.
