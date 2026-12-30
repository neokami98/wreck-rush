// Synthetic strips only. Never imported by boot or the production registry.
export function fixture() {
  const back = 320 + 2 * Math.hypot(30, 30) + 80;
  return {
    schemaVersion: 2,
    main: {
      points: [[0,0],[160,0],[320,0],[350,30],[350,110],[320,140],[160,140],[0,140],[-30,110],[-30,30]],
      halfWidth: [6,6,6,5,5,6,9,6,5,5],
    },
    branches: [
      { id: 'reed', entry: 60, exit: 260, halfWidth: 4,
        points: [[60,0],[90,10.6],[230,10.6],[260,0]] },
      { id: 'cove', entry: back + 60, exit: back + 260, halfWidth: [4,5,6,5,4],
        points: [[260,140],[215,113],[160,113],[105,113],[60,140]] },
    ],
  };
}

// Regular polygon with the same minimum chord constraints as authored data.
export function ring(n = 512, radius = 800) {
  return { schemaVersion: 2, branches: [], main: { halfWidth: 7,
    points: Array.from({ length: n }, (_, i) => {
      const a = i * 2 * Math.PI / n;
      return [radius * Math.cos(a), radius * Math.sin(a)];
    }),
  } };
}
