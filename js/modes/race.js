// Wreck Rush — race rules: ordered checkpoints, laps, best lap and finish timing.
// Pure logic (no DOM, no rendering).

export class RaceMode {
  constructor(track, opts = {}) {
    this.track = track;
    // All-time best lap for this track version (persisted by the caller).
    this.bestLap = opts.bestLap != null ? opts.bestLap : null;
    this.records = true;
    this.lapTimes = [];
    this.events = [];
    this.reset();
  }

  reset() {
    this.raceTime = 0;
    this.lapStart = 0;
    this.raceStartTime = 0;
    this.started = false;
    this.nextCp = 1;
    this.lap = 1;
    this.lapTimes.length = 0;
    this.raceBest = null;
    this.lastLap = null;
    this.finished = false;
    this.finishShown = false;
    this.finishTimer = 0;
    this.totalTime = 0;
    this.events.length = 0;
  }

  // Time shown on the HUD: current lap while racing, frozen total after the finish.
  get time() {
    if (this.finished) return this.totalTime;
    return this.started ? this.raceTime - this.lapStart : 0;
  }

  // Advances the rules by one fixed physics step.
  // prevS / curS are the car's lap progress (metres) before and after the step.
  step(dt, prevS, curS) {
    this.events.length = 0;
    this.raceTime += dt;

    if (this.finished) {
      if (!this.finishShown) {
        this.finishTimer -= dt;
        if (this.finishTimer <= 0) {
          this.finishShown = true;
          this.events.push({ type: 'finishPanel' });
        }
      }
      return;
    }

    this.checkCrossing(prevS, curS);
  }

  // A later contact correction in the same tick can also cross a line.
  // Keep the existing tick time and any events already produced.
  checkCrossing(prevS, curS) {
    if (this.finished) return;
    const track = this.track;

    // Ordered checkpoints: the car has to cross each one going forward.
    if (!this.started) {
      if (track.crossedForward(prevS, curS, 0)) {
        this.started = true;
        this.lapStart = this.raceTime;
        this.raceStartTime = this.raceTime;
        this.nextCp = 1;
        this.lap = 1;
        this.events.push({ type: 'started' });
      }
      return;
    }

    const N = track.checkpointCount;
    const target = this.nextCp < N ? (this.nextCp * track.length) / N : 0;
    if (!track.crossedForward(prevS, curS, target)) return;
    if (this.nextCp < N) {
      this.nextCp++;
      return;
    }

    // Lap complete.
    const t = this.raceTime - this.lapStart;
    this.lapTimes.push(t);
    this.lastLap = t;
    const newOverall = this.records && (this.bestLap == null || t < this.bestLap);
    const newRaceBest = this.raceBest == null || t < this.raceBest;
    if (newRaceBest) this.raceBest = t;
    if (newOverall) {
      this.bestLap = t;
      this.events.push({ type: 'bestLap', value: t });
    }
    this.lapStart = this.raceTime;
    this.nextCp = 1;

    if (this.lapTimes.length >= track.lapCount) {
      this.finished = true;
      this.finishShown = false;
      this.finishTimer = 1.2;
      this.totalTime = this.raceTime - this.raceStartTime;
      this.events.push({ type: 'finished' });
    } else {
      this.lap++;
      this.events.push({
        type: 'lap',
        lap: this.lap - 1,
        time: t,
        newOverall,
        newRaceBest,
      });
    }
  }
}

export default RaceMode;
