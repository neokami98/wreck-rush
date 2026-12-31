# Wreck Rush v0.7.0-A2C.3 — Precision and Practical Motion Refinement

**Owner:** Niranjan | **Authorized:** 31 December 2026 | **Execution:** Codex, personal Windows laptop  
**Status:** Approved for this bounded development milestone only. Technical acceptance by independent supervisor is pending.  
**Repository:** https://github.com/neokami98/wreck-rush  
**Local root:** `D:/Open Code Projects/wreck-rush` (plural Projects)  
**Branch:** `dev/v0.7.0-a`  
**Required starting HEAD and remote development:** `939352a04a8a3ebf6d921ce2e8e75ed7907a579a`  
**Production main must remain:** `b6d2e30ddf00d70c343f221aef39859a6f1dc474` (v0.6.5).

## 1. Role, objective and scope boundary

Act as an experienced professional game developer and competitive gamer. Deliver the best practical improvement to the **isolated schema 5 finite upright vehicle collision/grounded-motion API**, with evidence. The purpose is to prevent unnecessary stop results for legitimate near-barrier driving and drifting when this foundation is later integrated. Keep collision safety, ownership and response guarantees, prioritizing low latency, predictable resource cost and clean architecture. Quality over quantity; do not balloon this work into a new physics engine.

The previous isolated A2C.2B foundation passed independent review. It has NOT been integrated into runtime gameplay. The following work is specifically warranted by a measured limitation, not permission to reopen all earlier stages. Do not alter live handling, acceleration, boost, drift tuning, wheels, response to rail strikes, recovery, AI, progress, networking, weapons, audio, visual effects, camera, UI, tracks, menus or gameplay import graph. No new circuit, 3D route branching, arena, full rigid-body/contact dynamics, suspension/airborne motion, framework or dependency. No new expenditure. Keep original/appropriately licensed assets; no asset work is needed.

**No A3, A4, A5, A6, release/version bump, main write, merge, deploy, PR auto-merge, force push or public rollout.** The AGENTS.md general release instruction does not apply to this explicitly isolated development task. Work only on the development branch. Do not treat future roadmap items as approved.

## 2. Preflight and baseline

Read AGENTS.md, docs/tracks.md (A2C.2A/A2C.2B contracts), tests/README.md, docs/reports/v0.7.0-a2c2b-codex.md, docs/reports/v0.7.0-a2c2b-handoff.md and relevant implementation/tests. Owner has supplied clean, synchronized local Git terminal evidence; the supervisor also independently rechecked exact dev/main refs immediately before issuing this brief. Recheck at execution:

- Confirm path, correct origin, active branch, pristine working tree, upstream and exact local/remote SHAs after fetch; no local modifications or divergence. Stop for discrepancy; do not blindly reset, stash, switch or pull. Record Node/npm/Chrome versions, machine, repository state and any permission or dependency limits.
- Archive this exact approved Markdown at `docs/Wreck-Rush-v0.7.0-A2C.3-Codex-Prompt.md`; do not silently rewrite it. Preserve historic reports and accepted test oracle.
- Identify the actual cause using baseline code: `js/track-collision.js` move(), `js/maps/body-support.js`, `body-obstacles.js`, `body-trace.js`, and existing body fixtures/tests. The accepted fixed-yaw `sweep` uses continuous SAT. In move(), after tracing and fitting endpoints, the midpoint-orientation box is padded for yaw; swept support is checked using an enclosing rectangle expanded again by projected translation. That support enclosure can extend beyond a rail even if the real translated body does not. A single padded yaw envelope can intersect a rail when the rotating body is clear. These are hypotheses confirmed by the source and prior audit; classify the observed failures rather than assuming every failure has one cause.
- Export baseline SHA to a clean *temporary* directory (git archive) and run identical comparison scripts on baseline and candidate, not modified baselines, with the checked-in fixture and unchanged seed/order. Keep separate process/world data, no source contamination. Do not regenerate expected values from the implementation being tested. Before changes, reproduce the appendix and stationary rotation group in tests/body-reference.mjs. If counts or the expected contract differ, investigate/report before tuning. Record counters/clearances below. Establish same-machine ordinary/dense and near-rail baseline benchmarks with controlled workload; preserve command lines. Baseline prior full regression evidence is already available; run the relevant body suites and establish oracle identity first rather than repeating long browser runs unnecessarily.

### Accepted checkpoint evidence (not fresh execution results)

- Independently: 15 changed paths verified against Git blob hashes, 62 syntax checks, 18 Node suites PASS. Independent collision/reference suite: 1,200 feasibility comparisons; 12,170 path intervals; 4,327 shallow-crossing precision checks; 818 figure-eight motion segments, 3,246 exact edge traces. No incorrectly accepted blocks in the extra 6,000-motion flat analytic audit.
- Board of comparison, fixed original seed 32891, exact script in Appendix A:

| 2,000 attempted moves/group | Truly clear | Clear accepted | Clear rejected | Real blocked, correctly rejected |
|---|---:|---:|---:|---:|
| Central | 2000 | 2000 | 0 | 0 |
| Near-rail steering | 1596 | 1081 | 515 | 404 |
| Near-rail fixed yaw | 1754 | 1500 | 254 | 246 |

Turning rejection: 306 possible, 209 boundary, maximum positive actual clearance about .541 m. Fixed-yaw rejection: 254 boundary, maximum actual clearance .230 m. Existing stationary rotation oracle in tests/body-reference.mjs: 135 true blocks, zero false clear, 199/265 genuinely clear accepted, 66 conservatively rejected. These are deliberately edge-concentrated synthetic test rates, not a population estimate or evidence of actual live-game behavior.
- Previous Windows six ordinary moves median/p95/worst **batch means**: .328/.389/.438 ms; dense 1.233/1.931/1.932 ms. Independent Linux: .499/1.007/1.653 ms ordinary, 1.046/1.149/1.231 ms dense. Different hardware, not a direct comparison. Re-establish matched values, don't treat historical numbers as current or as frame-budget certification.
- Legacy Chrome functionality PASS was reported by Codex, not independently replayed by supervisor. Uninterrupted 60 FPS FAIL (legacy stress max 100.1 ms, mixed host max 83.1 ms); schema 5 was not active in live gameplay. Do not imply this milestone cures those existing legacy frame spikes.

## 3. Non-negotiable physical and numerical contract

Preserve createCollision(data, options) opt-in schema 5, immutable world and token identity/validation; road and config, existing fit/overlap/sweep/trace/move signatures and caller-owned reusable outputs; all documented options and default halfWidth=1.04, halfLength=2.06, height=1.3, rail=1.1, thickness=.5 (m), ranges and thickness/headroom consistency. Do not shrink the body or displace the physical rails. Preserve original geometry/triangulation, finite vertical two-sided panels, all physical triangle prisms and upper/lower sheet obstacles regardless of ground owner. Preserve y conventions: overlap/sweep use bottom y, fit/trace/move use owned **ground** reference. Keep fit's clipped extrema, .14 m height clearance, 1.5 m support limit, headroom checks and existing trace/ground-rise constraints (0..1.65 m); no silent changes to endpoint placement or tolerances.

Keep 16 m X/Z and 3D move limits and .2 rad shortest signed yaw; pose, finite-number, range/owner validation incl. wrap, copied/foreign tokens, and schema rejection. Preserve exact-sign ground walk, indexed physical surface heights, connected supported sheet, seams, reverse traversal, endpoint owned token, no reacquisition across gaps or through another deck. Fixed yaw translation remains continuous SAT with conservative bounds, contact semantics, existing tangency/opening handling, deterministic representative or explicit ambiguity. Do not silently change overlap/sweep/trace public behavior. Keep full continuous clearance of all moving body points and valid continuous ground reference, not just clear endpoints.

For move, use exactly the accepted model: trace along the entire original X/Z segment, fit the two real endpoint poses, linear interpolation of the **original endpoint bottoms**, shortest yaw interpolation, ground Y from original trace independently. The proof concerns this entire spatiotemporal path. Any subdivision is internal certification, **not new gameplay moves, re-fitting intermediate bottoms, changing the path or adopting intermediate tokens**. On clear only, return safe 1 and exact original destination owner/y/bottom. For every failed result preserve original owner and ground y and safe 0; diagnostics (including nested path, possible times, partial work) are not permission to advance. No contact response. No accepting sampled endpoints, no widening road, relaxed tolerances, unsafe broad-phase exclusions, disabled rails, false owner transitions, change to dimensions or silent return of clear at exhausted precision/work. Conservative uncertainty is permitted but must be measured honestly and substantially improved within the gates below.

## 4. Ordered implementation slices (finish a coherent slice before extending)

### Slice A — precision for fixed yaw

Eliminate the unnecessarily enclosing rectangle in **swept support**. Use the exact convex hull / Minkowski sum of the oriented rectangle and the displacement segment on X/Z (typically <=6 vertices), or an equivalently proven exact or safely conservative near-exact method. It must contain every footprint over the original interval; handle zero, side-only, forward-only, diagonal and reverse motion, floating point degeneracy and near-boundary arithmetic. In a connected sheet, walk/check all intersected physical rows/cells and boundary edges of this footprint, not unrelated layers, certify the full footprint union lies on the connected supported sheet from its legitimate starting/trace cell(s). Retain endpoint clipped heights, no unrelated refactor of fit. Treat genuine rail/boundary intersection and tolerance ambiguity conservatively; maintain existing numerical conservatism rather than subtracting an arbitrary epsilon. Document proof that edge/row reachability covers interior and all needed cells under the accepted topology, including cyclic seam. If a guarantee cannot be established for a geometry class, stop safely and report it.

Do not replace or weaken the already accepted fixed-yaw SAT. Reuse conventional fast paths and bounded scratch; prefer allocation-free or bounded allocation in hot queries. Test and checkpoint Slice A with the fixed-yaw portion of Appendix A and all affected existing checks. If a finer support query would alter documented status labels for some cases, preserve safety and explicitly document narrowly justified differences; don't break independent oracles to match a new implementation.

### Slice B — tighter certified rotating motion

Retain a cheap certification path for central/obvious-clear motion. On a genuine conservative-envelope failure where appropriate, refine using mathematically defensible tighter continuous yaw/translation envelopes, e.g., adaptive interval subdivision, midpoint-orientation bounds with subinterval pad 2*hypot(w,l)*sin(|subinterval yaw delta|/4), or rigorously bounded extrema, paired with continuous SAT for conservative interval shapes and precise swept-support bounds. Each interval must contain the body throughout it, using original global translation/bottom/yaw interpolation. Cover [0,1] completely (no gaps, endpoint only or jumping between intervals). Every real obstacle candidate must remain eligible for testing independent of deck identity; clear only if every subinterval is certified collision-free and supported plus original trace and height conditions valid. Use both collision and support precision; fixing only one envelope can leave substantial unnecessary stops. Certified open/tangent rules must be valid for the entire conservative subinterval; never treat tangent to an approximate shape as proof of safe physical passage unless mathematically justified.

Use deterministic order, bounded work across the **whole original move**, early success/definite failure when justified and fail closed for unresolved contact, precision or budget. Distinguish definite blocked vs envelope-only possible/uncertain; do not report padded envelope contact or its normal/time as a proved physical collision. If retaining original diagnostics on real hits, keep documented semantics; use ambiguous/null normal when proof is absent. No new persistent simulation state or partial success. A real contact with both endpoints clear must still be caught.

Existing per-operation geometry limits (2048 unique obstacle candidates, <=64 support cells, <=128 trace iterations, 8192 refs/tile and existing build limits) remain. Explicitly specify hard aggregate limits on interval evaluations (recommend a modest capped binary tree, no unbounded recursive refinement), tile/bucket scans, candidate/axis tests and support-cell/edge visits, including rechecks; ensure aggregate bound cannot be bypassed by per-child resetting. Prefer reusing a bounded candidate superset or efficient rejection fast paths where correct. Pick and justify final work ceilings using measured cost and practical accuracy; exercise each new cap deliberately and demonstrate recovery on subsequent calls. Do not simply multiply the cost of every query by the worst-case number of subdivisions or build geometry each tick. No unsafe acceptance when a cap fires.

## 5. Acceptance gates — objective precision before A3

All gates refer to the isolated model, not live driving or guaranteed no collisions outside its supported contract. Use baseline and candidate with the exact seeded tests; an unsuccessful or uncertain movement must stay atomic. Keep all prior regression coverage, fixtures, random seed/order, numerical bounds and meaningful assertions, no deletion or relaxation to fake a PASS. If a status-specific assertion legitimately becomes more precise for a true blocked move, preserve the safety/diagnostic assertion and report why; run the accepted original test suite on baseline, compare and identify every intentional assertion adjustment.

**Hard correctness gate:** zero false clear among all analytically known blocked cases, zero skipped interval or wrong-deck acceptance, zero wrong output token/endpoint or partial advancement, no new confirmed-clear regressions on central/ordinary, reverse, seam, crossing or other previous clear cases. Preserve all existing true blocks; verify initial embedded, tangent/open, boundary, subnormal and near-equality semantics, normal/time/safe behavior of fixed-yaw sweep, reuse of output and nested path storage, deterministic repeated status and bounded budgets. Sampled trajectories are supplementary falsification only; substantiate continuum claims mathematically and using independent references.

**Practical motion acceptance gate on unchanged original samples (supervisory targets):**

| Test | Required minimum target | Maximum unwanted stops | Allowed false clears |
|---|---:|---:|---:|
| Central clear movement | 2000/2000 | 0 | 0 |
| Near-rail fixed yaw | 1754/1754 | 0 | 0/246 |
| Near-rail steering | >=1517/1596 (>=95%) | 79 | 0/404 |
| Existing stationary rotation | >=252/265 (>=95%) | 13 | 0/135 |

The fixed-yaw flat oracle is exact and has excluded only gaps within 1e-7 in Appendix A; practical expectation is complete acceptance of its truly clear non-ambiguous inputs. Goal is to reduce avoidable rejections, not simply relabel them. If a legitimate numerical ambiguity remains or one target cannot be met within safe performance, report the exact failing samples, margin, evidence and cause; milestone is PARTIAL/FAIL for the missed gate, not permission to relax safety. Do not chase improbable pathological correctness/performance at the expense of reliable bounded operation. Also report largest positive clearance rejected and status histograms for each group, number of refinement invocations and work/cap distributions; all genuine blocks in above groups must still reject. Freeze both the baseline oracle and group order, reproduce 6,000 movements, 400 stationary samples.

**Generalization tests, not tuning to one track or one seed:**
- Independent straight rails on both sides with varied headings and physical clearances, translated coordinates (including accepted large coordinate range), mirrored and reverse travel, zero movement, stationary and moving rotation, lateral/diagonal drift, near corner and multi-cell contact, max valid movement/yaw, shortest-wrap yaw, both signs, exact touches and ± precision cases, invalid input. Add a *separate fixed seed* and document it, with at least 2,000 combined deterministic motion samples and independently known clear/blocked labels. Include a genuinely intermediate collision with clear endpoints and a truly clear case rejected by old envelopes. Compute analytic extrema of continuous rectangle projection independently of production code; special cases near tolerance fail closed and are classified separately (do not remove inconvenient samples).
- Independently check hull containment/support using segment clipping or equivalent independent half-space/geometry reference, including zero/near-zero vectors, exact row crossings/vertices/seam, along both directions, road width changes and curved/tapered cells. Establish truly clear and truly blocked cases rather than relying on solver self-comparison. No skipped/false supported gaps. Independent known answers on incline/bank and physical facet heights, actual clipped support and linear bottom references; a mid-segment slab/rail collision must not pass. Include lower and upper travel over a grade-separated crossing, lower underpass clear and blocked by underside for taller body or relevant rise, wrong ownership at same X/Z, crest or changing slope/bank, variable width, and both circuit directions. Preserve endpoint heights and tokens; use certified analytic/independent continuous cases where possible, describe unclassified difficult geometry separately.
- Keep original 1,200 independent fixed-yaw feasibility comparisons, 12,170 path intervals, 4,327 shallow-crossing precision checks, two figure-eight laps and 3,246 exact edge traces, and existing candidate saturation. If exact counts are influenced by modifications to test ordering, keep and rerun the unchanged seeded baseline suite separately to preserve comparability. Add explicit new refinement budget stops and subsequent clear/blocked recovery, deterministic status/work and output reuse incl. intentionally ambiguous cases, dense geometry. Stop if fundamental unsupported topology or mathematical gaps emerge, rather than building a different API.

## 6. Resource efficiency, performance and QA

Measure **same machine and Node version**, same unchanged fixture geometry, body config, sample sequence, warmup and repeat counts, idle machine, browser stopped. Use archived A2C.2B and candidate under separate processes and comparable ordering; repeat in alternating order if noisy. Baseline + candidate command for existing `node --expose-gc tests/body-bench.mjs`; add the practical paired near-rail benchmark using identical samples/labels, distinguish per-call tails from batch means. Use 5 warmups / 21 measured batches or documented stronger method. Report ordinary and dense six-call batches for realistic .60–.88 m moves and lower deck, near-rail fixed/turn clear and blocked, max/budget cases, build/memory, candidate/support/trace/interval-work metrics, fast-path/refinement rates, median/p95/max batch means and sampled individual p95/p99/max where meaningful. Compare actual execution costs (not merely a result with different acceptance), output/checksum, retained heap/buffers using stated GC/method, allocations/reuse only where measured. Do not use unrelated benchmark results to substantiate 60 FPS or thermal claims.

Performance guardrails (supervisory targets, matched median of repeated measurements if noisy, not a global device FPS gate):
- Ordinary six-move batch median <=1.15x and p95 <=1.25x accepted baseline on matched workload; dense ordinary six-move median <=1.25x and p95 <=1.35x. Investigate/justify anything outside these; if reproducible and unjustified, mark the gate FAIL/PARTIAL. No arbitrary tolerance for unexplained severe spikes. Report lower-deck and per-method costs and compare for regressions.
- Near-rail refinement may cost more than instant false rejection, but must be bounded and practical. On this personal laptop aim for six-move median <=2 ms ordinary near-rail, <=4 ms dense near-rail where measured, with credible tails and explicit worst path work counts; these are planning targets, not device-independent promises. Provide both clear/blocked and near-contact timing so an artificially cheap stop cannot masquerade as progress. Explain and profile outliers and resource changes, no hidden cap exhaustion/frequent fallback. Do not sacrifice a correctness gate for performance. Any materially missed practical target is reported with data and recommended bounded next action, no automatic new scope.
- Avoid permanent memory bloat, per-call mesh creation, unnecessary allocations/GC or heavyweight new dependency. Keep ordinary fast path fast; measure build/retained memory. New work limits must be exercised and numerically described, not just declared. Benchmark cost is isolated geometry only.

Regression: run all applicable syntax checks and all 18 existing Node suites per tests/README.md plus new suites, including original track-definition oracle (`tests/neon-loop-v4.json` Git blob `2c9059a26cce2d027a8f7b56eeaa655b4549848b`), old schema 1–5 and records, input validation, trace and finite-body behavior. Count genuine checks; on candidate include new files. Run git diff --check, inspect exact changed paths and reachable import graph; legacy production runtime, config VERSION, Neon Loop and reachable assets/modules byte-identical to baseline (compare tree/blob IDs; no new schema 5 import reachable from boot). Preserve old behavior, no change to public version. No unrelated fixes; report discoveries separately.

Legacy Chrome/Browser smoke per AGENTS.md and tests/README.md: boot/menu/version on pinned imports, six-racer Medium solo (finish if harness supports), controls/all cameras, fire/pickup, pause/resume, viewport/layout/fullscreen, no unexpected console errors, two-client/Direct and a scoped mixed finish/health/result/rematch regression. Use existing harness; test affected controls/combat/net with documented commands; no synthetic favorable FPS as safety evidence. Execute all applicable mandated AGENTS.md checks or state explicitly which are not run and why; if required evidence missing, no blanket PASS. Use matched representative High/Low legacy solo/mixed/stress timings if feasible without compromising checkpoint, especially report max/p99/spike counts and baseline vs candidate. No repeated prolonged unrelated playtests in an isolated code task. If existing known frame spikes reproduce, distinguish baseline vs new regression; unconditional 60 FPS is not verified and is not a proxy for isolated collision quality. No claim of physical Android/iPhone, distributed/cellular/four-human, battery/thermal, actual schema 5 live handling or player enjoyment acceptance.

## 7. Git, documentation and report obligations

- Archive this exact prompt in repo as specified. Update docs/tracks.md with exact changed support/rotation algorithm, proof sketch (geometry/enclosures, connected support, continuous cover, tolerance), statuses/diagnostics, invariant semantics, resource limits and examples, reproduce tests/benchmark. Update tests/README.md and AGENTS.md only as necessary; preserve all historical decisions. Keep relevant tests in repo, including Appendix A verbatim oracle logic and independent generalization tests; no standalone ad hoc test files at root after cleanup. Prior report and Neon Loop oracle unchanged.
- Coherent checkpoints: (1) fixed-yaw slice tested and archived, (2) bounded turning refinement tested, (3) consolidated QA/docs/reports. Commit/push verified coherent slices to existing development branch only; stage explicit changed paths and inspect. No public version increase. Verify remote SHA after each authorized ordinary non-force push. No unrelated worktrees, caches, credentials, CDN copies, browser profiles or temp archives in Git. Follow AGENTS.md: on push failure stop and report, no retry/workaround without owner direction.
- Usage: owner reports ~90% at start; actual allowance may not be visible to Codex. Inform owner at meaningful checkpoints; suggest reviewing at 30% remaining, checkpoint/stop near 25%. If owner says stop or usage/time limits loom, do not start more implementation or costly multi-minute QA before safely backing up coherent WIP. Document incomplete/blocked items, exact local/remote refs and latest results; ordinary authorized dev commit/push only if safe/possible. A partial checkpoint is not acceptance. Stop temporary Chrome/dev server/test processes and report anything still running.
- Provide `docs/reports/v0.7.0-a2c3-codex.md`: baseline/candidate identities, root cause, actual implementation/proof and numeric limits, changed paths, all gates separately PASS/FAIL/NOT TESTED, paired baseline/candidate raw counts/timings, regression/benchmark commands and logs summarized with environment, intended differences and untested areas, exact defects/reproducers, recommendations; no invented success. Keep tests reproducible from committed scripts. Describe tolerance ambiguities and every cap; show old vs new outcomes and deltas with denominator.
- Provide `docs/reports/v0.7.0-a2c3-handoff.md`: branch, exact local/source/final/remote SHAs (report-only final commit can be distinct from source), work status, sync evidence, remaining gates, commands and process cleanup. If report cannot include its own final commit SHA, report it in chat and include retrievable preceding source SHA, not a self-referential fabrication.

## 8. Final response and STOP

Give a concise technical report summary with exact SHA(s), changed files, precision comparison table, safety/owner and performance gates, regression counts, actual limitations and whether every gate passed. Technical PASS only if the isolated contract, matched motion precision, all applicable correctness/regression gates and practical resource evidence support it. Distinguish reported vs proven; do not equate technical pass to gameplay integration, physical performance, production authorization or final V1 acceptance. If numbers miss a gate, mark PARTIAL/FAIL and recommend the smallest next action, without starting it. Verify clean/synced dev and unchanged main refs, cleanup, then stop. **Wait for independent supervisor review and separate explicit owner approval before anything further.**

## Appendix A — exact prior independent 6,000-motion straight-rail audit

Use this exact script for baseline/candidate comparison (root of isolated review/export tree); when committing as a tests/ script adjust only relative import paths to preserve the same code, seed/order, fixtures and assertions. For the additional gates, assert the expected counts and add separate tests without replacing this comparison. The baseline true-clear labels follow the analytic continuous projected maximum; an input classified honestly as blocked must not be accepted.

```js
import assert from 'node:assert/strict';
import {createCollision} from './js/track-collision.js';
import {straight} from './tests/body-fixture.mjs';
const w=createCollision(straight()), r=w.road, L=w.config.halfLength, W=w.config.halfWidth;
let seed=32891;
const rnd=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32);
const reach=a=>L*Math.abs(Math.cos(a))+W*Math.abs(Math.sin(a));
function maximum(a,d,z,dz,s) {
  const ts=[0,1];
  if (d!==0) {
    for(let k=-8;k<=8;k++) {
      const t=(k*Math.PI/2-a)/d;
      if(t>0&&t<1) ts.push(t);
    }
    ts.sort((x,y)=>x-y);
    const ends=ts.slice();
    for(let i=1;i<ends.length;i++) {
      const lo=ends[i-1],hi=ends[i],c=a+d*(lo+hi)/2;
      const A=L*Math.sign(Math.cos(c)),B=W*Math.sign(Math.sin(c));
      const q=-s*dz/(d*Math.hypot(A,B)),phi=Math.atan2(A,B);
      if(Math.abs(q)>1) continue;
      for(const v of [-Math.acos(q),Math.acos(q)])for(let k=-4;k<=4;k++){
        const t=(v+2*Math.PI*k-phi-a)/d;
        if(t>lo&&t<hi)ts.push(t);
      }
    }
  }
  return Math.max(...ts.map(t=>s*(z+5+t*dz)+reach(a+d*t)));
}
for(const kind of ['central','near-rail','near-rail-fixed']) {
  const stat={attempts:0,blocked:0,clear:0,accepted:0,falseReject:0,falseClear:0,rejectionStatus:{},maxClearanceRejected:0};
  for(let i=0;i<2000;i++) {
    const a=Math.PI/2+(rnd()-.5)*.7, d=kind.endsWith('fixed')?0:(rnd()-.5)*.396;
    const s=rnd()<.5?1:-1;
    const z=kind==='central'?-5+(rnd()-.5)*2:-5+s*(4-reach(a)-(.0001+rnd()*.65));
    const dz=(rnd()-.5)*.7, dx=.6+rnd()*.28;
    const x=180;
    const o=r.column(x,z).hits.find(h=>Math.abs(h.y)<1e-9).owner;
    assert.equal(w.fit(x,0,z,a,o).status,'clear');
    const gap=4-Math.max(maximum(a,d,z,dz,1),maximum(a,d,z,dz,-1));
    if(Math.abs(gap)<1e-7)continue;
    const out=w.move(x,0,z,a,o,x+dx,z+dz,a+d);
    stat.attempts++;
    if(gap<0){
      stat.blocked++;
      if(out.status==='clear')stat.falseClear++;
    }else{
      stat.clear++;
      if(out.status==='clear'){stat.accepted++;assert.equal(out.safe,1);assert.equal(out.owner,r.column(x+dx,z+dz).hits[0].owner);}
      else{
        stat.falseReject++;
        stat.rejectionStatus[out.status]=(stat.rejectionStatus[out.status]||0)+1;
        stat.maxClearanceRejected=Math.max(stat.maxClearanceRejected,gap);
      }
    }
    if(out.status!=='clear'){assert.equal(out.safe,0);assert.equal(out.owner,o)}
  }
  console.log(kind,JSON.stringify(stat));
  assert.equal(stat.falseClear,0);
}

```
