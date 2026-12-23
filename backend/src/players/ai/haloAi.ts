import Player from '../player';
import Ai from './ai';
import { Body } from './terrain';
import { Way } from './routes';

// Tag: get the halo, then keep out of everyone's way.
class HaloAi extends Ai {
    private threats: Way[];

    protected aim(){
        this.threats = this.it ? this.rivals().map(p => this.wayToPlayer(p, 5)) : null;
        const prize = this.others.filter(p => p.type === "halo" || (p.it && p.alive))[0];
        this.goal = prize ? this.wayToPlayer(prize) : null;
    }

    protected rest(b: Body){
        return this.threats ? this.keepAway(this.threats, b) : super.rest(b);
    }

    protected touch(other: Player){
        if(this.it) return -300;
        return other.it || other.type === "halo" ? 200 : 0;
    }
}

export default HaloAi;
