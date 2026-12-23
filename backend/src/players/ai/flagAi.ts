import Player from '../player';
import Constants from '../../constants';
import Ai from './ai';
import { Body } from './terrain';

// Capture the Flag: bring theirs home, and knock ours off anyone who has it.
class FlagAi extends Ai {
    private ours: Player;
    private theirs: Player;
    private thief: Player;
    private carrying: boolean;
    private astray: boolean;        // ours is lying about somewhere

    protected aim(){
        const flags = this.others.filter(p => p.type === "flag");
        this.ours = flags.filter(f => f.colour === this.team)[0];
        this.theirs = flags.filter(f => f.colour !== this.team)[0];
        this.goal = null;
        const base = this.level.platforms.filter(p => p.type === "goal" && p.colour === this.team)[0];
        if(!this.ours || !this.theirs || !base) return;

        const holding = (flag: Player) => this.others.filter(p => !p.type && p.alive && p.name === flag.attachedToPlayer)[0];
        const home = base.x + base.width / 2;
        this.thief = holding(this.ours);
        this.carrying = this.theirs.attachedToPlayer === this.name;
        this.astray = !this.thief && Math.abs(this.ours.x - home) > 300;
        const mates = this.others.filter(p => !p.type && p.alive && p.team === this.team);
        const closest = (x: number) => mates.every(p => Math.abs(p.x - x) >= Math.abs(this.x - x));

        if(this.carrying) this.goal = this.wayTo(home, base.bottomY() - 300);
        else if(this.thief && (closest(this.thief.x) || this.theirs.attachedToPlayer)) this.goal = this.wayToPlayer(this.thief);
        // Touching it sends it home.
        else if(this.astray && closest(this.ours.x)) this.goal = this.wayToPlayer(this.ours, 0);
        else if(!this.theirs.attachedToPlayer) this.goal = this.wayToPlayer(this.theirs, 0);
        // A team mate has it, so see off whoever is after them.
        else {
            const mate = holding(this.theirs), rivals = this.rivals();
            const chaser = rivals.sort((a, b) => Math.abs(a.x - (mate || this).x) - Math.abs(b.x - (mate || this).x))[0];
            this.goal = chaser ? this.wayToPlayer(chaser) : this.wayTo(home, base.bottomY() - 300);
        }
    }

    protected touch(other: Player, me: Body, them: Body){
        if(other === this.theirs) return other.attachedToPlayer ? 0 : 250;
        if(other === this.ours) return this.astray ? 200 : 0;
        if(other.team === this.team) return 0;
        const worth = this.fight(other, me, them);
        // Only a hard enough hit shakes a flag loose.
        if(other === this.thief) return me.speed >= Constants.THWACKSPEED ? worth + 150 : worth;
        return this.carrying ? Math.min(0, worth * 2) : worth * 0.4;
    }
}

export default FlagAi;
