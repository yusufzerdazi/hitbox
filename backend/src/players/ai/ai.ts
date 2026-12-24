import Player from '../player';
import Constants from '../../constants';
import Level from '../../level/level';
import Terrain, { Body, Buttons, Nearby } from './terrain';
import Routes, { Way } from './routes';
import Ball from '../ball';
import { roll, touchesBox } from '../../physics/rolling';

const DEAD = 100000;
const STRANDED = 1500;              // for ending up where there's no way on from
const OVERBOARD = 3000;             // and for hanging over nothing at all
const LEDGE = 60;                   // how far in from the edge to come down
const SAFE = 200;                   // ticks of head start that's plenty
const AHEAD = 45;                   // ticks to look ahead along the ground
const FLIGHT = 130;                 // and through the air

// One thing to try: which way to steer, when to jump, and so on. Vertical speeds say
// when to take the jump in the air: past -4 is near the top, 9 is well on the way down.
interface Plan {
    steer: number;
    turn?: number;                  // tick to steer the other way
    wait?: number;                  // ticks before steering at all
    jump?: boolean;
    air?: number;
    boost?: number;
    late?: number;                  // tick to jump, rather than at once
    down?: boolean;
    stop?: number;                  // tick to let go of everything
    to?: number;                    // somewhere to come down, instead of just one way
}

const PLANS: Plan[] = [];
[-1, 1].forEach(steer => {
    PLANS.push({ steer }, { steer, boost: steer }, { steer, down: true }, { steer, stop: 12 });
    PLANS.push({ steer, jump: true }, { steer, jump: true, boost: steer }, { steer, jump: true, turn: 18 }, { steer, jump: true, wait: 22 }, { steer, jump: true, stop: 14 });
    [-4, 9].forEach(air => PLANS.push(
        { steer, jump: true, air }, { steer, air }, { steer, jump: true, air, wait: 24 }, { steer, jump: true, air, turn: 16 }, { steer, air, turn: 16 }
    ));
});
PLANS.push({ steer: 0 }, { steer: 0, down: true }, { steer: 0, jump: true }, { steer: 0, jump: true, air: -4 }, { steer: 0, air: 9 });

// For when everything is going under: it's all about who jumps last.
const LAST_PLANS: Plan[] = [];
[-1, 0, 1].forEach(steer => [0, 6, 14, 26, 42].forEach(late => [2, 9, 15, 21].forEach(air => LAST_PLANS.push({ steer, late, air }))));
const LAST_FLIGHT = 260;

export interface Foe { player: Player; path: Body[]; safe: number; }

const copy = (b: Body): Body => Object.assign(Object.create(Body.prototype), b);

// A computer player. Every few ticks it tries out each plan in its head and goes with
// what turns out best. Each game mode has its own idea of what's best: see `aim`,
// `rest` and `touch`.
class Ai extends Player {
    skill: number;                  // 0..1: how quickly and how exactly they think
    crouchProtects: boolean = true;
    protected terrain: Terrain;
    protected routes: Routes;
    protected level: Level;
    protected others: Player[];
    protected goal: Way;            // where they're headed
    protected summit: Way;          // the way up, while the water is rising
    protected mapped: boolean = true;       // whether they need routes at all
    protected waterRise: number = 0;
    private lastWater: number;
    private plan: Plan = { steer: 0 };
    private since: number = 0;      // ticks into the plan
    private next: number = 0;       // ticks until they think again
    private slid: boolean = false;
    private grounded: boolean = false;
    private last: boolean = false;  // the water is about to cover everything
    private known: Level;
    private pieces: number;

    constructor(colour: string, name: string){
        super(colour, name, null, null, true);
        this.skill = 0.5 + 0.5 * Math.random();
    }

    // ---- what each mode decides

    // Called before each think, to pick a goal.
    protected aim(){}

    // Ticks they reckon it'll be until they get what they want from here.
    protected rest(b: Body): number {
        return this.goal ? this.wayFrom(this.goal, b) : 0;
    }

    // What running into someone is worth, in ticks. Below zero is to be avoided.
    protected touch(other: Player, me: Body, them: Body, t: number): number {
        return 0;
    }

    // ---- helpers for them

    // How deep they can stand: it's only fatal once it's over their head.
    protected get shallows(){ return this.level.waterY + Constants.PLAYERHEIGHT - 20; }

    protected get middle(){ return this.x + this.width / 2; }

    protected rivals(){
        return this.others.filter(p => !p.type && p.alive && p.health > 0 && !(this.team && p.team === this.team));
    }

    protected wayTo(x: number, y: number): Way {
        const ground = this.routes.below(x, y) || this.routes.groundAt(x, y);
        return ground && ground.height(x) < this.shallows ? this.routes.to(ground, ground.clamp(x), this.shallows) : null;
    }

    // Where they'll be shortly, rather than where they are.
    protected wayToPlayer(p: Player, lead: number = 10): Way {
        return this.wayTo(p.x + p.width / 2 + (p.xVelocity || 0) * lead, p.y) || this.wayTo(p.x + p.width / 2, p.y);
    }

    protected wayFrom(way: Way, b: Body): number {
        const ground = this.routes.below(b.middle, b.y);
        const ticks = ground ? way.from(ground, b.middle) + Math.max(0, ground.height(b.middle) - b.y) / 40 : Infinity;
        return Math.min(STRANDED, ticks);
    }

    protected nearest(players: Player[]): Player {
        const far = (p: Player) => Math.hypot(p.x - this.x, 1.5 * (p.y - this.y));
        return players.slice().sort((a, b) => far(a) - far(b))[0];
    }

    // For running away: less the longer it'd take any of them to get here.
    protected keepAway(threats: Way[], b: Body): number {
        return SAFE - Math.min(SAFE, ...threats.filter(way => way).map(way => this.wayFrom(way, b)));
    }

    // What a scrap is worth: the faster of the two hurts the other.
    protected fight(other: Player, me: Body, them: Body): number {
        if(this.crouchProtects && me.ducked && them.vy <= 0) return 0;
        const mine = me.speed, theirs = them.speed;
        if(mine > theirs + 1){
            if(this.crouchProtects && them.ducked && me.vy <= 0) return 0;
            return 40 + mine * 2 + (other.health <= mine ? 120 : 0);
        }
        return theirs > mine + 1 ? -(30 + theirs * 2 + (this.health <= theirs ? 200 : 0)) : 0;
    }

    // ---- thinking

    move(players: Player[], ticks: number, level: Level){
        if(!this.alive || this.health <= 0) return;
        this.others = players;
        this.study(level);
        // Touching down is always worth a fresh look.
        if(this.onSurface && !this.grounded) this.next = 0;
        this.grounded = this.onSurface;
        if(--this.next <= 0){
            this.next = Math.round(3 + (1 - this.skill) * 14 + Math.random() * 3);
            this.think();
        }
        this.press(this.buttons(this.plan, this.since++, this.terrain.body(this, this.slid)));
        this.slid = this.down && (this.slid || this.sliding);
    }

    // Learn a level, once.
    private study(level: Level){
        this.level = level;
        if(this.known !== level){
            this.known = level;
            this.pieces = level.platforms.length;
            this.routes = this.mapped ? Routes.of(level) : null;
            this.terrain = this.routes ? this.routes.terrain : new Terrain(level);
            this.goal = this.summit = null;
            this.lastWater = level.waterY;
            this.next = 0;
        }
        // Death Wall makes more of its level as it goes.
        if(!this.mapped) for(; this.pieces < level.platforms.length; this.pieces++) this.terrain.add(level.platforms[this.pieces]);
        this.waterRise = this.lastWater - level.waterY;
        this.lastWater = level.waterY;
    }

    private think(){
        this.summit = null;
        if(this.routes && this.waterRise > 0 && this.level.waterY - this.y < 700) this.summit = this.wayUp();
        this.last = !!this.routes && this.waterRise > 0 && this.routes.top > this.level.waterY - 100;
        this.aim();
        const near = this.terrain.near(this.x - 4500, this.x + 4500);
        const foes = this.others.filter(p => p.alive && !p.attachedToPlayer).map(p => this.foresee(p, near));
        const me = this.terrain.body(this, this.slid);
        let best = Infinity;
        let chosen = this.plan;
        PLANS.concat(this.last ? LAST_PLANS : this.landings(me)).forEach(plan => {
            if(!this.possible(plan, me)) return;
            const worth = this.imagine(plan, copy(me), near, foes) + (1 - this.skill) * 24 * Math.random();
            if(worth < best){ best = worth; chosen = plan; }
        });
        this.plan = chosen;
        this.since = 0;
    }

    // Which way they're going, for choosing where to jump to.
    protected heading(): Way {
        return this.summit || this.goal;
    }

    // Jumps to the best places there are to go next.
    private landings(me: Body): Plan[] {
        const way = this.routes && this.heading(), ground = way && this.routes.below(me.middle, me.y);
        if(!ground) return [];
        return way.next(ground, me.middle, 3).reduce((plans, { to: next, at }) => {
            const to = Math.max(next.x0 + LEDGE, Math.min(at, next.x1 - LEDGE)), steer = 0;
            return plans.concat({ steer, to }, { steer, to, jump: true }, { steer, to, jump: true, air: -4 }, { steer, to, jump: true, air: 9 }, { steer, to, air: 9 });
        }, [] as Plan[]);
    }

    private possible(plan: Plan, me: Body){
        if(plan.jump && !me.ground && !me.ledge) return false;
        if(plan.boost && !me.fresh) return false;
        if(plan.down && !me.ground && !me.fresh) return false;
        return true;
    }

    // Everyone else carries on the way they're going.
    private foresee(player: Player, near: Nearby): Foe {
        const b = this.terrain.body(player), path: Body[] = [];
        const buttons: Buttons = { steer: player.type ? 0 : Math.sign(player.xVelocity), jump: false, down: player.ducked, boost: 0 };
        const still = player.orb || player.type === "flag";
        if(player.type === "ball"){
            const ball = Ball.round(player), shapes = near.boxes.concat(near.ramps as any[]).map(s => s.shape);
            for(let t = 0; t < AHEAD; t++){
                roll(ball, shapes, this.terrain.gravity, this.terrain.grip);
                path.push(Object.assign(copy(b), { x: ball.x - ball.radius, y: ball.y + ball.radius, vx: ball.vx, vy: ball.vy }));
            }
            return { player, path, safe: 0 };
        }
        for(let t = 0; t < AHEAD; t++){
            if(player.type === "breaker"){
                b.x += b.vx;
                b.y += b.vy;
            } else if(!still) this.terrain.step(b, buttons, near);
            path.push(copy(b));
        }
        return { player, path, safe: Math.max(player.invincibility, this.invincibility) / 20 };
    }

    // How a plan turns out: roughly the ticks until they get what they want.
    private imagine(plan: Plan, b: Body, near: Nearby, foes: Foe[]): number {
        const started = b.ground;
        let left = !started, worn = 0;
        const drown = this.level.waterY + Constants.PLAYERHEIGHT;
        const flight = this.last ? LAST_FLIGHT : FLIGHT * this.terrain.slowness;
        for(let t = 0; t < flight; t++){
            this.terrain.step(b, this.buttons(plan, t, b), near);
            this.passing(b);
            if(b.y >= drown - this.waterRise * t) return DEAD - t * 100;
            if(this.doomed(b, t)) return DEAD - t * 100;
            if(t < AHEAD) for(let i = 0; i < foes.length; i++){
                const { player, path, safe } = foes[i];
                if(t < safe || !this.meets(b, player, path[t])) continue;
                const worth = this.touch(player, b, path[t], t);
                if(worth) return worn + (worth > 0 ? t * 1.5 - worth + this.risk(b) : -worth - t + this.end(b));
            }
            if(this.last) continue;
            if(!b.ground) left = true;
            else if(left || t >= AHEAD) return worn + t + this.end(b);
            else worn += this.standing(b);
        }
        if(this.last) return 0;
        return worn + flight + this.end(b);
    }

    private end(b: Body): number {
        if(this.routes && !b.ground){
            const ground = this.routes.below(b.middle, b.y);
            if(!ground || ground.height(b.middle) >= this.shallows) return OVERBOARD;
        }
        return (this.summit ? this.wayFrom(this.summit, b) * 2 : this.rest(b)) + this.teetering(b);
    }

    // Going too fast to stop before the edge.
    private teetering(b: Body): number {
        if(!b.ground || Math.abs(b.vx) < 3) return 0;
        const brakes = 2 * Constants.ACCELERATION * this.terrain.grip;
        const stops = b.middle + b.vx * 3 + Math.sign(b.vx) * b.vx * b.vx / brakes;
        if(!this.nothingAt(b, stops)) return 0;
        return b.fresh ? 60 : 600;
    }

    // Whether there's nothing to come down on at x.
    private nothingAt(b: Body, x: number): boolean {
        if(this.routes){
            const ground = this.routes.below(x, b.y - 60);
            return !ground || ground.height(x) >= this.shallows;
        }
        return x < b.landed.leftX() || x > b.landed.rightX();
    }

    // How likely it is to end in the water after hitting someone.
    private risk(b: Body): number {
        if(b.ground) return this.teetering(b);
        const onward = b.middle + b.vx * 25;
        if(!this.routes || !this.nothingAt(b, onward)) return 0;
        return !b.fresh ? 300 : 40;
    }

    // What each tick spent on the ground costs.
    protected standing(b: Body): number {
        return 0;
    }

    // Called for each tick they look ahead.
    protected passing(b: Body){}

    // Anything else that kills.
    protected doomed(b: Body, t: number){
        return false;
    }

    private meets(me: Body, player: Player, them: Body){
        const dx = me.x + me.vx - them.x - them.vx, dy = me.y + me.vy - them.y - them.vy;
        if(player.type === "ball") return !!this.strikes(me, them);
        return Math.abs(dx) <= Constants.PLAYERWIDTH && Math.abs(dy) <= Constants.PLAYERHEIGHT * (me.ducked ? Constants.DUCKEDHEIGHT : 1);
    }

    // Where someone touches the ball.
    protected strikes(me: Body, ball: Body){
        const tall = me.h * (me.ducked ? Constants.DUCKEDHEIGHT : 1), radius = ball.w / 2;
        return touchesBox({ x: ball.x + radius, y: ball.y - radius, vx: 0, vy: 0, spin: 0, radius }, me.x, me.y - tall, me.w, tall);
    }

    // The highest ground there's a way to.
    protected wayUp(): Way {
        const here = this.routes.below(this.middle, this.y);
        const up = this.routes.grounds.filter(g => g.top < this.shallows).sort((a, b) => a.top - b.top).slice(0, 8);
        for(const g of up){
            const peak = g.pieces.slice().sort((a, b) => Math.min(a.y0, a.y1) - Math.min(b.y0, b.y1))[0];
            const x = peak.y0 === peak.y1 ? (peak.x0 + peak.x1) / 2 : peak.y0 < peak.y1 ? peak.x0 : peak.x1;
            const way = this.routes.to(g, x, this.shallows);
            if(!here || way.from(here, this.middle) < Infinity) return way;
        }
        return null;
    }

    private buttons(plan: Plan, t: number, b: Body): Buttons {
        const over = plan.stop !== undefined && t >= plan.stop;
        const waiting = plan.wait !== undefined && t < plan.wait;
        const turned = plan.turn !== undefined && t >= plan.turn;
        let steer = plan.steer;
        if(plan.to !== undefined){
            // Slows down in time to stop there.
            const off = plan.to - b.middle - b.vx * Math.abs(b.vx) / (2 * Constants.ACCELERATION);
            steer = Math.abs(off) < 15 ? 0 : Math.sign(off);
        }
        return {
            steer: over || waiting ? 0 : turned ? -steer : steer,
            jump: t === 0 && !!plan.jump || t === plan.late && !!b.ground || plan.air !== undefined && !b.ground && (b.fresh || b.ledge > 0) && t > 0 && b.vy > plan.air,
            down: !!plan.down,
            boost: t === 0 && plan.boost || 0
        };
    }

    private press({ steer, jump, down, boost }: Buttons){
        this.left = steer < 0;
        this.right = steer > 0;
        this.space = jump;
        this.down = down;
        this.boostLeft = boost < 0;
        this.boostRight = boost > 0;
    }
}

export default Ai;
