import Constants from '../../constants';
import Player from '../player';
import Ai from './ai';
import { Body } from './terrain';

const WEAR = 10;                    // what a tick on a platform takes out of it, or a brick
const BRICK_WEAR = 17;
const REACH = 900;

// Spleef: ground wears away while it's stood on, so keep hopping, stay high, come
// down on whatever has most left in it, and don't get cut off.
class SpleefAi extends Ai {
    protected mapped = false;

    protected rest(b: Body){
        if(!b.ground) return 400;
        const { landed } = b;
        // Coming down too hard goes straight through.
        const left = b.impact > 1.5 * Constants.TERMINAL ? 0 : landed.durability - (landed.type === "brick" ? BRICK_WEAR : WEAR);
        const near = (x: number, y: number) => Math.abs(x - b.middle) < REACH && y - b.y < REACH && b.y - y < REACH;
        const onward = this.terrain.boxes.filter(({ shape, x0, x1, top }) =>
            shape !== landed && shape.durability > 2 * WEAR && near((x0 + x1) / 2, top)).length;
        const crowd = this.rivals().filter(p => p.x > landed.leftX() - 60 && p.x < landed.rightX() + 60 && Math.abs(p.y - b.y) < 300).length;
        return (100 - left) * 0.5 + (left <= WEAR ? 120 : 0) + Math.max(0, 3 - onward) * 30 + b.y * 0.12 + crowd * 15 + b.tired * 0.3;
    }

    // The ball in Breakout sends people flying.
    protected touch(other: Player){
        return other.type === "breaker" ? -80 : 0;
    }

    protected standing(){
        return 12;
    }
}

export default SpleefAi;
