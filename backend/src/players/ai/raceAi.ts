import Ai from './ai';
import { Body } from './terrain';

// Race: gate to gate, the quickest way there is.
class RaceAi extends Ai {
    protected passing(b: Body){
        if(this.level.through(b, b.stage)) b.stage++;
    }

    protected heading(){
        const { ways } = this.routes.course(this.level);
        return ways[this.lives % ways.length];
    }

    protected rest(b: Body){
        const { level } = this;
        if(b.stage >= level.course) return 0;
        const { ways, legs } = this.routes.course(level);
        let left = this.wayFrom(ways[b.stage % ways.length], b);
        for(let i = b.stage + 1; i < level.course; i++) left += legs[i % ways.length];
        return left;
    }
}

export default RaceAi;
