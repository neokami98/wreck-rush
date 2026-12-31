# Wreck Rush v0.7.0-A2C.3-C1 — Focused Dense-Motion Performance Correction and Verification

**Owner:** Niranjan | **Approved:** 1 January 2027 (IST)  
**Status:** Authorized for C1 only; implementation, final tests and independent review pending.  
**Local repository:** `D:/Open Code Projects/wreck-rush` (personal laptop; Projects plural)  
**Origin:** `https://github.com/neokami98/wreck-rush.git`  
**Branch:** `dev/v0.7.0-a`  
**Exact initial development SHA:** `22441dcfaaaef3f85fd9c70def057fce58135719`  
**Unchanged main:** `b6d2e30ddf00d70c343f221aef39859a6f1dc474` (production v0.6.5)

## 1. Objective and strict boundary

The owner approved **A2C.3-C1 only**, after the supervisor independently reproduced the successful A2C.3 motion-precision gates and identified a narrow dense long-turn performance issue. Quality over quantity; optimize the proven cost before A3. Do not reopen accepted collision/track foundations, redesign the solver or integrate it into gameplay.

Authorized: a conservative per-interval obstacle AABB prefilter (or equally small, independently justified equivalent) in the isolated schema 5 rotating-motion certification, associated counters/tests, matched performance verification and focused documentation/reporting. Preserve the exact existing public collision contract, movement/ownership and physical dimensions. Prefer a small patch; no new dependency or expense.

**Prohibited:** gameplay integration, A3–A6, altering actual vehicle/AI/combat/network/rendering/HUD/track runtime, new tracks/arenas, source import into production boot, changing VERSION/trackVersion, changing physical body/rails or tolerances, weakening safety, unbounded refinement, unrelated legacy FPS/layout fixes, release, main changes, merge, deployment, force-push, or starting the next milestone. AGENTS.md release instructions do not authorize a release here. Stop at C1.

## 2. Continuation and usage policy — crucial

The owner reports approximately **20% remaining allowance**, expected to reset in a few hours (owner report, not a guaranteed reset time). Owner authorizes continuing the same C1 after reset, not losing or discarding progress. This overrides the previous generic 25% checkpoint threshold for this specifically approved low-allowance start; it does not waive safety or authorize other work.

- Verify initial path, exact HEAD and fetched remote dev/main refs, Git clean status/upstream, Node and relevant machine info. If already resuming an explicitly recorded C1 checkpoint, verify that exact checkpoint, its ancestry to 22441dcf and clean sync instead of resetting to initial SHA. Stop on unexpected state. No blind pull, stash, reset or switch. Supervisor rechecked both GitHub refs at approval; local state remains your responsibility.
- Archive this exact brief as `docs/Wreck-Rush-v0.7.0-A2C.3-C1-Codex-Prompt.md`. Read relevant sections only: AGENTS.md, docs/tracks.md A2C.3, tests/README.md, docs/reports/v0.7.0-a2c3-codex.md and handoff, js/track-collision.js, js/maps/body-obstacles.js/support and existing tests.
- **Phase 1, first safe checkpoint:** reproduce the two relevant dense cases (short targeted run), implement the narrow change and proof/counters, run immediately relevant syntax/body tests and compare outputs. Record any missing tests explicitly. Archive the brief, source, relevant tests and progress/handoff, commit and ordinary push to the existing dev branch only, verify remote equality. Do not wait for full long benchmarks or browser checks before backing up. If insufficient allowance to finish implementation, first save a clear coherent partial checkpoint/notes (or stop without source changes if appropriate), no fabricated completion.
- Ask owner to monitor actual usage; it may not be visible to you. When approaching about **10%**, report state and prioritize checkpoint/push; by about **5%**, stop new work and finish the handoff/push/cleanup if permitted. If quota becomes unavailable suddenly, on reset resume from actual last recorded local/remote state, not from a stale commit or a destructive reset. Never assume push succeeded; if push fails stop immediately and report exact SHA/status, no repeated attempts without direction. Exact local and remote status always beats estimate.
- **Phase 2, after reset if necessary:** complete the remaining regression/paired benchmark/reporting checks from the checkpoint. Preserve scope; the reset is continuation authorization for C1 only, not A3 or more changes. Use a concise report/checklist with completed, partial and pending tests so there is no redundant audit on resume.
- Stop any temporary process or preview before interruption/final handoff. Do not deliberately exhaust the allowance without safely preserving work. No unrelated long Chrome runs or broad investigation of the already-known legacy performance/layout issues.

## 3. Established evidence (not fresh implementation results)

A2C.3 accepted precision/safety for the tested isolated contract; overall PARTIAL. Supervisor verified all 13 changed paths, 76 repository blobs, 67 syntax checks and all 22 Node suites independently, original oracle and exact archived brief, all 20 live boot-reachable modules unchanged. Final source checkpoint 50ec151cc32bc7fbcda7ea220be51092370be537, final QA/report child 22441dcf. Main unchanged.

| Original test, genuine clear | A2C.2B | A2C.3 final (preserve or improve within safety) |
|---|---:|---:|
| Central | 2000/2000 | 2000/2000 |
| Fixed yaw | 1500/1754 | 1754/1754 |
| Steering | 1081/1596 | 1590/1596 |
| Stationary rotation | 199/265 | 263/265 |

835 -> 8 unwanted stops; 785 true blocks rejected, zero false clears. Additional existing seed 734021: 1932/1937 accepted genuinely clear, 1063 true blocks rejected; five conservative stops. Independent additional supervisor 6000-motion audit, seed 9150371, custom dimensions (Appendix A): 3994 genuinely clear, 3958 accepted; 2006 blocked all rejected, zero fixed rejections, 36 conservative turning rejections, no false clear. All atomic failures retain original owner and y, safe=0.

Windows A2C.3 ordinary six-query median/p95 ratio .887/.769 versus A2C.2B (gates 1.15/1.25), dense .966/1.068 (gates 1.25/1.35); practical short near-rail median .403 ms ordinary, 1.941 ms dense. Those gates passed. The following stress workload did not:

- `eight(10,true,128,.005)`, 1349 cells / 48564 faces, start station 60, destination 69, default body, +.19 rad yaw added to start yaw, lateral .74 and .745. Use the exact `tests/body-tails.mjs` cases (not an approximation). Both span 33 trace records and have 163 root candidates; .74 clear (9 intervals, 1332 total SAT tests, 88 support visits), .745 budget stop (11 intervals, 1590 total SAT tests, 83 visits).
- Windows previous six-move median/p95/max in ms: .74 5.042/6.367/8.910; .745 6.253/8.500/9.187. Single wall-time maxima 47.38/79.86 ms not reproduced at magnitude in separate profiling. Those long paths are stress cases, roughly 10–15 normal tick lengths, not normal tick workloads. Independent Linux reproduction had same work counts/results, medians 1.669/1.811 ms; different hardware, not a rebuttal of the Windows miss.
- Supervisor scratch diagnostic **did not skip any test or change results**: counted per-interval AABB disjointness before each original separator call, using the same conservative padded X/Y/Z criteria as existing obstacles. .74: 1054/1321 turn SAT calls AABB-disjoint (~79.8%), zero separator hits among them. .745: 1316/1579 (~83.3%), zero separator hits among them. Both include the root turn interval and exclude 11 endpoint SAT tests. This identifies potentially redundant narrow-phase work; actual speedup still unverified.
- Legacy browser controls/combat/Direct/mixed/solo/health/rematch passes were Codex-reported. First DPR2 layout test failed then same candidate repeat and baseline control passed. Legacy uninterrupted 60 FPS FAIL (candidate High stress 150 ms, baseline 133.4 ms). Runtime and browser blobs unchanged; not caused or fixed by isolated collision code on present evidence. Physical phones, distributed cellular/four-human, thermal and live schema 5 driving remain open, not part of C1 implementation.

## 4. Technical correction

Read the exact `turn()` path in `js/track-collision.js`. It builds the conservative root obstacle list once, then repeats separator SAT on retained candidates in each dyadic subinterval. In C1, calculate a conservative swept AABB for the current padded interval shape **once per interval** (not once per candidate). Use the accepted body-obstacles bounding formula: X/Z extents from absolute yaw sin/cos times padded half extents; translation min/max displacement in each axis; bottom Y to Y+height; retain at least the existing outward numerical padding of 1e-8 m. Include the entire original linear interval in all axes. Reuse existing trusted shape AABB (including full vertical slab extrusion/rail panel). Skip expensive SAT only for a strictly certified disjoint candidate; touching, threshold, uncertain/NaN or ambiguous comparisons go to the original SAT or fail closed, never clear by assumption. Preserve both deck obstacles and all physical candidates.

Use root retained candidate list for the child test, or an equivalently rigorous bounded superset. **Do not prune a candidate from future or sibling intervals solely because it was disjoint from another padded interval**; conservative child enclosures can protrude outside their parent's padded approximation. Keep deterministic candidate order and no child grid rescan unless mathematically necessary and specifically justified within scope. The root superset contains the actual entire physical motion. Do not skip the original proof of continuous cover, use endpoint-only tests or open-touch escape on padded turns. No intermediate fit, altered bottom trajectory, token re-acquisition or changed step size. The exact support/trace/fit model, fixed-yaw sweep/contact semantics, tolerance, numeric ranges and endpoints remain unchanged.

Keep existing global depth/credit and resource bounds. Current depth six, 30 weighted child credits, <=31 intervals; <=2048 unique candidates per root scan, 64 support cells, 128 trace iterations, 8192 tile references, <=8064 existing total candidate/primitive work bound (incl. endpoint fits and root) and existing construction limits. **Do not use fewer executed SAT tests to silently increase allowed intervals, candidate scans or support work.** Count actual broad-phase candidate comparisons/visits even when SAT is skipped (distinct counters for candidate visits, AABB skips and actual SAT, separately account endpoint fits). Explain exact worst-case bounds and what is counted. Keep telemetry cheap and reusable; no new per-primitive allocations. The .745 budget-stop case should remain fail-closed under the same limits; do not classify it as physically clear without proof. Keep failure safe=0 and original token/y, ambiguous contact diagnostics and deterministic output reuse.

Review boundary roundoff, mirrored/translated geometry up to supported coordinate limits, finite height and lower deck underside, tangent/opening contacts, zero/tiny displacement, shortest yaw wrap, near parallel and subnormal cases. In particular, a filter that excludes a genuine slab/rail intersection, changes a known blocked outcome to clear, or forgets future intervals is an absolute FAIL. Do not change or delete accepted test assertions or regenerate expected values. Add a focused independent regression which verifies the prefilter against the unfiltered candidate/separator (or independent analytic continuous geometric reference) including tangency, nearly touching and negative coordinates and deeply translated geometry; retain whole-move outcomes and work-cap recovery. Validate that actual candidates and hardware timings, not just a counted loop, improve.

## 5. Acceptance and measurements

Use archived exact starting SHA 22441dcf in a separate temp directory; copy only new comparison driver(s) if needed; never mutate the baseline. Run both versions on this laptop under same Node/machine/power regime, no Chrome/background heavy load, same fixture, samples, warmups and batches. Record actual hardware/OS/Node, time units and AC/background/mode if known; do not mix Windows and Linux timings. Do a short initial probe, then repeat paired `node --expose-gc tests/body-tails.mjs` and `node --expose-gc tests/body-bench.mjs`, `node --expose-gc tests/body-precision.mjs` (plus relevant gates) after checkpoint/reset. Alternate order with at least two measured pairs; if results are noisy, a third pair. Five warmups / 21 measured batch means (or existing exact harness) plus individual tails. Report medians/p95/max of six consecutive motions in ms, p95/p99/max of singles, status, root candidates, candidate visits, actual SAT and AABB skips, intervals, support/trace, checksum, memory/build retention; if profiling GC/scheduling, separate instrumentation and do not infer causality from coincidence alone. Baseline and candidate must have matched results and useful work; don't score a quick false stop as speedup.

| Gate | Target |
|---|---|
| .74 dense long turn | Clear, exact endpoint owner/y, safe 1; six-move median <=4 ms on owner laptop |
| .745 dense long turn | Preserve fail-closed budget outcome (no unchecked extra work), original owner/y safe 0; six-move median <=4 ms on owner laptop |
| Long-turn work | Aim >=70% reduction of actual rotating-interval SAT tests in both exact probes, per prior diagnostic; account all AABB visits and preserve bounds. Do not count endpoint skips as an optimization. |
| Ordinary six-move relative median/p95 vs current A2C.3 | <=1.15x / <=1.25x |
| Dense ordinary six-move relative median/p95 vs current A2C.3 | <=1.25x / <=1.35x |
| Short near-rail practical six-query median | <=2 ms ordinary / <=4 ms dense; no material tail regression |
| Precision/hard correctness | No new false clear or new rejection of previously certified reference cases; at least preserve 2000/2000, 1754/1754, 1590/1596, 263/265 and all known blocks, 3000-motion and Appendix A results; exact atomic owner/y for failure, endpoint token/bottom on clear |
| Caps/recovery | Identical bounded depth/credits or strictly justified tighter bound; no hidden excessive work, diagnostic no partial advancement; reusable outputs, repeat after budget/possible stops |

Targets are for the isolated solver, not live FPS or physical thermal certification. If device performance is too variable, document exact individual paired results and evidence rather than inventing pass/fail. If 4 ms remains reproducibly missed after the bounded improvement, report PARTIAL and the limiting cost. Do not chase indefinite optimization or secretly broaden to unrelated systems. If no consistent useful performance improvement or safety proof, stop and recommend review; no automatic further correction.

**Full regression after early checkpoint:** all 67 existing syntax and 22 existing Node suites (plus new/changed scripts) per tests/README, preserve exact old fixtures, Neon Loop v4 oracle blob 2c9059a26cce2d027a8f7b56eeaa655b4549848b, all 20 production-reachable JS and index/css/game assets byte-for-byte; compare ref trees and reachable imports. Run original 6000 and 400 stationary, transformed 3000, full path/feasibility and new tests. Repeat Appendix A independently matched on baseline and candidate, preserve outputs. No assertion removal; record every check PASS/FAIL/NOT TESTED. Verify git diff --check for this new range; exact Markdown archive hard breaks, if any, identify separately rather than alter approved brief. Keep prior history.

Perform applicable AGENTS.md legacy checks and focused Chrome/Browser smoke per existing harness after resource testing if allowance/tooling permits. Since live tree/harness must be unchanged and was just comprehensively exercised, do not re-run long racing/RTC/performance repeatedly to investigate unrelated known frame/layout failures; distinguish prior reported evidence from fresh smoke and explicitly mark unrun checks/limitations. If boot graph changes, scope violation, stop. No claim physical Android/iPhone, thermal, actual schema 5 racing, public RTC or uninterrupted 60 FPS PASS. Never waive unrun required evidence with blanket pass.

## 6. Reports, checkpoints and stop

- Keep diff narrow, archive exact brief, update docs/tracks.md resource proof and tests/README.md commands to reflect implemented counters/contract. Existing reports remain intact. AGENTS.md only if necessary to keep local instructions accurate.
- Create/update `docs/reports/v0.7.0-a2c3-c1-handoff.md` **at first checkpoint** with branch, exact base/local/pushed SHA (record preceding source SHA in report plus final SHA in chat to avoid self-reference), tested/untested/unfinished items, live usage/stop reason, exact resume commands, safe cleanup. Do not repeat finished tests after reset unless materially needed.
- Final `docs/reports/v0.7.0-a2c3-c1-codex.md` records cause, proof and conservative filtered work counters, changed paths, baseline/candidate paired timing/raw results, precision/independent regression, caps, all tests and limitations, exact checkpoints. Include both dense probes and ordinary/near-rail results, whether each config gate met, tail data, remaining risk, separate legacy open observations.
- Commit/push coherent early and final checkpoints to dev/v0.7.0-a only (ordinary push, no force and no push retries on failure); verify exact remote equality and main unchanged, clean local status, stop temporary processes. If usage stops in between, preserve exact partial state and resume later only within this authorized milestone. No A3, no main, no deployment.
- Return concise delivery with exact SHA(s), report links, PASS/PARTIAL/FAIL and untested evidence. Wait for independent supervisor review and owner approval of any further stage.

## Appendix A — additional independent custom-body reference from supervisor

Run in a verified isolated checkout root; use the same scratch oracle baseline and candidate (or commit a test with imports adjusted only, preserve seed, samples and meaning). Baseline counts: 3994 clear, 3958 accepted, 2006 blocked, no false clears, 0 fixed rejects, 36 conservative turn rejections. Tests use physical analytic continuous extrema, not sampled-only positions. Do not change tolerances or oracle to make performance appear favorable.

```js
import assert from 'node:assert/strict';
import {createCollision} from './js/track-collision.js';
import {straight} from './tests/body-fixture.mjs';
let seed=9150371;
const rnd=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32);
const reach=(a,L,W)=>L*Math.abs(Math.cos(a))+W*Math.abs(Math.sin(a));
function edgeMax(a,d,z,dz,s,L,W){
 const times=[0,1];
 if(d){
  for(let k=-8;k<=8;k++){const t=(k*Math.PI/2-a)/d;if(t>0&&t<1)times.push(t);}
  times.sort((x,y)=>x-y);
  const ends=times.slice();
  for(let i=1;i<ends.length;i++){
   const lo=ends[i-1],hi=ends[i],m=a+d*(lo+hi)/2;
   const A=L*Math.sign(Math.cos(m)),B=W*Math.sign(Math.sin(m)),q=-s*dz/(d*Math.hypot(A,B)),phi=Math.atan2(A,B);
   if(Math.abs(q)>1)continue;
   for(const v of [-Math.acos(q),Math.acos(q)])for(let k=-4;k<=4;k++){
    const t=(v+2*Math.PI*k-phi-a)/d;if(t>lo&&t<hi)times.push(t);
   }
  }
 }
 return Math.max(...times.map(t=>s*(z+5+t*dz)+reach(a+d*t,L,W)));
}
for(const [L,W] of [[2,1],[3,1.8],[2.5,2.4],[2.9,1.02]]){
 const world=createCollision(straight(),{halfLength:L,halfWidth:W}),r=world.road;
 const stat={L,W,clear:0,blocked:0,accepted:0,falseClear:0,fixedReject:0,turnReject:0,maxGapRejected:0,ambiguous:0};
 const out={};
 for(let i=0;i<1500;i++){
  const a=(rnd()-.5)*6,d=i%3===0?0:(rnd()-.5)*.399,side=rnd()<.5?1:-1;
  const z=-5+side*(4-reach(a,L,W)-(.00005+rnd()*.55));
  const x=200,dx=(rnd()-.5)*30,dz=(rnd()-.5)*1.6;
  const token=r.column(x,z).hits[0].owner;
  assert.equal(world.fit(x,0,z,a,token).status,'clear');
  const gap=4-Math.max(edgeMax(a,d,z,dz,1,L,W),edgeMax(a,d,z,dz,-1,L,W));
  if(Math.abs(gap)<1e-7){stat.ambiguous++;continue;}
  const m=world.move(x,0,z,a,token,x+dx,z+dz,a+d,out);
  if(gap<0){stat.blocked++;if(m.status==='clear')stat.falseClear++;}
  else {stat.clear++;if(m.status==='clear')stat.accepted++;else {if(d)stat.turnReject++;else stat.fixedReject++;stat.maxGapRejected=Math.max(stat.maxGapRejected,gap);}}
  if(m.status==='clear'){assert.equal(m.safe,1);assert.equal(m.owner,r.column(x+dx,z+dz).hits[0].owner);assert.equal(m.y,0);}
  else{assert.equal(m.safe,0);assert.equal(m.owner,token);assert.equal(m.y,0);}
 }
 console.log(JSON.stringify(stat));
 assert.equal(stat.falseClear,0);
}
```
