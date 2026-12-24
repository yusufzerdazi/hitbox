// Running off something leaves a few ticks in which jumping is still free. Checks that it
// is, that it runs out, and that it never gives anyone a second free jump.
// Run: npx tsx test/ledges.ts
import Physics from "../src/physics/physics";
import Player from "../src/players/player";
import Ball from "../src/players/ball";
import Constants from "../src/constants";
import Levels from "../src/level/levels";
import Square from "../src/level/square";
import Slope from "../src/level/slope";
import GameMode from "../src/game/gameMode";
import Terrain, { Buttons } from "../src/players/ai/terrain";

const LASTS = Constants.LEDGELASTS, FULL = 0, EMPTY = 100;

class StubGameMode extends GameMode {
    constructor(){ super(null as any); this.damageEnabled = false; }
}

let failures = 0;
const check = (what: string, ok: boolean, detail = "") => {
    if(!ok) failures++;
    console.log(`${ok ? "ok    " : "FAILED"} ${what}${detail && `: ${detail}`}`);
};

// Someone standing 200 from the right-hand end of a platform, or of a ramp up to it.
function setUp(map = "LongIsland", ramp = false){
    const level = (Levels as any)[map]();
    level.platforms.clear();
    level.platforms.push(ramp ? new Slope(-2000, 0, 2000, 600, "up-right") : new Square(-2000, 0, 2000, 100));
    const physics = new Physics(), mode = new StubGameMode();
    const player = new Player("red", "p", -250, ramp ? 40 : 0);
    player.clientId = "p";
    const others: Player[] = [];
    const tick = () => physics.calculate([player, ...others], level, mode);
    for(let i = 0; i < 30; i++) tick();
    return { level, player, others, tick };
}

// Runs off the end, presses jump on the nth tick after, and says how that went.
function runOff(press: number, tired: number, { map = "LongIsland", ramp = false, drop = false, hold = 1 } = {}){
    const { player, tick } = setUp(map, ramp);
    player.right = true;
    while(player.onSurface) tick();
    for(let i = 1; i < press; i++){
        if(drop && i === 1){ player.boostCooldown = FULL; player.down = true; }
        tick();
        player.down = false;
    }
    player.boostCooldown = tired;
    const before = player.yVelocity;
    player.space = true;
    tick();
    const spent = player.boostCooldown - tired, jumped = player.yVelocity < Math.min(before, 0) - 1 && player.yVelocity < -15;
    const speed = -player.yVelocity;
    let least = 100;
    for(let i = 1; i < hold; i++){ tick(); least = Math.min(least, 100 - player.boostCooldown); }
    return { jumped, free: spent <= 0, speed, least };
}

const ticks = Array.from({ length: LASTS }, (_, i) => i + 1);
for(const map of ["LongIsland", "Moonball"]) for(const ramp of [false, true]){
    const where = `${ramp ? "off a ramp" : "off a ledge"}${map === "Moonball" ? " in low gravity" : ""}`;
    const now = ticks.map(t => runOff(t, 10, { map, ramp }));
    check(`${where}, jumping is free for ${LASTS} ticks`, now.every(r => r.jumped && r.free), now.map(r => r.speed.toFixed(0)).join(" "));
    check("  even with no stamina", ticks.every(t => runOff(t, EMPTY, { map, ramp }).jumped));
    const late = runOff(LASTS + 1, 10, { map }), tired = runOff(LASTS + 1, EMPTY, { map });
    check("  then it costs stamina again", late.jumped && !late.free && !tired.jumped);
}
check("holding jump doesn't go on to spend stamina", runOff(3, 10, { hold: 20 }).least >= 90);
check("boosting down gives it up", !runOff(4, EMPTY, { drop: true }).jumped);

{   // jumping, then jumping again at once
    const free = ticks.filter(wait => {
        const { player, tick } = setUp();
        player.space = true;
        tick();
        player.space = false;
        for(let i = 1; i < wait; i++) tick();
        player.boostCooldown = EMPTY;
        player.space = true;
        const before = player.yVelocity;
        tick();
        return player.yVelocity < before;
    });
    check("jumping off the ground uses it up", !free.length, free.join(" "));
    const twice = ticks.filter(wait => {
        const { player, tick } = setUp();
        player.right = true;
        while(player.onSurface) tick();
        player.space = true;
        tick();
        for(let i = 1; i < wait; i++) tick();
        player.boostCooldown = EMPTY;
        player.space = true;
        const before = player.yVelocity;
        tick();
        return player.yVelocity < before;
    });
    check("so does jumping late", !twice.length, twice.join(" "));
}
{   // thrown up, rather than running off
    const again = (player: Player, tick: () => void) => {
        const up = -player.yVelocity;
        while(player.onSurface) tick();
        player.boostCooldown = EMPTY;
        const before = player.yVelocity;
        player.space = true;
        tick();
        return { up, jumped: player.yVelocity < before };
    };
    const { player, others, tick } = setUp();
    const ball = new Ball(-1000, 0);
    others.push(ball);
    player.x = ball.x + ball.width / 2 - player.width / 2;
    player.y = -ball.height - 5;
    for(let i = 0; i < 30; i++) tick();
    const stood = player.onSurface;
    ball.yVelocity = -30;
    tick();
    const kicked = again(player, tick);
    check("being thrown up by the ball doesn't give one", stood && kicked.up > 10 && !kicked.jumped, `thrown up at ${kicked.up.toFixed(0)}`);

    const hit = setUp();
    hit.player.yVelocity = -15;
    hit.tick();
    check("nor does being knocked up off the ground", !again(hit.player, hit.tick).jumped);
}
{   // what the computer players expect
    let worst = 0;
    for(const ramp of [false, true]) for(let press = 1; press <= LASTS + 3; press++) for(const tired of [10, EMPTY]){
        const { level, player, tick } = setUp("LongIsland", ramp);
        player.right = true;
        while(player.onSurface) tick();
        player.boostCooldown = tired;
        const terrain = new Terrain(level), b = terrain.body(player);
        const near = terrain.near(-1e5, 1e5);
        for(let t = 1; t <= press + 5; t++){
            const buttons: Buttons = { steer: 1, jump: t === press, down: false, boost: 0 };
            player.space = buttons.jump;
            tick();
            terrain.step(b, buttons, near);
            worst = Math.max(worst, Math.abs(b.y - player.y), Math.abs(b.tired - player.boostCooldown));
        }
    }
    check("computer players see it coming", worst < 1, `out by ${worst.toFixed(2)}`);
}
console.log(failures ? `\n${failures} failed` : "\nLate jumps are free, once");
process.exit(failures ? 1 : 0);
