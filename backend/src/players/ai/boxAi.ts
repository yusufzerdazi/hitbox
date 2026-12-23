import Player from '../player';
import Ai from './ai';
import { Body } from './terrain';

// Collect the Boxes: the box comes first, a good hit on the way second.
class BoxAi extends Ai {
    protected aim(){
        const box = this.others.filter(p => p.orb)[0];
        this.goal = box ? this.wayToPlayer(box) : null;
    }

    protected touch(other: Player, me: Body, them: Body){
        return other.orb ? 250 : this.fight(other, me, them) * 0.4;
    }
}

export default BoxAi;
