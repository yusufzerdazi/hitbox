import Player from '../player';
import Constants from '../../constants';
import Ai from './ai';
import { Body } from './terrain';

const STANDOFF = 28;                // ticks away to stay while getting stamina back

// Battle Royale: hit people while going faster than they are, back off to recover.
class FighterAi extends Ai {
    protected prey: Player;

    protected aim(){
        const cost = (p: Player) => Math.hypot(p.x - this.x, 1.5 * (p.y - this.y)) / 30 + p.health * 0.3 - (p === this.prey ? 25 : 0);
        this.prey = this.rivals().sort((a, b) => cost(a) - cost(b))[0];
        this.goal = this.prey ? this.wayToPlayer(this.prey) : null;
    }

    protected rest(b: Body){
        const far = super.rest(b);
        return b.tired + Constants.BOOSTCOST > 100 ? Math.abs(far - STANDOFF) + 10 : far;
    }

    protected touch(other: Player, me: Body, them: Body){
        return this.fight(other, me, them);
    }
}

export default FighterAi;
