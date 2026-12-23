import Ai from './ai';
import { Body } from './terrain';

// Death Wall: as far right as possible, without missing a platform.
class RunnerAi extends Ai {
    protected mapped = false;

    protected rest(b: Body){
        // Landing with a jump in hand matters more than a little distance.
        return (this.x - b.x) / 24 + b.tired * 0.25 + (b.ground ? 0 : 60);
    }

    protected doomed(b: Body, t: number){
        return b.x < this.level.deathWallX + 31 * t;
    }
}

export default RunnerAi;
