import Constants from '../../constants';
import Level from '../../level/level';
import Shape from '../../level/shape';
import Terrain, { Body, Buttons, Nearby } from './terrain';

// Which pieces of ground can be reached from which, worked out by trying the jumps.

const RUN = 27;                     // pixels a tick, allowing for getting going
const LONGEST = 170;                // ticks to give a jump
const HALF = Constants.PLAYERWIDTH / 2;
const TALL = Constants.PLAYERHEIGHT;

interface Piece { x0: number; x1: number; y0: number; y1: number; shape: Shape; }
interface Jump { from: number; to: Ground; at: number; ticks: number; }

// A stretch that can be walked from end to end.
export class Ground {
    pieces: Piece[];
    jumps: Jump[] = [];
    number: number;

    constructor(pieces: Piece[]){
        this.pieces = pieces.sort((a, b) => a.x0 - b.x0);
    }

    get x0(){ return this.pieces[0].x0; }
    get x1(){ return this.pieces[this.pieces.length - 1].x1; }
    get middle(){ return (this.x0 + this.x1) / 2; }

    clamp(x: number){ return Math.max(this.x0, Math.min(x, this.x1)); }

    // Infinity for a gap where something has been destroyed.
    height(x: number){
        const at = this.clamp(x);
        const p = this.pieces.filter(p => at >= p.x0 && at <= p.x1 && p.shape.durability > 0)[0];
        return p ? p.y0 + (p.y1 - p.y0) * (at - p.x0) / Math.max(1, p.x1 - p.x0) : Infinity;
    }

    get top(){ return Math.min(...this.pieces.map(p => Math.min(p.y0, p.y1))); }
}

// How long it takes to get to one place from anywhere else.
export class Way {
    constructor(private to: Ground, private x: number, private left: Map<Jump, number>){}

    from(ground: Ground, x: number): number {
        if(!ground) return Infinity;
        let best = ground === this.to ? Math.abs(x - this.x) / RUN : Infinity;
        for(const j of ground.jumps) best = Math.min(best, Math.abs(x - j.from) / RUN + this.left.get(j));
        return best;
    }
}

// Ways of leaving the ground. `out` steers one way for a bit and then the other, to
// get round an edge; `wait` goes straight up first.
const LEAPS: { air: number, wait?: number, out?: number }[] = [];
[Infinity, -4, 9].forEach(air => LEAPS.push({ air }, { air, wait: 24 }, { air, out: 14 }, { air, out: 28 }));

export default class Routes {
    terrain: Terrain;
    grounds: Ground[] = [];

    // Levels are built the same way every time, so each only has to be worked out once.
    private static known = new Map<string, { from: number, to: number, at: number, ticks: number }[][]>();

    constructor(level: Level, terrain: Terrain){
        this.terrain = terrain;
        this.findGround();
        const key = `${level.name} ${this.grounds.length}`;
        const known = Routes.known.get(key);
        if(known) known.forEach((jumps, i) => this.grounds[i].jumps = jumps.map(j => ({ ...j, to: this.grounds[j.to] })));
        else {
            this.grounds.forEach(g => this.findJumps(g));
            Routes.known.set(key, this.grounds.map(g => g.jumps.map(j => ({ ...j, to: j.to.number }))));
        }
    }

    // Work a level out ahead of time, so that it doesn't hold up the start.
    static learn(level: Level){
        new Routes(level, new Terrain(level));
    }

    private findGround(){
        const { boxes, ramps } = this.terrain;
        const pieces: Piece[] = ramps.map(({ x0, x1, y0, y1, shape }) => ({ x0, x1, y0, y1, shape }));
        boxes.filter(b => Terrain.canStandOn(b.shape)).forEach(b => {
            // Leave out where something is in the way of standing on it.
            const walls = boxes.filter(o => o !== b && o.top < b.top - 2 && o.bottom > b.top - TALL + 2)
                .map(o => [o.x0 - HALF, o.x1 + HALF])
                .concat(ramps.filter(r => Math.min(r.y0, r.y1) < b.top - 2 && Math.max(r.y0, r.y1) > b.top - TALL).map(r => [r.x0, r.x1]))
                .sort((p, q) => p[0] - q[0]);
            let from = b.x0;
            walls.concat([[b.x1, b.x1]]).forEach(([x0, x1]) => {
                const to = Math.min(x0, b.x1);
                if(to - from > 4) pieces.push({ x0: from, x1: to, y0: b.top, y1: b.top, shape: b.shape });
                from = Math.max(from, x1);
            });
        });
        // Join up the ones that meet.
        const left = pieces.sort((a, b) => a.x0 - b.x0);
        while(left.length){
            const chain = [left.shift()];
            for(let next; (next = left.findIndex(p => {
                const end = chain[chain.length - 1];
                return Math.abs(p.x0 - end.x1) < 3 && Math.abs(p.y0 - end.y1) < 8;
            })) >= 0;) chain.push(left.splice(next, 1)[0]);
            this.grounds.push(new Ground(chain));
        }
        this.grounds.forEach((g, i) => g.number = i);
    }

    private findJumps(ground: Ground){
        const best = new Map<string, Jump>();
        const width = ground.x1 - ground.x0;
        const every = Math.max(150, width / 14), starts = [ground.x0, ground.x1];
        for(let x = ground.x0 + every / 2; x < ground.x1; x += every) starts.push(x);
        const near = this.terrain.near(ground.x0 - 3200, ground.x1 + 3200);
        starts.forEach(from => [-1, 1].forEach(way => {
            const room = way > 0 ? from - ground.x0 : ground.x1 - from;
            const speed = way * Math.min(Constants.TERMINAL, Math.sqrt(6 * Math.max(0, room)));
            const tries = LEAPS.map(l => ({ ...l, leap: true }));
            // Walking off the end.
            if(way > 0 ? from === ground.x1 : from === ground.x0) tries.push({ air: Infinity, leap: false }, { air: 9, leap: false }, { air: 9, out: 14, leap: false });
            tries.forEach(({ air, wait = 0, out = Infinity, leap }) => {
                const landing = this.fly(from, ground.height(from), wait ? 0 : speed, near, t => t < wait ? 0 : t < out ? way : -way, air, leap);
                if(!landing || landing.ground === ground) return;
                const key = landing.ground.number + (from < ground.middle ? " l" : " r");
                const old = best.get(key), jump = { from, to: landing.ground, at: landing.x, ticks: landing.ticks + 3 };
                if(!old || jump.ticks < old.ticks) best.set(key, jump);
            });
        }));
        ground.jumps = Array.from(best.values());
    }

    private fly(x: number, y: number, vx: number, near: Nearby, steer: (t: number) => number, air: number, leap: boolean){
        const b: Body = Object.assign(Object.create(Body.prototype), {
            x: x - HALF, y, vx, vy: 0, w: Constants.PLAYERWIDTH, h: TALL, ground: leap, slope: 0, tired: 0, jumped: false,
            ducked: false, sliding: false, slid: false, landed: null, impact: 0
        });
        if(!leap) b.x += Math.sign(steer(0)) * (HALF * 2 + 1);
        const buttons: Buttons = { steer: 0, jump: leap, down: false, boost: 0 };
        for(let t = 0; t < LONGEST; t++){
            buttons.steer = steer(t);
            buttons.jump = t === 0 ? leap : !b.jumped && b.vy > air;
            this.terrain.step(b, buttons, near);
            if(b.y > Constants.HEIGHT + TALL) return null;
            if(b.ground && t > 2){
                const ground = this.groundAt(b.middle, b.y);
                return ground && { ground, x: b.middle, ticks: t };
            }
        }
        return null;
    }

    // What someone with their feet at y is standing on.
    groundAt(x: number, y: number): Ground {
        let found: Ground = null, off = 14;
        this.grounds.forEach(g => {
            if(x < g.x0 - HALF || x > g.x1 + HALF) return;
            const d = Math.abs(g.height(x) - y);
            if(d < off){ off = d; found = g; }
        });
        return found;
    }

    // What they'd come down on.
    below(x: number, y: number): Ground {
        let found: Ground = null, top = Infinity;
        this.grounds.forEach(g => {
            if(x < g.x0 - HALF || x > g.x1 + HALF) return;
            const h = g.height(x);
            if(h >= y - 14 && h < top){ top = h; found = g; }
        });
        return found;
    }

    // Everything under water, or gone, is out of bounds.
    to(ground: Ground, x: number, waterY: number): Way {
        const left = new Map<Jump, number>();
        const way = new Way(ground, x, left);
        const jumps: Jump[] = [];
        this.grounds.forEach(g => g.jumps.forEach(j => { left.set(j, Infinity); jumps.push(j); }));
        for(let changed = true, rounds = 0; changed && rounds < 40; rounds++){
            changed = false;
            jumps.forEach(j => {
                if(j.to.height(j.at) >= waterY) return;
                const ticks = j.ticks + way.from(j.to, j.at);
                if(ticks < left.get(j) - 0.01){ left.set(j, ticks); changed = true; }
            });
        }
        return way;
    }
}
