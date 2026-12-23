import Player from '../player';
import Ai from './ai';
import { Body } from './terrain';
import { KICK } from '../../physics/rolling';

const RUN_UP = 220;                 // how far behind the ball to get before hitting it

// Football: whoever is best placed gets behind the ball and drives it at the other
// goal; the rest hang back between it and their own.
class FootballAi extends Ai {
    private ball: Player;
    private way: number;            // the way they're shooting

    protected aim(){
        this.ball = this.others.filter(p => p.type === "ball")[0];
        const goals = this.level.platforms.filter(p => p.type === "goal");
        const mine = goals.filter(g => g.colour === this.team)[0], theirs = goals.filter(g => g !== mine)[0];
        this.goal = null;
        if(!this.ball || !mine || !theirs) return;
        this.way = Math.sign(theirs.x - mine.x);
        const ball = this.ball.x + this.ball.width / 2 + this.ball.xVelocity * 10;
        const behind = ball - this.way * (this.ball.width / 2 + RUN_UP);
        // Getting round to the right side of it takes a while.
        const late = (p: Player) => Math.abs(p.x - behind) + (this.way * (p.x - ball) > 0 ? 500 : 0);
        const mates = this.others.filter(p => !p.type && p.alive && p.team === this.team);
        const home = mine.x + mine.width / 2;
        const attacks = mates.every(p => late(p) >= late(this)) || Math.abs(ball - home) < 1300;
        const ready = this.way * (ball - this.middle) > this.ball.width / 2 - 20;
        this.goal = this.wayTo(!attacks ? home + (ball - home) * 0.45 : ready ? ball : behind, this.y);
    }

    protected touch(other: Player, me: Body, them: Body){
        if(other.type !== "ball") return this.team && other.team === this.team ? 0 : this.fight(other, me, them) * 0.25;
        // It goes off the way they're facing it, by how fast they meet.
        const at = this.strikes(me, them), meet = (me.vx - them.vx) * at.nx + (me.vy - them.vy) * at.ny;
        if(meet <= 0) return 0;
        const sent = this.way * (them.vx + KICK * meet * at.nx);
        return sent > 0 ? 40 + sent * 4 : -60 + sent * 4;
    }
}

export default FootballAi;
