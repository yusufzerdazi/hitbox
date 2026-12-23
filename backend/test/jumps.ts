// Nobody should be able to stay in the air for good. Tries many ways of mashing the
// buttons over open water and reports the longest anyone lasts.
// Run: npx tsx test/jumps.ts
import Physics from "../src/physics/physics";
import Player from "../src/players/player";
import Level from "../src/level/level";
import Levels from "../src/level/levels";
import GameMode from "../src/game/gameMode";

const LONGEST = 60 * 60;        // ticks

class StubGameMode extends GameMode {
    constructor(){ super(null as any); this.damageEnabled = false; }
}

let failures = 0;
Object.keys(Levels).forEach(name => {
    let longest = 0, furthest = 0;
    for(let wait = 0; wait <= 240; wait += 4) for(const [drop, boost] of [[false, false], [false, true], [true, false]]){
        const level = (Levels as any)[name]() as Level;
        const land = Array.from(level.platforms).filter(p => p.type !== "border");
        const right = Math.max(...land.map(p => p.rightX()));
        // Off the right-hand end, from as high as the map goes.
        const top = Math.min(...land.map(p => p.topY()));
        level.platforms.clear();
        const physics = new Physics(), mode = new StubGameMode();
        const player = new Player("red", "p", right, top);
        player.clientId = "p";
        player.yVelocity = -20;
        let ticks = 0, since = 0;
        while(player.health > 0 && ticks < LONGEST){
            player.right = true;
            player.space = ++since > wait;
            if(player.space && player.boostCooldown <= 40) since = 0;
            player.down = drop && ticks % 200 === 199;
            if(boost && ticks % 90 === 0) player.boostRight = true;
            physics.calculate([player], level, mode);
            ticks++;
        }
        longest = Math.max(longest, ticks);
        furthest = Math.max(furthest, player.x - right);
    }
    const forever = longest >= LONGEST;
    if(forever) failures++;
    console.log(`${name.padEnd(14)} longest ${(longest / 60).toFixed(1).padStart(5)}s  furthest ${Math.round(furthest)}${forever ? "   <-- never comes down" : ""}`);
});
console.log(failures ? `\n${failures} maps can be flown away from` : "\nEverybody comes down");
process.exit(failures ? 1 : 0);
