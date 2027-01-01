// Opt-in schema 5 authority. Dynamics supply world velocity and signed yaw rate.
// No callbacks or caller-owned buffers enter the synchronous solver path.
import { CONFIG } from './config.js';
import { createCollision } from './track-collision.js';

const {car, combat, physics} = CONFIG;
const dt = physics.step;
const maxSpeed = car.topSpeed * (1 + combat.catchUp.maxShare)
  + Math.max(car.driftBoostSpeed, combat.nitro.speed) + combat.shockwave.shoveSpeed;
const maxRate = car.turnRate * car.driftTurnMul;
const tau = 2 * Math.PI;
const finite = Number.isFinite;
const coordinate = v => finite(v) && Math.abs(v) <= 10100;

function wrap(yaw) {
  return yaw >= Math.PI ? yaw - tau : yaw < -Math.PI ? yaw + tau : yaw;
}

function remember(p) {
  p.prevX = p.x;
  p.prevZ = p.z;
  p.prevYaw = p.yaw;
  p.prevGroundY = p.groundY;
  p.prevBottomY = p.bottomY;
  p.prevS = p.s;
  p.prevOwner = p.owner;
  p.dx = p.dz = p.vx = p.vz = 0;
}

// Copy only stable values. Never publish path or column scratch.
function commit(p, hit, bottom, yaw) {
  p.x = hit.x;
  p.z = hit.z;
  p.yaw = yaw;
  p.groundY = hit.y;
  p.bottomY = bottom;
  p.owner = hit.owner;
  p.s = hit.s;
  p.cell = hit.cell;
  p.face = hit.face;
  p.lateral = hit.lateral;
  p.crossing = hit.owner.crossing;
  p.deck = hit.owner.deck;
}

function work(p, move) {
  p.tests = move?.tests ?? null;
  p.endpointTests = move?.endpointTests ?? null;
  p.turnVisits = move?.turnVisits ?? null;
  p.aabbSkips = move?.aabbSkips ?? null;
  p.intervals = move?.intervals ?? null;
  p.visits = move?.visits ?? null;
  p.traceCount = move?.path.count ?? null;
}

function empty(status) {
  const p = {status, tick:0, safe:0, initialized:false, relocated:false,
    x:null, z:null, yaw:null, groundY:null, bottomY:null, owner:null,
    s:null, cell:null, face:null, lateral:null, crossing:null, deck:null};
  remember(p);
  work(p, null);
  return p;
}

export function createGroundedDriving(data) {
  const world = createCollision(data);
  const actors = new WeakMap();
  const invalid = empty('invalid-actor');
  // Shared only within this world. All queries finish before the next call.
  const column = {}, fit = {}, move = {};

  function createActor() {
    const actor = Object.freeze({});
    actors.set(actor, empty('uninitialized'));
    return actor;
  }

  function snapshot(actor, out = {}) {
    return Object.assign(out, actors.get(actor) ?? invalid);
  }

  function dispose(actor) {
    return actors.delete(actor);
  }

  function relocate(actor, x, groundY, z, yaw, owner) {
    const p = actors.get(actor);
    if (!p) return 'invalid-actor';
    if (!coordinate(x) || !coordinate(groundY) || !coordinate(z) ||
        !finite(yaw) || Math.abs(yaw) > tau) return 'invalid-pose';
    if (!owner) return 'invalid-owner';
    let hit;
    try {
      hit = world.road.acquire(x, z, groundY, 1e-8, owner, column).hit;
    } catch (error) {
      if (error instanceof TypeError && error.message === 'invalid surface owner') return 'invalid-owner';
      throw error;
    }
    if (!hit || hit.owner !== owner) return 'wrong-ground';
    yaw = wrap(yaw);
    world.fit(x, hit.y, z, yaw, owner, fit);
    if (fit.status !== 'clear') return fit.status;
    if (fit.safe !== 1 || !finite(fit.bottom)) return 'invariant';
    commit(p, hit, fit.bottom, yaw);
    remember(p);
    work(p, null);
    p.initialized = p.relocated = true;
    p.safe = 0;
    return p.status = 'relocated';
  }

  function step(actor, vx, vz, yawRate, seconds) {
    const p = actors.get(actor);
    if (!p) return 'invalid-actor';
    if (!p.initialized) return 'uninitialized';
    if (seconds !== dt || !finite(vx) || !finite(vz) || !finite(yawRate) ||
        Math.hypot(vx, vz) > maxSpeed || Math.abs(yawRate) > maxRate) return 'invalid-intent';

    const x = p.x + vx * dt, z = p.z + vz * dt, yaw = wrap(p.yaw + yawRate * dt);
    let status, hit, result;
    try {
      result = world.move(p.x, p.groundY, p.z, p.yaw, p.owner, x, z, yaw, move);
      status = result.status;
      if (status === 'clear') {
        if (result.safe === 1 && result.owner && finite(result.y) && finite(result.bottom)) {
          hit = world.road.acquire(x, z, result.y, 1e-8, result.owner, column).hit;
        }
        if (!hit || hit.owner !== result.owner || hit.y !== result.y) status = 'invariant';
      }
    } catch (error) {
      if (error instanceof RangeError && error.message === 'unsupported collision range') status = 'range';
      else if (error instanceof TypeError && (error.message === 'owner does not match ground reference' ||
          error.message === 'invalid surface owner' || error.message === 'missing owner')) status = 'invariant';
      else throw error;
    }

    // A valid tick is spent even on a stop. A failed path authorizes no prefix.
    remember(p);
    p.tick++;
    p.relocated = false;
    work(p, result);
    p.safe = 0;
    if (status === 'clear') {
      commit(p, hit, result.bottom, yaw);
      p.dx = x - p.prevX;
      p.dz = z - p.prevZ;
      p.vx = p.dx / dt;
      p.vz = p.dz / dt;
      p.safe = 1;
    }
    return p.status = status;
  }

  return Object.freeze({world, createActor, snapshot, relocate, step, dispose});
}
