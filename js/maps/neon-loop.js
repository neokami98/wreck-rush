// Wreck Rush — map data: "Neon Loop".
// Change trackVersion whenever the layout changes so saved best laps do not carry over.

import { freezeDefinition } from './definition.js';

const NEON_LOOP = freezeDefinition({
  schemaVersion: 1,
  layout: 'circuit',
  id: 'neon-loop',
  name: 'Neon Loop',
  trackVersion: 4,
  track: {
    // Closed loop, driven in list order. x, z in metres.
    // v3: the east loop is longer and rounder so clean main laps run ~54 s at
    // the higher v0.4 top speed; the west sweeper and shortcut region are
    // unchanged in shape. v4: same layout, new best-lap key for the v0.6.1
    // 36 m/s top speed.
    controlPoints: [
      [-130, 125], [-55, 125], [20, 125], [95, 120],
      // Turn 1 sweeper and long east loop
      [170, 108], [250, 88], [320, 50], [370, -6], [396, -76],
      [396, -150], [372, -218], [328, -266], [268, -282],
      [212, -262], [172, -222], [146, -172], [124, -118],
      // Turn 2 into the chicane
      [78, -136],
      // Chicane
      [28, -160], [-12, -123], [-52, -153],
      // Bottom sweep
      [-102, -134], [-168, -164], [-240, -182], [-308, -156],
      // West sweeper
      [-356, -106], [-390, -45], [-396, 25], [-362, 84], [-308, 118],
      // Final corners back to the main straight
      [-248, 140], [-182, 122],
    ],
    sampleSpacing: 1.5,
    halfWidth: 9.1,            // 18.2 m road: four cars abreast with room to fight
    startPoint: [-90, 125],
    gridBack: 9,
    laps: 3,
    checkpoints: 28,
    // Metres along the route, then the left, centre and right icons.
    // A shortcut row uses distance from its own entrance.
    pickups: [
      [45, 'shield', 'missile', 'mine'],
      [183, 'missile', 'bolts', 'nitro'],
      [340, 'mine', 'shield', 'repair'],
      [520, 'bolts', 'nitro', 'shockwave'],
      [705, 'storm', 'repair', 'missile'],
      [880, 'shockwave', 'bolts', 'shield'],
      [1050, 'nitro', 'storm', 'mine'],
      [1240, 'repair', 'shockwave', 'bolts'],
      [1410, 'missile', 'mine', 'nitro'],
      [1610, 'shield', 'storm', 'repair'],
      [1800, 'shockwave', 'missile', 'bolts'],
      [170, 'nitro', 'mine', 'shield', 'shortcut'],
      [2010, 'storm', 'shield', 'mine'],
    ],
    pickupSpacing: 4.7,
    shortcutPickupSpacing: 3.55,
    // One shortcut: branches off the bottom sweep (s ~1523), runs straight up
    // the inside of the west sweeper and rejoins it (s ~1967). Its entry and
    // exit arcs are ~44 m radius, so it is flat-out in top speed without
    // drifting. Narrower than the main road.
    shortcut: {
      controlPoints: [
        [-264.03, -177.38], [-271.41, -174.34], [-278.12, -170.02], [-283.93, -164.56],
        [-288.67, -158.14], [-292.17, -150.97], [-294.31, -143.29], [-295.04, -135.34],
        // Straight past the west sweeper
        [-295.04, -106.54], [-295.04, -77.74], [-295.04, -48.94], [-295.04, -20.14],
        [-295.04, 8.67], [-295.04, 37.47], [-295.04, 66.27], [-295.04, 95.07],
        // Exit arc back onto the sweeper
        [-294.24, 103.46], [-291.86, 111.54], [-287.99, 119.02], [-282.78, 125.64],
        [-276.4, 131.14], [-269.1, 135.34], [-261.14, 138.08],
      ],
      halfWidth: 5.7,          // 11.4 m wide, still narrower than the main road
    },
  },
});

export default NEON_LOOP;
export { NEON_LOOP };
