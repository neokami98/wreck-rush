# Wreck Rush v0.7.0-A — A2C.3-C2: Controlled Performance Verification and Bottleneck Profiling

**Owner:** Niranjan  
**Authorization:** DEC-25 — diagnostic-only C2, explicitly approved on 1 January 2027 after the independent C1 review.  
**Working checkout:** `D:/Open Code Projects/wreck-rush`, personal Windows laptop, existing `dev/v0.7.0-a` branch.  
**Expected starting development SHA:** `3668ea758db5036e418144f582b66c7aa23650d2`  
**Expected unchanged production main:** `b6d2e30ddf00d70c343f221aef39859a6f1dc474` (v0.6.5)  
**Exact pre-C1 comparison SHA:** `22441dcfaaaef3f85fd9c70def057fce58135719`  
**C1 source checkpoint:** `eda47c582142267bba2fafdc34834b44f12d0249`; early backup `5f9fd8a4025c6b1fb872e60cbaf27ac8e2233081`.

Act as an experienced game-engine performance engineer, competitive gamer, and disciplined technical investigator. Our objective is the lowest practical latency, consistent frame pacing and safe, performant collision behavior for a future mobile-first racing game. Quality over quantity. This is a short, focused evidence checkpoint, **not a new solver implementation**. Preserve every accepted C1 behavior and do not mistake isolated synthetic timing for live game or phone performance.

## 1. Scope and stop boundary

Authorized:
- Controlled, paired benchmarks on this same owner laptop, using exact uninstrumented pre-C1 and C1 sources.
- Separate diagnostic/profiling runs with inexpensive, auditable measurement instrumentation in disposable exports only, to isolate meaningful costs and investigate the tail behavior.
- Reproducible diagnostic evidence, archived brief, compact raw results, documentation, normal dev-branch checkpoint/push and handoff. Keep any necessary new diagnostic drivers or experimental instrumentation recipes under `docs/diagnostics/`; they must be opt-in only and not imported by gameplay or existing tests.

Prohibited:
- Changing any committed runtime source (including the isolated collision solver), existing tests, fixtures, oracle, thresholds, geometry, body dimensions, tolerances, budgets, ownership/endpoint semantics, game behavior, dependencies, network behavior or production data.
- Any speculative optimization, relaxed safety or test expectation, or attempting to fix the legacy FPS/layout issue. Do not implement a correction even if profiling reveals a clear bottleneck: propose it for independent review and separate owner approval.
- Browser/Chrome runs, live preview, A3–A6, new track or arena creation, gameplay integration, release, version bump, main modification, merge, deployment, force-push, or new expenditure. No new worktree needed. Do not bypass auto-review restrictions.
- Installing system profilers or changing Windows power policy, clock controls, security settings, services, or driver configurations without explicit separate authorization. Use already available Node/Windows facilities. If instrumentation is unavailable, report the limitation.

The 4 ms gate is not waived. If results are noisy or failures remain, honestly report PARTIAL with evidence. Do not prolong C2 indefinitely or automatically start a correction. Stop for independent review and owner decision.

## 2. Preflight, preservation and resumption

1. Read relevant sections of `AGENTS.md`, `tests/README.md` (A2C.3 / interval filtering), `docs/tracks.md` (A2C.3-C1 proof), `docs/reports/v0.7.0-a2c3-c1-codex.md`, its handoff and the exact archived C1 brief. Inspect `tests/body-tails.mjs`, `tests/body-bench.mjs`, `tests/body-precision.mjs`, `js/track-collision.js` and referenced body modules. Do not re-review unrelated prior releases.
2. Verify exact personal-laptop path, branch, clean working tree, upstream and local/remote references for dev and main using Git. Fetch only what is necessary, no destructive reset, blind pull, stash or branch switching. Supervisor verified remote dev and main immediately before authorizing C2. If local differs or unexpected changes appear, stop and report; do not overwrite work. On authorized resumption, verify the actual documented C2 checkpoint and its ancestry to C1 instead of resetting to C1.
3. Archive this exact approved file as `docs/Wreck-Rush-v0.7.0-A2C.3-C2-Codex-Prompt.md`. Use isolated temporary Git exports of both exact SHAs for measurement; do not edit the live checkout's solver or fixtures. Verify exported files and source/harness equivalence. Keep outputs and reproducibility notes incrementally, rather than waiting until the end of long tests.
4. Ask the owner to monitor actual shared usage if it is not visible to you. The same laptop is available after reset; preserve a coherent documentation/evidence checkpoint before interruption if useful, only on the existing dev branch, and report remaining tests clearly. Do not assume a new quota or fixed remaining percentage. If a push fails, stop and report exact status/SHA; no automatic repeat.
5. Keep processes bounded, avoid unnecessary broad reruns of completed correctness/browser gates and stop temporary processes before final handoff.

## 3. Established evidence (not new C2 results)

C1 correctness and bounded work were independently accepted on the tested isolated contract; overall PARTIAL. All 69 syntax checks, 24 Node suites, 81 retrieved/reused candidate blob hashes and nine changed paths independently verified. New independent 2,000 matched whole-move checks on ordinary/dense schema 5 fixtures (seed 8201729) produced identical outcomes to pre-C1 after accounting only for counter changes, 3309 SAT skips, preserved bounds. The new prefilter suite auditable skips total 8668, zero skipped SAT contacts; original analytic/reference outcomes preserved. All 20 production boot-reachable modules unchanged. C1 is **not** live schema 5 gameplay.

Exact long-turn workloads in `tests/body-tails.mjs`: `eight(10,true,128,.005)`, 1349 cells / 48564 faces, start station 60, destination 69, default body, initial yaw + .19 rad target, lateral .74 and .745. These 9 m moves represent roughly 10–15 normal tick lengths; retain them as stress gates but do not claim that six such movements occur per normal frame.

| Case | Required outcome and useful work | C1 raw six-move batch medians (ms) | C1 aggregate baseline → candidate |
|---|---|---|---|
| .74 | clear, safe=1, exact owner and y, 163 root candidates, 33 trace, 9 intervals, 88 support visits, 1321 rotating visits, 1054 skips, 267 turn SAT + 11 endpoint SAT | 3.940 / 3.962 / 4.515 | 5.580 → 3.962 ms |
| .745 | unchanged budget stop, safe=0 original owner/y, ambiguous contact, 163 root candidates, 33 trace, 11 intervals, 83 support visits, 1579 rotating visits, 1316 skips, 263 turn SAT + 11 endpoint SAT | 4.061 / 3.206 / 4.226 | 6.131 → 4.061 ms |

The rotating SAT work reduced 79.8% and 83.3%. The .74 missed 4 ms in one run and .745 in two. Windows C1 report: i5-13500H, 16 GB, Node v24.18.0, Balanced on battery; clocks/other OS activity not controlled; no attribution for spikes. Ordinary/dense relative gates on body-bench paired-ratio medians passed (.902/.991 and 1.063/1.066); first pair failed both. Independent body-tails dense ordinary short-move medians rose in all three pairs. Near-rail practical six-move medians passed, but ordinary free-steering single p99 rose in all three pairs, dense free-steering worst single 41.394 ms vs baseline worst 22.311 ms, and dense closest batch p95 reached 8.882 ms. These are observations, not proof of a code-induced regression or GC/scheduling causation.

Legacy browser short High/Low stress failed uninterrupted 60 FPS (233.2/130.7 ms maxima); prior source graph and boot runtime unchanged and isolated modules unimported. Do not investigate it in C2. No phone/thermal/real multiplayer claims.

## 4. Controlled uninstrumented comparison — primary evidence

First reproduce the benchmarks, then profile separately only where helpful. Do not score instrumented timings against the uninstrumented acceptance thresholds.

- Log Windows build, CPU, RAM, Node version, executable/version consistency, whether plugged in or on battery, reported power plan, charging state, accessible temperature/clock information, timestamp and known background workload. Recommend a stable AC-powered, unchanged plan and idle state if the owner can arrange it easily; otherwise use the existing stable power regime. Keep both versions in the same regime and avoid AC/battery transitions between runs. Do not silently change system settings or claim measured temperature if inaccessible. Historical battery measurements remain distinct from any new AC results.
- No browser, builds or other benchmark jobs concurrently. Let the machine settle, use comparable warmup and cooldown; don't run baseline cold then candidate hot. Record observations/limitations rather than asserting perfect control. Avoid running unrelated diagnostics in the middle of the timed loops.
- Use exact existing driver inputs, Node flags and sample protocol from the C1 guide. Workload sequence should include `node --expose-gc tests/body-tails.mjs`, `node --expose-gc tests/body-bench.mjs`, `node --expose-gc tests/body-precision.mjs`. Confirm driver/fixture hash equality across exports or transparently use the same unmodified common driver, document differences and checksums. Existing timings are in microseconds; normalize to ms only in summaries while preserving raw values.
- Run at least two matched pairs in balanced order B1/C1/C2/B2 (B=pre-C1, C=current). Use the exact existing warmup and 21 measured batches plus single-call tail windows. Run a third matched pair in reversed/alternating order only if the first two are inconclusive or conflicting; avoid endless repetitions or selecting the most favorable samples. If controlled AC evidence conflicts with the prior battery evidence, distinguish the regimes; where practical, one bounded battery confirmation pair may be considered, but never mix regimes or claim a guarantee across both. Don't force extra battery testing if impractical, and document it as OPEN.
- For both long probes, report exact per-run median/p95/max of six-move groups, single-call p95/p99/max, raw script output/checksum; root candidates, turn visits, AABB skips, actual rotating/endpoint SAT, intervals, support/trace counts, outcomes, owner/y and atomic failure state. Confirm unchanged useful work (except expected skipped narrow-phase SAT). Do not count SAT skips as eliminated candidate visits. Use report tables for each pair and median of per-run medians/paired ratios; no combining individual samples across different regimes.
- Report ordinary, dense ordinary, lower-deck controls and practical near-rail free, blocked and closest steering/fixed/stationary windows as applicable. Explicitly compare short dense ordinary and free/closest near-rail tails, not only long-turn medians. Where relevant note actual six-call batch size versus single calls and sample count. Keep rare tail outliers, even if a run otherwise passes; distinguish wall-time variability from evidence of true slower compute.
- Verify expected outputs against existing checksums, original gates and caps. At minimum repeat focused prefilter and custom-body reference (C1 vs pre-C1), `body-precision --gate` and relevant turn/body assertions; only rerun additional syntax/suites if a diagnostic artifact or unexpected finding warrants it. Do not claim new full regression PASS unless actually run. Existing independently verified 69/24 are preserved historical evidence.

### Unchanged gate interpretation

| Metric | Existing criterion |
|---|---|
| .74 and .745 long-turn useful work/outcome | Exact established clear/budget respectively; no safety or atomic result changes |
| Long-turn six-move median | <=4 ms for each exact probe on owner laptop. Show aggregate and all per-run results; flag repeatable misses or inconsistent results even if aggregate is below 4 ms |
| Actual rotating interval SAT reduction | >=70% goal in both long probes; same bounded visits/limits |
| Ordinary relative median/p95 | <=1.15x / <=1.25x vs pre-C1, same workload |
| Dense ordinary relative median/p95 | <=1.25x / <=1.35x vs pre-C1, same workload |
| Short near-rail six-query median | <=2 ms ordinary / <=4 ms dense; no material tail regression |
| Safety, caps and ownership | No new false clears/rejections of established cases, original bounded work and atomic owner/y |

Report each gate as PASS, PARTIAL, FAIL or NOT TESTED with explicit evidence. A measured pass on one power mode is not a portable/mobile deadline guarantee. Do not turn a missed gate into PASS by changing the target. Separately assess the practical significance of a rare long-turn stress case, but a decision to accept residual risk or change the target is reserved for the owner.

## 5. Targeted diagnostic profiling — separate from primary scores

Use the optional `body-tails.mjs --profile` facility where applicable (thread CPU vs wall, GC observations), and supplement only when necessary. Select the two exact stress probes and one or more observed practical dense/near-rail problem windows, using the same inputs. Limit diagnostic scope to those windows. The goal is actionable attribution, not an extensive new benchmark suite.

1. In a separate targeted run, capture per-call wall time plus thread CPU if supported (e.g. `process.threadCpuUsage` on available Node; verify platform support). Quantify measurement overhead using an empty/calibration loop or equivalent and use instrumented and uninstrumented run comparison. If thread CPU support is unavailable, state it; don't substitute process-wide time as exact thread time. Compare large wall vs CPU discrepancies as possible scheduling/descheduling, not a conclusive cause without supporting evidence.
2. Observe GC through supported Node hooks (e.g. PerformanceObserver GC events, drain notifications after measurements; ensure timestamps share compatible monotonic time units). Record GC event duration, overlapping/outside windows and sample counts where measurable. Correlation alone is not causation. A GC-forced run changes conditions; don't score it as the ordinary benchmark. Do not disable GC or alter runtime flags for primary scoring.
3. In disposable instrumented exports, separate the work into ground trace/acquisition; start/end placement/fit (including endpoint support/SAT); root candidate scan; rotating interval bounds and candidate visits; executed narrow-phase SAT; interval support/coverage; remaining loop/validation/other. Use coarse per-call/stage instrumentation or a separately bounded sampled profile; avoid timer calls around each tiny primitive unless specifically measuring/calibrating overhead. If nested stages are measured, keep parent inclusive and child exclusive/overlap accounting explicit; never sum overlapping times as independent. Record actual visits, intervals and stage totals/medians/distributions; compare same useful work. Where per-primitive attribution is too intrusive, use sampled evidence and present uncertainty. Identify which stages dominate practical movements and rare stress motions separately. Validate instrumented results/checksums and outcome equivalence with the uninstrumented exports; profile-only edits may not be committed to `js/`, existing tests, or boot paths.
4. Test hypotheses explicitly: repeatable CPU increase in ordinary dense short cases (including zero-skip cases); remaining SAT/support/trace bottleneck in long turns; OS scheduling or GC possibly associated with single-call spikes. Record sample counts, matched inputs, evidence for/against and overhead caveats. A single largest outlier is insufficient to establish attribution. If a suspected bottleneck is not reproducible, label it unresolved; do not invent causation.
5. End profiling after a bounded diagnostic pass and at most one targeted repeat needed for an actionable finding. If clear repeatable cost exists, recommend only the narrowest justified next correction with expected benefit, correctness tradeoffs, and an acceptance test. Do not implement it. If evidence is favorable, recommend an explicit threshold disposition based on controlled results. If still ambiguous, recommend a concrete next decision (e.g. accept documented stress risk only with owner authorization, or a specific evidence-backed correction proposal). Do not spend unlimited effort chasing a millisecond or optimize rare synthetic cases at the expense of normal tick latency and safety.

## 6. Deliverables and safe checkpoint

- `docs/reports/v0.7.0-a2c3-c2-codex.md`: executive disposition; exact SHA/power/environment; per-run paired raw results or links to compact raw evidence under `docs/diagnostics/`; gate matrix; outcome/work/caps comparison; profiled stage attribution with overhead and limitations; practical versus stress interpretation; precise recommendation and what is still unknown. Explicitly distinguish newly verified checks from C1 historical evidence.
- `docs/reports/v0.7.0-a2c3-c2-handoff.md`: exact local/base/remote state, tested/pending, reproduction commands, profiling method/scripts/limitations, cleanup, recommended owner decision. Keep it current if quota interruption occurs. Record preceding checkpoint/source SHA or report final SHA in delivery to avoid self-reference.
- Archive this exact approved brief. Retain minimal reproducibility artifacts for any disposable profiling modifications (e.g. annotated diff or a script/instructions under `docs/diagnostics/`). Do not commit runtime changes, modify existing tests/README, or overwrite earlier reports. Avoid exposing personal/system secrets in raw logs.
- Verify Git diff relative to C1: only added approved brief, C2 reports and necessary new diagnostic evidence/reproduction artifacts. All tracked runtime paths, existing tests, index/CSS/game assets, `VERSION`/trackVersion, v4 oracle and production-reachable graph must be byte-identical. Verify the original oracle blob `2c9059a26cce2d027a8f7b56eeaa655b4549848b`. `git diff --check` except explicitly preserved exact Markdown hard breaks; do not alter archived instructions to hide whitespace.
- Commit and ordinary push the documentation/evidence checkpoint(s) to existing dev only. Verify local/remote equality, production main unchanged, clean final checkout, stop all temporary Node/processes started by this session, safely clean temporary exports after evidence preserved. If interrupted, record complete/pending evidence and resume C2 only after owner restores usage; do not move past this checkpoint.
- Deliver exact checkpoint SHA and links to report, handoff and reproducibility artifacts, concise PASS/PARTIAL/FAIL disposition. No A3, no code correction, no release. **Stop and await independent supervisor review and explicit owner decision.**
