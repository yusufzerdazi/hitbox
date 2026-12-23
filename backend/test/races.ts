// Every course should be finishable, in a sensible time. Computer players race each
// other round each of them. Run: npx tsx test/races.ts [map] [-v]
import Game from "../src/game";
import { GameRoom } from "../src/rooms/gameRoom";
import { HitboxRoomState } from "../src/rooms/schema/HitboxRoomState";
import Race from "../src/game/race";

const only = process.argv[2] && !process.argv[2].startsWith("-") ? process.argv[2].toLowerCase() : null;
const verbose = process.argv.includes("-v");
const ROUNDS = 8;
const log = console.log;
console.log = () => {};

let clock = 0, timers: { at: number, run: () => void }[] = [];
(global as any).setTimeout = (run: () => void, wait = 0) => { timers.push({ at: clock + wait, run }); };

(async () => {
    let failures = 0;
    for(const { name } of Race.levels()){
        if(only && name.toLowerCase() !== only) continue;
        const times: number[] = [], behind: number[] = [], fell = new Map<string, number>();
        for(let i = 0; i < ROUNDS; i++){
            timers = [];
            const room: any = Object.create(GameRoom.prototype);
            Object.defineProperty(room, "state", { value: new HitboxRoomState(), writable: true });
            room.broadcast = (type: string, event: any) => {
                if(type !== "event" || event.type !== "death") return;
                const at = `${Math.round(event.location.x / 500) * 500}`;
                fell.set(at, (fell.get(at) || 0) + 1);
            };
            room.state.map = name;
            room.game = new Game();
            room.game.gameModes = [Race];
            room.game.initializeGameMode(room);
            room.manageAiPlayers();
            room.game.gameMode.onGameStart();
            const mode = room.game.gameMode, { level } = room.state;
            let ticks = 0;
            while(!mode.winner && ticks < 125 * 60){
                clock += 1000 / 60;
                const due = timers.filter(t => t.at <= clock);
                timers = timers.filter(t => t.at > clock);
                due.forEach(t => t.run());
                room.state.serverTime += 1000 / 60;
                const racers = Array.from(room.state.players.values()) as any[];
                await room.game.gameLoop(room);
                if(verbose && i === 0 && ticks % 120 === 0) log(ticks, racers.map(p => `${p.lives}:${Math.round(p.x)},${Math.round(p.y)}`).join("  "));
                if(mode.winner) behind.push(...racers.map(p => level.course - p.lives));
                ticks++;
            }
            times.push(ticks / 60);
        }
        times.sort((a, b) => a - b);
        const slow = times.filter(t => t > 90).length;
        if(slow) failures++;
        const falls = Array.from(fell.entries()).sort((a, b) => b[1] - a[1]);
        log(`${name.padEnd(11)} won in ${times[0].toFixed(0)}-${times[times.length - 1].toFixed(0)}s, usually ${times[times.length >> 1].toFixed(0)}s  falls ${(falls.reduce((n, f) => n + f[1], 0) / ROUNDS).toFixed(1)} a race, mostly at ${falls.slice(0, 4).map(f => `${f[0]} (${f[1]})`).join(" ")}  ${slow ? "  <-- too slow" : ""}`);
    }
    log(failures ? `\n${failures} courses are too hard` : "\nEvery course can be raced");
    process.exit(failures ? 1 : 0);
})();
