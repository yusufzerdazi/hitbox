import Constants from '../../constants';
import Level, { NOT_LAND } from '../../level/level';
import Shape from '../../level/shape';
import Slope from '../../level/slope';
import Player from '../player';

// What computer players use to look ahead: a stripped down copy of the physics that
// can be run forward cheaply. It only has to be close, as they keep looking again.

const PASS_THROUGH = ["trunk", "leaves", "backgroundleaves", "goal", "hillfill"];
const TOUCHING = 2;
const STEEPEST = 1.5;
const SLIPPERY = 0.1;

export interface Box { x0: number; x1: number; top: number; bottom: number; shape: Shape; }
// y0 and y1 are the heights of its two ends.
export interface Ramp { x0: number; x1: number; y0: number; y1: number; gradient: number; shape: Shape; }
export interface Nearby { boxes: Box[]; ramps: Ramp[]; }

export interface Buttons { steer: number; jump: boolean; down: boolean; boost: number; }

// Someone, or something, as it moves through the look-ahead.
export class Body {
    x: number; y: number; vx: number; vy: number;
    w: number; h: number;
    ground: boolean;
    ledge: number;                  // ticks left in which to jump as if still on the ground
    slope: number = 0;              // gradient underfoot
    tired: number;                  // stamina used up, as boostCooldown
    ducked: boolean = false;
    sliding: boolean = false;
    slid: boolean = false;
    landed: Shape = null;           // what they're standing on
    stage: number;                  // gates they've been through, in a race
    impact: number = 0;             // how fast they came down on it

    constructor(p: Player){
        this.x = p.x; this.y = p.y;
        this.vx = p.xVelocity || 0; this.vy = p.yVelocity || 0;
        this.w = p.width; this.h = p.height;
        this.ground = p.onSurface;
        this.ledge = p.ledge;
        this.tired = p.boostCooldown;
        this.ducked = p.ducked;
        this.stage = p.lives || 0;
        this.sliding = this.slid = p.sliding;
    }

    get middle(){ return this.x + this.w / 2; }
    // Whether there's the stamina for a boost, a pound or a jump in the air.
    get fresh(){ return this.tired + Constants.BOOSTCOST <= 100; }
    get speed(){ return Math.hypot(this.vx, this.vy); }
}

export default class Terrain {
    boxes: Box[] = [];
    ramps: Ramp[] = [];
    gravity: number;
    grip: number;
    rest: number;                   // stamina that comes back per tick in the air

    constructor(level: Level){
        this.gravity = Constants.VERTICALACCELERATION * (level.gravity || 1);
        this.grip = level.grip;
        this.rest = level.airRecovery;
        level.platforms.forEach(p => this.add(p));
    }

    // How many times longer than usual everything spends in the air.
    get slowness(){ return Constants.VERTICALACCELERATION / this.gravity; }

    add(p: Shape){
        if(p instanceof Slope){
            const up = p.direction === "up-right", low = p.y + p.height;
            this.ramps.push({
                x0: p.x, x1: p.x + p.width, y0: up ? low : p.y, y1: up ? p.y : low,
                gradient: (up ? -1 : 1) * p.height / p.width, shape: p
            });
        } else if(!PASS_THROUGH.includes(p.type)){
            this.boxes.push({ x0: p.leftX(), x1: p.rightX(), top: p.topY(), bottom: p.bottomY(), shape: p });
        }
    }

    near(x0: number, x1: number): Nearby {
        const within = (s: { x0: number, x1: number, shape: Shape }) => s.x1 > x0 && s.x0 < x1 && s.shape.durability > 0;
        return { boxes: this.boxes.filter(within), ramps: this.ramps.filter(within) };
    }

    static canStandOn(shape: Shape){
        return !NOT_LAND.includes(shape.type);
    }

    // Height of a ramp under a body: the uphill corner is the one that touches.
    static under(r: Ramp, x: number, w: number){
        const corner = Math.min(Math.max(r.gradient < 0 ? x + w : x, r.x0), r.x1);
        return r.y0 + (corner - r.x0) * r.gradient;
    }

    // Where someone is now, ready to be moved on.
    body(p: Player, slid: boolean = false): Body {
        const b = new Body(p);
        b.slid = b.slid || slid;
        if(b.ground){
            let nearest = 4;
            this.ramps.forEach(r => {
                if(b.x + b.w <= r.x0 || b.x >= r.x1 || r.shape.durability <= 0) return;
                const off = Math.abs(Terrain.under(r, b.x, b.w) - b.y);
                if(off < nearest){ nearest = off; b.slope = this.onPeak(r, b) ? 0 : r.gradient; }
            });
        }
        return b;
    }

    // Past the top end, where the ground is level.
    private onPeak(r: Ramp, b: Body){
        return r.gradient < 0 ? b.x + b.w > r.x1 : b.x < r.x0;
    }

    // One tick, in the same order as the real thing.
    step(b: Body, buttons: Buttons, { boxes, ramps }: Nearby){
        const { ACCELERATION, TERMINAL, JUMPSPEED, BOOSTSPEED, BOOSTCOST } = Constants;
        const { steer, down } = buttons;
        if(buttons.boost && b.fresh){
            b.vx = buttons.boost > 0 ? Math.max(b.vx, BOOSTSPEED) : Math.min(b.vx, -BOOSTSPEED);
            b.tired += BOOSTCOST;
        }
        const grounded = down && b.ground;
        b.sliding = grounded && (Math.abs(b.slope) >= SLIPPERY || (b.slid && Math.abs(b.vx) > 5));
        if(b.sliding){
            if(!b.slid && b.vx * b.slope >= 0) b.vx = Math.sign(b.slope) * Math.max(Math.abs(b.vx), Constants.SLIDEKICK);
            b.slid = true;
        } else if(grounded || !down) b.slid = false;
        b.ducked = grounded && !b.sliding;
        if(b.ducked) b.tired = Math.max(b.tired, 50);
        if(down && !b.ground && !b.slid && b.fresh){
            b.vy = BOOSTSPEED;
            b.ledge = 0;
            b.tired += BOOSTCOST;
        }
        b.tired = Math.max(0, b.tired - (b.ground ? Constants.RECOVERY : this.rest));

        const grip = b.ground ? this.grip : 1;
        if(b.sliding){
            const pull = Constants.SLIDEACCELERATION * b.slope / Math.hypot(1, b.slope);
            b.vx = Math.abs(b.slope) < SLIPPERY ? b.vx * Constants.SLIDEFRICTION ** this.grip : b.vx + pull;
            b.vx = Math.max(-Constants.SLIDESPEED, Math.min(b.vx, Constants.SLIDESPEED));
        } else if(Math.abs(b.vx) <= TERMINAL || b.vx * steer < 0){
            if(steer > 0) b.vx = Math.min(b.vx + ACCELERATION * grip, TERMINAL);
            else if(steer < 0) b.vx = Math.max(b.vx - ACCELERATION * grip, -TERMINAL);
        } else b.vx *= Constants.FRICTION;
        if(!steer && !b.sliding) b.vx = Math.sign(b.vx) * Math.max(0, Math.abs(b.vx) - ACCELERATION * grip * grip);

        const late = !b.ground && b.ledge > 0;
        b.ledge = b.ground ? Constants.LEDGELASTS : Math.max(0, b.ledge - 1);
        let leaps = false;
        if(buttons.jump){
            if(b.ground || late) leaps = true;
            else if(b.fresh){
                leaps = true;
                b.tired += BOOSTCOST;
            }
        }

        const was = b.ground, feet = b.y, head = b.y - b.h;
        let mx = b.ducked ? 0 : b.vx, my: number;
        if(was && b.slope) mx /= Math.hypot(1, b.slope);
        const rise = -mx * b.slope;
        if(leaps){
            b.vy = -Math.max(JUMPSPEED, was && b.slope ? rise + 5 : late ? 5 - b.vy : 0);
            b.ledge = 0;
        }
        const follow = was && !leaps;
        if(follow && b.slope) my = -rise;
        else {
            b.vy = (follow ? 0 : b.vy) + this.gravity;
            my = b.vy;
        }

        let nx = b.x + mx, ny = b.y + my;
        const reach = Math.abs(mx) * STEEPEST + TOUCHING;
        let floor = Infinity, slope = 0, landed: Shape = null;
        for(let i = 0; i < boxes.length; i++){
            const s = boxes[i];
            if(nx + b.w <= s.x0 || nx >= s.x1 || ny <= s.top - (follow ? TOUCHING : 0) || ny - b.h >= s.bottom) continue;
            if(feet <= s.top + (was && b.slope ? reach : TOUCHING) && my >= -reach){
                if(s.top < floor && (my >= 0 || follow)){ floor = s.top; slope = 0; landed = s.shape; }
            } else if(b.x + b.w <= s.x0 + 1 || b.x >= s.x1 - 1){
                nx = b.x + b.w <= s.x0 + 1 ? s.x0 - b.w : s.x1;
                b.vx *= -Constants.WALLDAMPING;
            } else if(my < 0 && head >= s.bottom - TOUCHING){
                ny = s.bottom + b.h;
                b.vy = 0;
            }
        }
        for(let i = 0; i < ramps.length; i++){
            const r = ramps[i];
            if(nx + b.w <= r.x0 || nx >= r.x1) continue;
            const top = Terrain.under(r, nx, b.w);
            const lands = follow ? Math.abs(top - feet) <= reach
                : my >= 0 && ny >= top && feet <= Terrain.under(r, b.x, b.w) + TOUCHING;
            if(lands && top < floor){ floor = top; slope = r.gradient < 0 ? (nx + b.w > r.x1 ? 0 : r.gradient) : nx < r.x0 ? 0 : r.gradient; landed = r.shape; }
        }
        b.x = nx;
        b.y = ny;
        b.landed = landed;
        b.ground = landed !== null;
        if(landed){
            b.y = floor;
            b.impact = b.vy;
            if(!was && down && slope) b.vx = (b.vx + b.vy * slope) / Math.hypot(1, slope);
            b.vy = 0;
        } else if(follow && b.slope){
            // Off the top of a ramp.
            b.vy = rise > 0 ? -Math.min(rise, Constants.LAUNCHSPEED) : 0;
        }
        b.slope = slope;
    }
}
