// Checks what follows what when modes and maps are picked by themselves: random, but
// leaning towards what hasn't been seen for a while. Run: npx tsx test/variety.ts
import Game from "../src/game";
import { GameRoom } from "../src/rooms/gameRoom";
import { HitboxRoomState } from "../src/rooms/schema/HitboxRoomState";

const ROUNDS = 6000;
const say = (text: string) => process.stdout.write(text + "\n");
console.log = () => {};
let failures = 0;
const check = (ok: boolean, text: string) => { if(!ok) failures++; say((ok ? "ok     " : "FAILED ") + text); };

const roomFor = (map?: string) => {
    const room: any = Object.create(GameRoom.prototype);
    Object.defineProperty(room, "state", { value: new HitboxRoomState(), writable: true });
    room.broadcast = () => {};
    room.state.map = map;
    room.game = new Game();
    return room;
};
// The mode and map of so many rounds in a row, through the real end of a round.
async function play(room: any, rounds: number){
    const seen: { mode: string, map: string, choices: number }[] = [];
    room.game.initializeGameMode(room);
    for(let i = 0; i < rounds; i++){
        const mode = room.game.gameMode;
        seen.push({ mode: mode.constructor.name, map: room.state.level.name, choices: mode.possibleLevels.length });
        await room.game.endGameLogic({ end: true }, room);
    }
    return seen;
}
// How many rounds pass before each thing comes round again.
const gaps = (names: string[]) => {
    const last = new Map<string, number>(), all: number[] = [];
    names.forEach((n, i) => { if(last.has(n)) all.push(i - last.get(n)); last.set(n, i); });
    return all.sort((a, b) => a - b);
};

(async () => {
    const seen = await play(roomFor(), ROUNDS);
    const modes = seen.map(s => s.mode), maps = seen.map(s => s.map);
    const count = new Map<string, number>();
    modes.forEach(m => count.set(m, (count.get(m) || 0) + 1));
    const share = Array.from(count.values()).map(n => n / ROUNDS * 100);
    check(count.size === new Game().gameModes.length && Math.min(...share) > 8 && Math.max(...share) < 12,
        `all ${count.size} modes come up equally often (${Math.min(...share).toFixed(1)}% to ${Math.max(...share).toFixed(1)}%)`);
    check(modes.every((m, i) => !i || m !== modes[i - 1]), "never the same mode twice running");
    check(seen.every((s, i) => !i || s.choices === 1 || s.map !== maps[i - 1]), "never the same map twice running, where there's a choice");
    const m = gaps(modes);
    const longest = m[m.length - 1], usual = m[Math.floor(m.length * 0.95)];
    check(usual <= 1.8 * count.size, `a mode is back within ${usual} rounds 95 times in 100, and ${longest} at the most`);
    check(new Set(m.slice(0, Math.floor(m.length * 0.9))).size > 5, "still unpredictable: the wait varies");
    const wide = seen.filter(s => s.choices > 5).map(s => s.map), w = gaps(wide);
    say(`       a map comes back after ${w[Math.floor(w.length / 2)]} rounds with a choice of maps, typically; soonest ${w[0]}`);

    const fixed = await play(roomFor("hills"), 200);
    check(fixed.filter(s => s.choices > 5 && !["RisingTide", "Football"].includes(s.mode)).every(s => s.map === "Hills"), "?map= still keeps to one map");
    const one = roomFor();
    one.game.gameModes = one.game.gameModes.slice(4, 5);
    const only = await play(one, 200);
    check(only.every(s => s.mode === only[0].mode) && new Set(only.map(s => s.map)).size >= 20, "?gameMode= still keeps to one mode, on every map");
    say(failures ? `\n${failures} problems` : "\nPlenty of variety");
    process.exit(failures ? 1 : 0);
})();
