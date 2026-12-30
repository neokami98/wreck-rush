import { Track } from '../track.js';
import neon from './neon-loop.js';
import { freezeDefinition, validateDefinition, validatePlacement } from './definition.js';

// Only supplied definitions are built. Publish the lookup after all checks pass.
export function createTrackRegistry(definitions) {
  const entries = new Map();
  for (const definition of definitions) {
    validateDefinition(definition);
    const { id } = definition;
    if (entries.has(id)) throw new Error('Duplicate map.id: ' + id);
    const track = new Track(definition.track);
    validatePlacement(track);
    entries.set(id, Object.freeze({ definition, track }));
  }
  // A failed batch must leave even its valid input fixtures untouched.
  for (const { definition } of entries.values()) freezeDefinition(definition);
  return {
    get(id) {
      if (!entries.has(id)) throw new Error('Unavailable map.id: ' + id);
      return entries.get(id);
    },
  };
}

export function loadDefaultTrack() {
  return createTrackRegistry([neon]).get(neon.id);
}
