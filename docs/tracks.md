# Circuit definitions · schema 1

A1 is an internal compatibility checkpoint. Neon Loop is the sole shipped circuit. The game still identifies itself as v0.6.5.

## Registration

`loadDefaultTrack()` in [registry.js](../js/maps/registry.js) registers the statically imported Neon Loop and resolves its ID inside the boot error boundary. No URL, network message or saved preference selects a map. The returned `{ definition, track }` supplies the record identity and the single runtime instance shared by all modes for the page lifetime.

`createTrackRegistry(definitions)` takes an iterable of trusted plain data. It validates fields, constructs one Track per supplied entry, checks the resulting placements, freezes the input data recursively and publishes a private table with `get(id)`. Unknown IDs and duplicate registration throw. A failed batch publishes nothing. Repeated lookup returns the same entry. Start a separate registry for independent mutable sampling buffers and projection scratch space. Register only what is needed. The two extra definitions live exclusively in tests.

## Data contract

- `id` is a permanent lowercase alphanumeric slug with optional hyphens or underscores between groups. `name` is a nonblank display string. `trackVersion` is a positive integer controlling record compatibility. Change it for a changed course or record-affecting speed change. Adding or moving pickups alone keeps it. The saved key remains `wr_best_lap_neon-loop_v4`.
- `schemaVersion: 1` describes the data format independently of record compatibility. Only `layout: 'circuit'` is supported. Unknown object fields, extra coordinate components and unsupported routes are errors. The `track` object remains the existing Track constructor input.
- Coordinates are finite `[x, z]` pairs in metres on a flat plane. Drive in array order. Main `controlPoints` need at least three distinct non-collinear points. Closure is automatic. Each route must have unique points and nondegenerate segments. The optional `shortcut` can be absent or null. Its open `controlPoints` need at least two points. Both ends meet the main road at distinct progress values.
- `sampleSpacing` targets uniform arc-length samples. The nearest main sample to `startPoint` becomes zero and must lie within the main `halfWidth` of that reference. Widths are constant per route. Omitted or null shortcut `halfWidth` retains Track's 65% default. Positive lateral offset is right of travel. Progress increases forward and wraps at lap length. Shortcut progress interpolates over the replaced main span.
- `gridBack` places the solo car a positive distance behind zero, less than one lap. Competitive rows continue to use CONFIG.multiplayer.grid. Integer `laps` starts at one and `checkpoints` at two, including the finish. One intermediate line is the minimum for ordered progress.
- `pickups` is an ordered array, possibly empty. Each row is `[metres, left, centre, right]` with optional fifth value `main` (default) or `shortcut`. Use exact [item IDs](../js/items.js). Distance starts at zero on the chosen route. The main finish wraps to zero so use less than its length. The shortcut includes its endpoint. Use physical shortcut distance from entry. `pickupSpacing` and `shortcutPickupSpacing` are positive lateral lane offsets required on routes with rows, no greater than that route's half-width.
- Resource guards bound dense sampling to 1,024 controls per route, length to 100 km and resampling to 65,536 samples per route. The last check runs when the actual length becomes available, before allocating sample buffers. Positive metre inputs and control segments must exceed the resampler's 1e-9 m degeneracy threshold and stay within 100 km. These are construction limits, not performance approval for larger maps.

## Later work

Introduce a separately validated format and dispatch by schema and layout before constructing any different geometry. Variable widths, multiple named routes, height, banking, overlaps and open arenas require matching solver and consumer support. Schema 1 does not certify arbitrary topology, collision clearance, racing lines or playability. Keep advanced data unavailable until progress, AI, combat, scene, HUD, resource lifecycle and multiplayer compatibility have been verified. A1 adds no selection UI or wire fields.

See the [brief](Wreck-Rush-v0.7.0-A1-Codex-Prompt.md) and [reproduction guide](../tests/README.md).
