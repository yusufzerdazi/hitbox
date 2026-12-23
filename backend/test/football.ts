// The football should bounce, slip, grip and roll like one, and spin by where it's hit.
// Run: npx tsx test/football.ts
import { ArraySchema } from "@colyseus/schema";
import Physics from "../src/physics/physics";
import Ball from "../src/players/ball";
import Player from "../src/players/player";
import Level from "../src/level/level";
import Levels from "../src/level/levels";
import Square from "../src/level/square";
import GameMode from "../src/game/gameMode";

class StubGameMode extends GameMode {
    constructor(){ super(null as any); this.damageEnabled = true; }
}

const GROUND = 270, R = 100;
const flat = () => new Level("Flat", new ArraySchema<Square>(new Square(-50000, GROUND, 100000, 300)), new Square(0, 0, 100, 100), null);
let failures = 0;
const check = (what: string, ok: boolean, found: any = "") => {
    if(!ok) failures++;
    console.log(`${ok ? "ok  " : "FAIL"} ${what} ${found}`);
};
const n = (v: number) => v.toFixed(2);

// A ball with its middle `up` above the ground at x = 0.
function setUp(up = R, level = flat()){
    const physics = new Physics(), mode = new StubGameMode(), ball = new Ball(-R, GROUND - up + R);
    const players: Player[] = [ball], heard: any[] = [];
    const add = (x: number, y: number, vx: number, vy: number) => {
        const p = new Player("red", "p" + players.length, x, y);
        p.clientId = p.name;
        p.xVelocity = vx; p.yVelocity = vy;
        players.push(p);
        return p;
    };
    const tick = (each: () => void = () => {}) => { each(); heard.push(...physics.calculate(players, level, mode)); };
    return { ball, add, tick, heard, players };
}
const turning = (b: Ball) => b.angularVelocity * R;

{   // slipping turns into rolling, and rolling runs down
    const { ball, tick } = setUp();
    ball.xVelocity = 35;
    let rolls = 0, ticks = 0, far = 0;
    for(; ticks < 5000 && ball.xVelocity > 0; ticks++){
        tick();
        if(!rolls && Math.abs(ball.xVelocity - turning(ball)) < 0.05){ rolls = ticks; far = ball.xVelocity; }
    }
    check("a skidding ball starts to roll", rolls > 20 && rolls < 120, `after ${rolls} ticks at ${n(far)}`);
    check("a rolling ball comes to a stop", ball.xVelocity === 0 && ball.angularVelocity === 0, `after ${ticks} ticks, ${Math.round(ball.x + R)} away`);
    check("and has turned as far as it has rolled", ball.angle > 0 && ball.angle * R <= ball.x + R + 1, `${n(ball.angle * R / (ball.x + R))}`);
}
{   // bouncing
    const { ball, tick, heard } = setUp(700);
    const tops: number[] = [];
    let last = 0;
    for(let i = 0; i < 900; i++){ tick(); if(last < 0 && ball.yVelocity >= 0) tops.push(GROUND - ball.y); last = ball.yVelocity; }
    check("each bounce is lower", tops.length > 3 && tops.every((t, i) => !i || t < tops[i - 1]), tops.slice(0, 5).map(Math.round).join(" "));
    check("and it settles on the ground", Math.abs(ball.y - GROUND) < 0.5 && ball.onSurface && ball.xVelocity === 0);
    check("without going on making a noise", heard.filter(m => m[0] === "hitWall").length < 15, heard.filter(m => m[0] === "hitWall").length);
}
{   // spin when it lands
    const land = (spin: number) => { const { ball, tick } = setUp(400); ball.angularVelocity = spin; for(let i = 0; i < 60; i++) tick(); return ball.xVelocity; };
    check("spin throws it forwards or back when it lands", land(0.3) > 3 && land(-0.3) < -3 && land(0) === 0, `${n(land(0.3))} ${n(land(-0.3))}`);
}
{   // spin in the air
    const fly = (spin: number) => { const { ball, tick } = setUp(3000); ball.xVelocity = 25; ball.yVelocity = -10; ball.angularVelocity = spin; for(let i = 0; i < 60; i++) tick(); return GROUND - ball.y; };
    check("topspin dips and backspin floats", fly(0.3) < fly(0) - 40 && fly(-0.3) > fly(0) + 40, `${[0.3, 0, -0.3].map(s => Math.round(fly(s))).join(" ")}`);
}
{   // where it's hit
    console.log("\n  hit at 30 from the left, ball in the air: feet height above its middle, speed it leaves at, spin");
    const hit = (feet: number, way = 1) => {
        const { ball, add, tick } = setUp(1000);
        const p = add(way > 0 ? -R - 70 : R + 20, GROUND - 1000 - feet, 30 * way, 0);
        for(let i = 0; i < 12; i++) tick(() => { p[way > 0 ? "right" : "left"] = true; });
        return { vx: ball.xVelocity, vy: ball.yVelocity, spin: ball.angularVelocity };
    };
    const at = [70, 40, 10, -40, -90, -120, -150].map(feet => ({ feet, ...hit(feet) }));
    at.forEach(h => console.log(`  ${String(h.feet).padStart(5)}   ${n(h.vx).padStart(6)} ${n(h.vy).padStart(6)}   ${n(h.spin)}`));
    check("over the middle gives topspin", at[0].spin > 0.08 && at[1].spin > 0.03);
    check("under the middle gives backspin and lifts it", at[5].spin < -0.05 && at[6].spin < -0.1 && at[6].vy < at[3].vy - 3);
    check("on the middle hardly spins it", Math.abs(at[3].spin) < 0.03);
    check("the same from the other side", [70, -40, -150].every(f => Math.abs(hit(f).spin + hit(f, -1).spin) < 0.02 && Math.abs(hit(f).vx + hit(f, -1).vx) < 0.5));
}
{   // off the ground
    const kick = (boost: boolean) => {
        const { ball, add, tick, heard } = setUp();
        const p = add(-R - 300, GROUND, 0, 0);
        for(let i = 0; i < 40 && !heard.some(m => m[0] === "collision"); i++) tick(() => { p.right = true; if(boost && i === 3) p.boostRight = true; });
        const out = { vx: ball.xVelocity, vy: ball.yVelocity, player: p.xVelocity };
        for(let i = 0; i < 3000; i++) tick(() => { p.right = false; });
        return { ...out, far: ball.x + R };
    };
    const run = kick(false), boost = kick(true);
    console.log(`  kicked at a run: leaves at ${n(run.vx)}, goes ${Math.round(run.far)}; with a boost: ${n(boost.vx)}, ${Math.round(boost.far)}; the player keeps ${n(run.player)}`);
    check("a kick sends it faster than the player", run.vx > 30 && boost.vx > run.vx && boost.far > 2500);
}
{   // a ball that hits somebody
    const { ball, add, tick } = setUp();
    const p = add(150, GROUND, 0, 0);
    ball.xVelocity = 35;
    let most = 0;
    for(let i = 0; i < 40; i++){ tick(); most = Math.max(most, p.xVelocity); }
    check("a ball that hits somebody knocks them back", most > 8 && ball.xVelocity < 10 && p.health === 100, `them ${n(most)}, ball ${n(ball.xVelocity)}`);
}
{   // on top of it
    const { ball, add, tick } = setUp();
    const p = add(-25, GROUND - 260, 0, 0);
    for(let i = 0; i < 200; i++) tick();
    const stood = p.onSurface && Math.abs(p.y - (GROUND - 2 * R)) < 3;
    tick(() => { p.space = true; });
    check("you can stand on it and jump off", stood && p.yVelocity < -15, `${n(p.y)} ${n(p.yVelocity)}`);
}
{   // boosting down on it
    const pound = (off: number, up = 0, boost = true) => {
        const { ball, add, tick } = setUp(R + up);
        const p = add(-25 + off, GROUND - 2 * R - up - 150, 0, 0);
        p.boostCooldown = 0;
        let top = 0, player = 0, bounced = false;
        for(let i = 0; i < 90; i++){
            tick(() => { p.down = boost && i === 1; });
            if(p.yVelocity < -1) bounced = true;
            if(ball.yVelocity < 0 || top) top = Math.max(top, GROUND - ball.y);
            if(bounced) player = Math.max(player, GROUND - 2 * R - p.y);
        }
        return { top, player, x: ball.x + R, spin: ball.angularVelocity };
    };
    const show = (r: any) => `ball ${Math.round(r.top)}, player ${Math.round(r.player)}, ends ${Math.round(r.x)} along`;
    if(process.env.HEIGHTS) console.log([0, 2, 10, 30, 60, 100, 150, 250, 400].map(up => `${up}: ${Math.round(pound(0, up).top)}/${Math.round(pound(0, up).player)}`).join("  "));
    const middle = pound(0), left = pound(-50), right = pound(50), air = pound(0, 60), fall = pound(0, 0, false);
    console.log(`  boosted down on: ${show(middle)}; left of the middle: ${show(left)}; in the air: ${show(air)}; only fallen on: ${show(fall)}`);
    check("boosting down on it bounces it up", middle.top > 60 && air.top > 60);
    check("harder than falling on it", middle.top > 1.5 * fall.top);
    check("and away from the side it's hit on", left.x > 50 && Math.abs(left.x + right.x) < 2);
}
{   // anything at all, on every map
    let deep = 0, fast = 0, bad = 0;
    const names = ["LongIsland", "Hills", "Halfpipe", "Complex"];
    for(const name of names) for(let game = 0; game < 15; game++){
        const level = (Levels as any)[name]();
        const { ball, add, tick } = setUp(400, level);
        ball.x = level.spawnArea.x + Math.random() * level.spawnArea.width;
        const ps = [0, 1, 2, 3].map(() => add(ball.x + (Math.random() - 0.5) * 600, GROUND - 150, 0, 0));
        for(let i = 0; i < 500 && ball.alive; i++){
            tick(() => ps.forEach(p => {
                if(Math.random() < 0.7){ p.right = ball.x + R > p.x; p.left = !p.right; }
                p.space = Math.random() < 0.05; p.down = Math.random() < 0.1;
                if(Math.random() < 0.03) p.boostRight = p.right, p.boostLeft = p.left;
                if(p.health <= 0 || !p.alive){ p.health = 100; p.alive = true; p.x = ball.x - 300; p.y = ball.y; }
            }));
            if([ball, ...ps].some(p => ![p.x, p.y, p.xVelocity, p.yVelocity].every(Number.isFinite))) bad++;
            fast = Math.max(fast, Math.hypot(ball.xVelocity, ball.yVelocity));
            if(name === "LongIsland") deep = Math.max(deep, ...[ball, ...ps].filter(p => p.alive && p.x > -2900 && p.x < 3700).map(p => p.y - GROUND));
        }
    }
    check("nothing breaks in a scrum", !bad && deep < 6 && fast < 100, `deepest ${n(deep)}, fastest ${n(fast)}`);
}
console.log(failures ? `\n${failures} failed` : "\nThe ball behaves");
process.exit(failures ? 1 : 0);
