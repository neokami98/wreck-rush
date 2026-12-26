// Wreck Rush — map data: "Neon Loop".
// Change trackVersion whenever the layout changes so saved best laps do not carry over.

const NEON_LOOP = {
  id: 'neon-loop',
  name: 'Neon Loop',
  trackVersion: 2,
  track: {
    // Closed loop, driven in list order. x, z in metres.
    controlPoints: [
      [-130, 125], [-55, 125], [20, 125], [95, 120],
      // Turn 1 sweeper and east hook
      [165, 108], [230, 78], [280, 30], [300, -30],
      [312, -95], [306, -155], [275, -197], [225, -210], [178, -185], [148, -132],
      // Turn 2 into the chicane
      [118, -100], [78, -132],
      // Chicane
      [28, -158], [-12, -122], [-52, -152],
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
    // One shortcut: branches off the bottom sweep (s ~1308), runs straight up
    // the inside of the west sweeper and rejoins it (s ~1732). Its entry and
    // exit arcs are ~48 m and ~53 m radius, so it is flat-out in top speed
    // without drifting. Narrower than the main road.
    shortcut: {
      controlPoints: [
        [-275.32, -173.35], [-282.58, -169.68], [-289.12, -164.84], [-294.74, -158.96],
        [-299.29, -152.22], [-302.64, -144.81], [-304.69, -136.94], [-305.37, -128.83],
        // Straight past the west sweeper
        [-305.37, -102.07], [-305.37, -75.31], [-305.37, -48.54], [-305.37, -21.78],
        [-305.37, 4.98], [-305.37, 31.74], [-305.37, 58.51], [-305.37, 85.27],
        // Exit arc back onto the sweeper
        [-304.72, 93.57], [-302.79, 101.67], [-299.62, 109.37], [-295.28, 116.48],
        [-289.9, 122.83], [-283.59, 128.26], [-276.51, 132.64], [-268.83, 135.87],
      ],
      halfWidth: 5.7,          // 11.4 m wide, still narrower than the main road
    },
  },
};

export default NEON_LOOP;
export { NEON_LOOP };
