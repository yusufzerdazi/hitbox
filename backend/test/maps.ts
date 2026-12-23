// Checks every map: players must find somewhere to spawn, land, and stay up when
// left alone. Run: npx tsx test/maps.ts
import Physics from "../src/physics/physics";
import Player from "../src/players/player";
import Level from "../src/level/level";
import Levels from "../src/level/levels";
import GameMode from "../src/game/gameMode";

const SPAWNS = 200;

class StubGameMode extends GameMode {
    constructor(){ super(null as any); this.damageEnabled = false; }
}

let failures = 0;
Object.keys(Levels).forEach(name => {
    const level = (Levels as any)[name]() as Level;
    const teams = Array.from(level.platforms).filter(p => p.type === "goal").map(p => p.colour);
    let died = 0, afloat = 0, slowest = 0;
    for(let i = 0; i < SPAWNS; i++){
        const physics = new Physics(), mode = new StubGameMode();
        const player = new Player("red", "p", 0, 0);
        player.clientId = "p";
        player.team = teams.length ? teams[i % teams.length] : null;
        player.respawn([], level, true);
        let frame = 0;
        while(frame < 600 && player.alive && player.health > 0 && !player.onSurface){
            physics.calculate([player], level, mode);
            frame++;
        }
        if(player.health === 0) died++;
        else if(!player.onSurface) afloat++;
        slowest = Math.max(slowest, frame);
    }
    if(died || afloat) failures++;
    console.log(`${name.padEnd(12)} pieces ${String(level.platforms.length).padStart(3)}  died ${String(died).padStart(3)}` +
        `  never landed ${String(afloat).padStart(3)}  slowest landing ${slowest} frames${died || afloat ? "   <--" : ""}`);
});
console.log(failures ? `\n${failures} maps lose players at spawn` : "\nEvery spawn lands");
process.exit(failures ? 1 : 0);
