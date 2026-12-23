// Checks ?cycle: that it covers every mode on every map, and that computer players
// alone get through each round. Run: npx tsx test/cycle.ts
import Game from "../src/game";
import Cycle from "../src/game/cycle";
import { GameRoom } from "../src/rooms/gameRoom";
import { HitboxRoomState } from "../src/rooms/schema/HitboxRoomState";

const PATIENCE = 2 * 60 + 5;        // seconds of play before a round counts as stuck

// Respawns wait on timers, which have to keep up with the simulated clock.
let clock = 0;
let timers: { at: number, run: () => void }[] = [];
(global as any).setTimeout = (run: () => void, wait: number = 0) => { timers.push({ at: clock + wait, run }); };
const pass = (ms: number) => {
    clock += ms;
    const due = timers.filter(t => t.at <= clock);
    timers = timers.filter(t => t.at > clock);
    due.forEach(t => t.run());
};

console.log = () => {};         // the room logs every change of players
const say = (text: string) => process.stdout.write(text + "\n");

const every = new Set<string>();
new Game().gameModes.forEach(mode => mode.levels().forEach(l => every.add(mode.name + " " + l.name)));

let failures = 0;
const check = (ok: boolean, text: string) => { if(!ok) failures++; say((ok ? "ok    " : "FAILED ") + text); };

const { rounds } = new Cycle(new Game().gameModes);
const names = rounds.map(r => r.mode.name + " " + r.map);
check(names.length === every.size && new Set(names).size === every.size, `${names.length} rounds cover all ${every.size} pairings once`);
const modes = new Set(rounds.map(r => r.mode.name)), maps = new Set(rounds.map(r => r.map));
const until = (all: number, of: (i: number) => string) => {
    const seen = new Set<string>();
    return rounds.findIndex((_, i) => seen.add(of(i)).size === all) + 1;
};
say(`      all ${modes.size} modes seen by round ${until(modes.size, i => rounds[i].mode.name)}, all ${maps.size} maps by round ${until(maps.size, i => rounds[i].map)}`);
check(rounds.every((r, i) => !i || r.map !== rounds[i - 1].map), "no map twice in a row");
const wrapped = new Cycle(new Game().gameModes, undefined, rounds.length);
wrapped.next();
check(wrapped.next().map === rounds[0].map && wrapped.number === 1, "starts over after the last round");
check(new Cycle(new Game().gameModes, "hills").rounds.every(r => r.map === "Hills"), "?map= keeps to one map");

// Just enough of a room to run games in.
(async () => {
    const room: any = Object.create(GameRoom.prototype);
    Object.defineProperty(room, "state", { value: new HitboxRoomState(), writable: true });
    room.broadcast = () => {};
    room.game = new Game();
    room.game.cycle = new Cycle(room.game.gameModes);
    room.game.initializeGameMode(room);
    room.manageAiPlayers();
    for(let i = 0; i < rounds.length; i++){
        const { mode, map } = rounds[i];
        const playing = room.game.gameMode;
        const right = playing instanceof mode && playing.constructor === mode && room.state.map === map;
        let ticks = 0;
        while(room.game.gameMode === playing && ticks < PATIENCE * 60){
            pass(1000 / 60);
            room.state.serverTime += 1000 / 60;
            await room.game.gameLoop(room);
            ticks++;
        }
        const stuck = room.game.gameMode === playing;
        if(stuck) await room.game.endGameLogic({ end: true }, room);
        if(!right || stuck) failures++;
        say(`${String(i + 1).padStart(3)} ${mode.name.padEnd(16)} ${map.padEnd(12)} ${right ? "" : "WRONG ROUND "}${stuck ? "still going after " : ""}${Math.round(ticks / 60)}s`);
    }
    say(failures ? `\n${failures} problems` : "\nCycle works");
    process.exit(failures ? 1 : 0);
})();
