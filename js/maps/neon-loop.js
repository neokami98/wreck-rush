// Wreck Rush — map data: "Neon Loop".
// Change trackVersion whenever the layout changes so saved best laps do not carry over.

const NEON_LOOP = {
  id: 'neon-loop',
  name: 'Neon Loop',
  trackVersion: 1,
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
    halfWidth: 7,
    startPoint: [-90, 125],
    gridBack: 9,
    laps: 3,
    checkpoints: 28,
    // One shortcut: narrower and tighter, cuts inside the west sweeper.
    shortcut: {
      controlPoints: [
        [-315.8, -150.3], [-322, -125], [-320, -95], [-314, -63],
        [-304, -31], [-302, 2], [-310, 34], [-320, 62],
        [-332, 92], [-322.5, 110.7], [-302.8, 120.6],
      ],
      halfWidth: 4.4,
    },
  },
};

export default NEON_LOOP;
export { NEON_LOOP };
