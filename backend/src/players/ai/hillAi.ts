import Player from '../player';
import Constants from '../../constants';
import Ai from './ai';
import { Body } from './terrain';

// King of the Hill: get in it, knock out whoever's there, and dodge when it's them.
class HillAi extends Ai {
    crouchProtects = false;
    private king: Player;

    protected aim(){
        const { zone } = this.level;
        this.king = zone && zone.colour ? this.others.concat(this).filter(p => !p.type && p.alive && p.colour === zone.colour && this.inside(p))[0] : null;
        this.goal = zone ? this.wayTo(zone.x + zone.width / 2, zone.bottomY() - 100) : null;
    }

    private inside(b: { x: number, y: number }){
        const { zone } = this.level, middle = b.x + this.width / 2;
        return !!zone && middle >= zone.leftX() && middle <= zone.rightX() && b.y >= zone.topY() && b.y <= zone.bottomY();
    }

    protected rest(b: Body){
        if(!this.inside(b)) return 15 + super.rest(b);
        // Waiting there does nothing while it's someone else's: line up another run at them.
        if(this.king && this.king !== this){
            const far = Math.abs(b.middle - this.king.x - this.king.width / 2);
            return b.tired + Constants.BOOSTCOST > 100 ? 15 - Math.min(10, far / 30) : far / 27;
        }
        return b.tired * 0.1;
    }

    protected touch(other: Player, me: Body, them: Body){
        const worth = this.fight(other, me, them);
        if(other === this.king && worth > 0) return worth * 1.5;
        return this.inside(other) || this.inside(this) ? worth : worth * 0.4;
    }
}

export default HillAi;
