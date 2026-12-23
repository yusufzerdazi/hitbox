// Drives the real physics over every sloped map, without a server, and reports
// how well players stay on the ground. Run: npx tsx test/slopes.ts
import Physics from "../src/physics/physics";
import Player from "../src/players/player";
import Level from "../src/level/level";
import Levels from "../src/level/levels";
import Slope from "../src/level/slope";
import GameMode from "../src/game/gameMode";

const PASS_THROUGH = ["trunk", "leaves", "goal", "backgroundleaves", "hillfill"];

class StubGameMode extends GameMode {
    constructor(){ super(null as any); this.damageEnabled = false; }
}

// Highest ground (smallest y) under a box standing between x0 and x1.
function support(level: Level, x0: number, x1: number, feet: number){
    let best = Infinity;
    level.platforms.forEach(p => {
        if(PASS_THROUGH.includes(p.type) || x1 <= p.x || x0 >= p.x + p.width) return;
        let top = p.y;
        if(p.type === "slope"){
            const up = (p as Slope).direction === "up-right";
            const x = up ? Math.min(x1, p.x + p.width) : Math.max(x0, p.x);
            const along = (x - p.x) / p.width;
            top = p.y + p.height * (up ? 1 - along : along);
        }
        // Only what the box could be standing on, not ceilings above it.
        if(top > feet - 75 && top < best) best = top;
    });
    return best;
}

interface Result { frames: number; grounded: number; sunk: number; deepest: number; hops: number; stuck: number; top: number; }
type Drive = (p: Player, i: number, dir: number) => void;

// Runs back and forth between x0 and x1 while `drive` presses the buttons.
function run(level: Level, startX: number, x0: number, x1: number, direction: number, frames: number, drive: Drive): Result | null {
    const physics = new Physics(), mode = new StubGameMode();
    const player = new Player("red", "runner", startX, 0);
    player.clientId = "runner";
    // Start just above the highest surface that isn't a roof.
    let top = Infinity;
    for(let y = 700; y > -2500; y -= 50) top = Math.min(top, support(level, startX, startX + 50, y));
    if(top === Infinity) return null;       // over a gap
    player.y = top - 40;
    for(let i = 0; i < 60; i++) physics.calculate([player], level, mode);

    const result = { frames: 0, grounded: 0, sunk: 0, deepest: 0, hops: 0, stuck: 0, top: 0 };
    let last = player.x, dir = direction, was = player.onSurface;
    for(let i = 0; i < frames; i++){
        if(player.x < x0 + 40) dir = 1;
        if(player.x > x1 - 90) dir = -1;
        player.left = player.right = player.space = player.down = false;
        drive(player, i, dir);
        const pressedJump = player.space;
        physics.calculate([player], level, mode);
        const ground = support(level, player.x, player.x + player.width, player.y);
        if(player.y > 620 || !player.alive) break;
        const depth = ground === Infinity ? 0 : player.y - ground;
        result.frames++;
        if(player.onSurface) result.grounded++;
        // Leaving ground that carries on underfoot; running off a ledge is fine.
        if(was && !player.onSurface && !pressedJump && ground - player.y < 60) result.hops++;
        was = player.onSurface;
        if(depth > 2) result.sunk++;
        result.deepest = Math.max(result.deepest, depth);
        result.top = Math.max(result.top, Math.abs(player.xVelocity));
        if((player.left || player.right) && Math.abs(player.x - last) < 0.5 && Math.abs(player.xVelocity) < 0.5) result.stuck++;
        last = player.x;
    }
    return result;
}

const go = (p: Player, dir: number) => { if(dir > 0) p.right = true; else p.left = true; };
const drives: { [name: string]: Drive } = {
    "stand": () => {},
    "run": (p, i, dir) => go(p, dir),
    "boost": (p, i, dir) => { go(p, dir); if(i % 40 === 0){ if(dir > 0) p.boostRight = true; else p.boostLeft = true; } },
    "hop": (p, i, dir) => { go(p, dir); if(i % 130 === 0) p.space = true; },
    "slide": (p, i, dir) => { go(p, dir); p.down = i % 200 > 60; },
    "dive": (p, i, dir) => { go(p, dir); if(i % 160 === 0) p.space = true; p.down = i % 160 > 25; },
    "pound": (p, i, dir) => { go(p, dir); if(i % 110 === 0) p.space = true; if(i % 110 > 40 && i % 110 < 90 && !p.onSurface) p.down = true; },
};

let failures = 0;
Object.keys(Levels).forEach(name => {
    const level = (Levels as any)[name]() as Level;
    const slopes = level.platforms.filter(p => p.type === "slope");
    if(!slopes.length) return;
    const left = Math.min(...slopes.map(s => s.x)), right = Math.max(...slopes.map(s => s.x + s.width));
    Object.keys(drives).forEach(drive => {
        const total = { frames: 0, grounded: 0, sunk: 0, deepest: 0, hops: 0, stuck: 0, top: 0 };
        for(let k = 0; k <= 12; k++) [1, -1].forEach(dir => {
            const r = run(level, left + (right - left - 50) * k / 12, left, right, dir, 600, drives[drive]);
            if(!r) return;
            total.frames += r.frames; total.grounded += r.grounded; total.sunk += r.sunk; total.stuck += r.stuck; total.hops += r.hops;
            total.deepest = Math.max(total.deepest, r.deepest);
            total.top = Math.max(total.top, r.top);
        });
        const pct = (n: number) => (100 * n / total.frames).toFixed(1).padStart(5) + "%";
        if(total.sunk) failures++;
        console.log(`${name.padEnd(12)} ${drive.padEnd(6)} frames ${String(total.frames).padStart(5)}  grounded ${pct(total.grounded)}` +
            `  sunk ${pct(total.sunk)}  deepest ${total.deepest.toFixed(1).padStart(6)}  unasked hops ${String(total.hops).padStart(4)}` +
            `  stuck ${pct(total.stuck)}  top speed ${total.top.toFixed(1)}`);
    });
});
console.log(failures ? `\n${failures} runs sank into the ground` : "\nNobody sank");
process.exit(failures ? 1 : 0);
