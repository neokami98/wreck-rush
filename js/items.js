// Shared item identifiers and icon data. No dependency on the combat simulation.
export const ITEMS = Object.freeze({
  nitro: { colour: '#ff8a2b', path: 'M12 2Q16 7 14 11Q18 12 17 16Q16 22 12 22Q8 22 7 16Q6 12 10 11Q8 6 12 2Z M12 15v4' },
  repair: { colour: '#56ff8f', path: 'M9 3h6v6h6v6h-6v6H9v-6H3V9h6Z' },
  missile: { colour: '#ff477c', path: 'M12 2 Q18 7 15 15 L19 20 14 18 12 22 10 18 5 20 9 15 Q6 7 12 2Z M12 9v2' },
  bolts: { colour: '#ffe93d', path: 'M13.5 2L5 13h6l-2 9 8.5-11.5h-6Z' },
  mine: { colour: '#ffba39', path: 'M4 12a8 8 0 1 0 16 0a8 8 0 1 0-16 0 M12 1v4 M12 19v4 M1 12h4 M19 12h4 M9 9l6 6 M9 15l6-6' },
  shockwave: { colour: '#c77dff', path: 'M12 5a7 7 0 1 0 0 14a7 7 0 1 0 0-14 M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6 M12 2v3 M12 19v3 M2 12h3 M19 12h3' },
  storm: { colour: '#7fb2ff', path: 'M13 2L5 12h6l-2 10 9-12h-6Z M6 4l2 2 M18 18l2 2 M18 5l-2 2' },
  shield: { colour: '#41faff', path: 'M12 2L21 6 20 13Q19 18 12 22Q5 18 4 13L3 6Z M8 12l3 3 5-6' },
});
