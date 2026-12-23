import Player from '../player';
import Ai from './ai';
import { Body } from './terrain';
import { Way } from './routes';

// Time Bomb: with it, catch someone; without it, stay well away from whoever has it.
class BombAi extends Ai {
    crouchProtects = false;
    private threats: Way[];

    protected aim(){
        const holder = this.others.filter(p => p.it && p.alive)[0];
        const prey = this.it && this.nearest(this.rivals());
        this.threats = holder ? [this.wayToPlayer(holder, 5)] : null;
        this.goal = prey ? this.wayToPlayer(prey) : null;
    }

    protected rest(b: Body){
        return this.threats ? this.keepAway(this.threats, b) : super.rest(b);
    }

    protected touch(other: Player){
        return this.it ? 200 : other.it ? -300 : 0;
    }
}

export default BombAi;
