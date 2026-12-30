// Opt-in schema 5. Only this factory may admit declared projected overlaps.
import { array, fields, buildGuide } from './maps/spatial.js';
import { inspectProjection } from './maps/surface-topology.js';
import { provePair } from './maps/deck-clearance.js';
import { deckQueries } from './maps/deck-query.js';
import { physicalSurface } from './track-surface.js';

function declarations(data,n) {
  array(data,'crossings',0,16);
  const ids = new Set(), regions = [];
  function interval(pair,path) {
    array(pair,path,2,2);
    const [start,end] = pair;
    if (!(Number.isInteger(start) && Number.isInteger(end) && 0<start && start<end && end<n)) {
      throw new TypeError(path+': invalid or seam-spanning interval');
    }
    for (const [a,b] of regions) {
      if (start<=b && end>=a) throw new TypeError(path+': adjacent or conflicting regions');
    }
    regions.push(pair);
    return Object.freeze([start,end]);
  }

  return data.map((entry,i)=>{
    const path = 'crossings['+i+']';
    fields(entry,path,['id','upper','lower','thickness','headroom','margin']);
    const {id,thickness,headroom,margin} = entry;
    if (typeof id!=='string' || !/^[a-z][a-z0-9-]{0,31}$/.test(id) || ids.has(id)) {
      throw new TypeError(path+': invalid or duplicate crossing id');
    }
    ids.add(id);
    if (![thickness,headroom,margin].every(Number.isFinite) ||
      thickness<.05 || thickness>5 || headroom<1 || headroom>12 || margin<.001 || margin>2) {
      throw new TypeError(path+': invalid vertical envelope');
    }
    return {id,thickness,headroom,margin,upper:interval(entry.upper,path+'.upper'),
      lower:interval(entry.lower,path+'.lower'),used:false,minimum:null};
  });
}

function evidence({used,minimum,...rule}) {
  if (!used) throw new TypeError(rule.id+': unused or contact-only crossing');
  const {upperFace,lowerFace,x,z,gap} = minimum;
  return Object.freeze({...rule,upperFace,lowerFace,x,z,gap,
    residual:gap-rule.thickness-rule.headroom-rule.margin});
}

export function createDeckSurface(data) {
  fields(data,'surface',['schemaVersion','closed','knots','tolerance','crossings']);
  if (data.schemaVersion!==5 || data.closed!==true) throw new TypeError('expected closed schema 5');
  const guide = buildGuide({schemaVersion:4,closed:true,knots:data.knots,tolerance:data.tolerance});
  const rules = declarations(data.crossings,guide.spans.length);
  const road = physicalSurface(guide);
  const stats = {cellPairs:0,exactPairs:0,contacts:0};
  // Whole cells only. Each region starts and ends at an existing section.
  const regions = new Array(road.cells).fill(0);
  for (const [index,rule] of rules.entries()) {
    for (const sign of [1,-1]) {
      const [start,end] = rule[sign>0 ? 'upper' : 'lower'];
      regions.fill(sign*(index+1),road.parameters.indexOf(start),road.parameters.indexOf(end));
    }
  }
  const candidates = [];
  const cells = inspectProjection(guide.sections,true,(i,j)=>{
    const region = regions[i];
    if (!region || region!==-regions[j]) throw new TypeError('undeclared overlap or touch '+i+' and '+j);
    if (++stats.cellPairs>2048) throw new TypeError('crossing cell budget exceeded');
    candidates.push(region>0 ? [i,j] : [j,i]);
  });
  for (const [upper,lower] of candidates) {
    provePair(road,upper,lower,rules[regions[upper]-1],stats);
  }
  const boxes = cells.map(({minX,maxX,minZ,maxZ})=>({
    minX:minX-1e-6,maxX:maxX+1e-6,minZ:minZ-1e-6,maxZ:maxZ+1e-6,
  }));
  const crossings = Object.freeze(rules.map(evidence));
  return Object.freeze({...road,crossings,stats:Object.freeze(stats),
    ...deckQueries(road,boxes,regions,crossings)});
}
