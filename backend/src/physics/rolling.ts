import Shape from "../level/shape";
import Slope from "../level/slope";

// How the football moves: a hollow ball that bounces, slips, grips and rolls, and
// bends through the air when it's spinning. Weights are measured in footballs, speeds
// in pixels a tick, and spin in radians a tick, clockwise.

const HOLLOW = 2 / 3;               // how much of its weight is out at the edge, for turning it
const BOUNCE = 0.7;                 // share of its speed it keeps
const SETTLES = 2;                  // too slow to bounce
const GRIP = 0.6;                   // of the ground
const ROLLING = 0.04;               // speed lost per tick to rolling
const DRAG = 0.001;                 // share of its speed lost per tick to the air
const SPINDOWN = 0.004;             // and of its spin
const BEND = 0.02;                  // how much spin bends its flight
const MOST_BEND = 0.7;              // as a share of gravity, so that it always comes down
const FASTEST = 70;
const MOST_SPIN = 0.6;
const STRIDE = 10;                  // furthest anything moves before looking for contact again

const TOUCHING = 0.01;
const SQUEEZE = 16;                 // most times it goes between a player and the ground in one go

const HEFT = 3;                     // what a player weighs
const KICK_BOUNCE = 0.5;
const KICK_GRIP = 0.7;
// A clean hit puts on more spin than it should, so that where it lands matters.
const ENGLISH = 2.2;
const CLEAN = 4;
// How much of the speed that they meet at a player passes on to it.
export const KICK = (1 + KICK_BOUNCE) * HEFT / (HEFT + 1);

// x and y are the middle.
export interface Round { x: number; y: number; vx: number; vy: number; spin: number; radius: number; squash?: Squash; }

// A hit from a player, and whatever it bounces between straight afterwards. It's all the
// one squash, however many times they touch, so each of them only takes the edge off once.
export interface Squash { left: number; softened: Set<string>; }
const SQUASH = 8;                   // ticks it's over in
const GROUND = "the ground";

// A player, over one tick. x and y are the bottom left, as usual, and end up where the
// ball leaves them.
export interface Kicker {
    who: string;
    fromX: number; fromY: number;
    x: number; y: number;
    vx: number; vy: number;
    width: number; height: number;
    grounded: boolean;
    met: number;                    // fastest they ran into each other
    at: { x: number, y: number };   // and where
    onTop: boolean;                 // standing on it
}

// (nx, ny) points at the middle of the ball from whatever it's touching.
export interface Contact { nx: number; ny: number; depth: number; }
export interface Landing extends Contact { speed: number; }

const clamp = (v: number, low: number, high: number) => Math.min(Math.max(v, low), high);

const fromPoint = (ball: Round, x: number, y: number): Contact => {
    const dx = ball.x - x, dy = ball.y - y, away = Math.hypot(dx, dy);
    return away > ball.radius + TOUCHING || !away ? null : { nx: dx / away, ny: dy / away, depth: Math.max(0, ball.radius - away) };
};

export function touchesBox(ball: Round, left: number, top: number, width: number, height: number): Contact {
    const x = clamp(ball.x, left, left + width), y = clamp(ball.y, top, top + height);
    if(x !== ball.x || y !== ball.y) return fromPoint(ball, x, y);
    // Its middle is inside: out by the nearest side.
    const sides = [
        { nx: 0, ny: -1, depth: ball.y - top }, { nx: 0, ny: 1, depth: top + height - ball.y },
        { nx: -1, ny: 0, depth: ball.x - left }, { nx: 1, ny: 0, depth: left + width - ball.x }
    ].sort((a, b) => a.depth - b.depth);
    return { ...sides[0], depth: sides[0].depth + ball.radius };
}

// Like players, it can come up through a slope but not down.
function touchesSlope(ball: Round, s: Slope): Contact {
    const up = s.direction === "up-right";
    const x0 = s.x, y0 = up ? s.y + s.height : s.y, y1 = up ? s.y : s.y + s.height;
    const along = clamp(((ball.x - x0) * s.width + (ball.y - y0) * (y1 - y0)) / (s.width ** 2 + s.height ** 2), 0, 1);
    const face = ball.y < y0 + (y1 - y0) * (ball.x - x0) / s.width && fromPoint(ball, x0 + s.width * along, y0 + (y1 - y0) * along);
    const end = up ? s.x + s.width : s.x;
    const wall = (ball.x > end) === up && fromPoint(ball, end, clamp(ball.y, s.y, s.y + s.height));
    const contact = !face || (wall && wall.depth > face.depth) ? wall : face;
    return contact && contact.depth < ball.radius / 2 ? contact : null;
}

const touches = (ball: Round, s: Shape) =>
    s instanceof Slope ? touchesSlope(ball, s) : touchesBox(ball, s.leftX(), s.topY(), s.width, s.height);

// The ball against something moving at (ux, uy). `light` is one over the other thing's
// weight, and nothing for the ground.
// Returns the push between them, across and along the surface.
function collide(ball: Round, c: Contact, ux: number, uy: number, light: number, bounce: number, grip: number, english = 1){
    const tx = -c.ny, ty = c.nx;
    const closing = (ux - ball.vx) * c.nx + (uy - ball.vy) * c.ny;
    if(closing <= 0) return null;
    const push = (1 + bounce) * closing / (1 + light);
    // Whatever slips past at the surface is what turns it.
    const slip = (ball.vx - ux) * tx + (ball.vy - uy) * ty - ball.spin * ball.radius;
    const rub = clamp(-slip / (1 + 1 / HOLLOW + light), -grip * push, grip * push);
    ball.spin = clamp(ball.spin - english * rub / (HOLLOW * ball.radius), -MOST_SPIN, MOST_SPIN);
    return { closing, push, rub, tx, ty };
}

// Moves the ball on by a tick. Returns what it's resting on or last bounced off, with the
// speed it hit it at.
export function roll(ball: Round, shapes: Shape[], gravity: number, slick: number = 1, kickers: Kicker[] = []): Landing {
    // Topspin dips, backspin floats.
    const bend = Math.min(1, MOST_BEND * gravity / (BEND * Math.abs(ball.spin) * Math.hypot(ball.vx, ball.vy) || 1)) * BEND * ball.spin;
    const vx = ball.vx * (1 - DRAG) - bend * ball.vy, vy = ball.vy * (1 - DRAG) + bend * ball.vx + gravity;
    const speed = Math.hypot(vx, vy), slower = Math.min(1, FASTEST / (speed || 1));
    ball.vx = vx * slower;
    ball.vy = vy * slower;
    ball.spin *= 1 - SPINDOWN;

    const reach = ball.radius + FASTEST;
    const near = shapes.filter(s => s.rightX() > ball.x - reach && s.leftX() < ball.x + reach && s.bottomY() > ball.y - reach && s.topY() < ball.y + reach);
    const quickest = kickers.reduce((most, k) => Math.max(most, Math.hypot(k.x - k.fromX, k.y - k.fromY)), Math.min(speed, FASTEST));
    const strides = Math.max(1, Math.ceil(quickest / STRIDE));
    const pushed = kickers.map(() => ({ x: 0, y: 0 }));
    let landing: Landing = null;

    if(ball.squash && --ball.squash.left <= 0) ball.squash = null;
    // How much of its speed it comes off something with.
    const soften = (who: string, closing: number, bounce: number) => {
        if(closing <= SETTLES) return 0;
        if(who !== GROUND && !ball.squash) ball.squash = { left: SQUASH, softened: new Set() };
        if(ball.squash?.softened.has(who)) return 1;
        ball.squash?.softened.add(who);
        return bounce;
    };

    const settle = () => {
        let floor: Contact = null;
        for(let pass = 0; pass < 3; pass++){
            const c = near.map(s => touches(ball, s)).filter(Boolean).sort((a, b) => b.depth - a.depth)[0];
            if(!c) break;
            ball.x += c.nx * c.depth;
            ball.y += c.ny * c.depth;
            if(!floor || c.ny < floor.ny) floor = c;
            const closing = -(ball.vx * c.nx + ball.vy * c.ny);
            const hit = collide(ball, c, 0, 0, 0, soften(GROUND, closing, BOUNCE), GRIP * slick);
            if(hit){
                ball.vx += hit.push * c.nx + hit.rub * hit.tx;
                ball.vy += hit.push * c.ny + hit.rub * hit.ty;
            }
            if(!landing || closing > landing.speed) landing = { ...c, speed: Math.max(0, closing) };
        }
        return floor;
    };

    for(let i = 1; i <= strides; i++){
        ball.x += ball.vx / strides;
        ball.y += ball.vy / strides;
        let floor = settle();
        kickers.forEach((k, j) => {
            const left = k.fromX + (k.x - k.fromX) * i / strides + pushed[j].x, feet = k.fromY + (k.y - k.fromY) * i / strides + pushed[j].y;
            const c = touchesBox(ball, left, feet - k.height, k.width, k.height);
            if(!c) return;
            // On the ground, there's only sideways to make room; the same goes for whoever's
            // under it.
            const pinned = floor && c.nx * floor.nx + c.ny * floor.ny < 0;
            const sx = -(floor?.ny ?? 0), sy = floor?.nx ?? 0, sideways = c.nx * sx + c.ny * sy;
            const give = pinned ? sideways ** 2 : 1;
            const planted = k.grounded && c.ny < 0;
            const light = (planted ? c.nx ** 2 : 1) / HEFT;
            if(give + light < 0.001) return;

            // Squeezed against the ground, it goes back and forth between the two until
            // they part.
            for(let turn = 0; turn < SQUEEZE; turn++){
                const closing = (k.vx - ball.vx) * c.nx + (k.vy - ball.vy) * c.ny;
                const hit = collide(ball, c, k.vx, k.vy, light, soften(k.who, closing, KICK_BOUNCE), KICK_GRIP, !turn && closing > CLEAN ? ENGLISH : 1);
                if(!turn && c.ny > 0.8 && closing < SETTLES) k.onTop = true;
                if(!hit) break;
                const { push, rub, tx, ty } = hit;
                ball.vx += push * c.nx + rub * tx;
                ball.vy += push * c.ny + rub * ty;
                const kx = -(push * c.nx + rub * tx) / HEFT, ky = planted ? 0 : -(push * c.ny + rub * ty) / HEFT;
                k.vx += kx;
                k.vy += ky;
                pushed[j].x += kx * (1 - i / strides);
                pushed[j].y += ky * (1 - i / strides);
                if(!turn && closing > k.met){
                    k.met = closing;
                    k.at = { x: ball.x - c.nx * ball.radius, y: ball.y - c.ny * ball.radius };
                }
                floor = settle() || floor;
            }
            // Apart again, the lighter one going further.
            const share = give / (give + light);
            const out = c.depth * share;
            ball.x += pinned ? out * Math.sign(sideways) * sx : out * c.nx;
            ball.y += pinned ? out * Math.sign(sideways) * sy : out * c.ny;
            pushed[j].x -= c.nx * c.depth * (1 - share);
            if(!planted) pushed[j].y -= c.ny * c.depth * (1 - share);
            floor = settle() || floor;
        });
    }
    kickers.forEach((k, j) => {
        k.x += pushed[j].x;
        k.y += pushed[j].y;
    });

    if(landing && landing.ny < -0.5){
        // Slows down what it's rolling at, not how well it's rolling.
        const pace = Math.hypot(ball.vx, ball.vy), turning = Math.abs(ball.spin) * ball.radius;
        const less = (v: number) => v > ROLLING ? 1 - ROLLING / v : 0;
        if(landing.speed <= SETTLES){
            ball.vx *= less(pace);
            ball.vy *= less(pace);
            ball.spin *= less(turning);
        }
    }
    return landing;
}
