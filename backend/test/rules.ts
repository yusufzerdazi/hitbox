// Checks who has the halo in Tag and the bomb in Time Bomb, whatever the players do.
// Run: npx tsx test/rules.ts
import Game from "../src/game";
import Tag from "../src/game/tag";
import TimeBomb from "../src/game/timeBomb";
import GameMode from "../src/game/gameMode";
import Player from "../src/players/player";
import { GameRoom } from "../src/rooms/gameRoom";
import { HitboxRoomState } from "../src/rooms/schema/HitboxRoomState";

const ROUNDS = 40;

let clock = 0;
let timers: { at: number, run: () => void }[] = [];
(global as any).setTimeout = (run: () => void, wait: number = 0) => { timers.push({ at: clock + wait, run }); };
const pass = (ms: number) => {
    clock += ms;
    const due = timers.filter(t => t.at <= clock);
    timers = timers.filter(t => t.at > clock);
    due.forEach(t => t.run());
};

console.log = () => {};
const say = (text: string) => process.stdout.write(text + "\n");
let failures = 0;
const check = (bad: number, of: number, text: string) => {
    if(bad || !of) failures++;
    say(`${bad || !of ? "FAILED" : "ok    "} ${text} (${of - bad} of ${of})`);
};

// Plays rounds of one mode, calling `each` after every tick.
async function play(mode: typeof GameMode, start: (room: any) => void, each: (room: any, events: any[]) => void, end: (room: any, seconds: number, winner: Player) => void){
    const room: any = Object.create(GameRoom.prototype);
    Object.defineProperty(room, "state", { value: new HitboxRoomState(), writable: true });
    let events: any[] = [], winner: Player = null;
    room.broadcast = (type: string, what: any) => {
        if(type === "event") events.push(what);
        if(type === "winner") winner = what;
    };
    room.game = new Game();
    room.game.gameModes = [mode];
    room.game.initializeGameMode(room);
    room.manageAiPlayers();
    for(let i = 0; i < ROUNDS; i++){
        const playing = room.game.gameMode;
        winner = null;
        start(room);
        let ticks = 0;
        for(; room.game.gameMode === playing && ticks < 180 * 60; ticks++){
            pass(1000 / 60);
            room.state.serverTime += 1000 / 60;
            events = [];
            await room.game.gameLoop(room);
            if(room.game.gameMode === playing) each(room, events);
        }
        end(room, ticks / 60, winner);
    }
}

const people = (room: any): Player[] => Array.from(room.state.players.values() as Player[]).filter(p => !p.type);
const running = (room: any) => room.game.state === "started";

(async () => {
    // ---- Tag
    let loose = 0, ticks = 0, wrong = 0, killed = 0, passedOn = 0, finds = 0, won = 0, longest = 0;
    let dropped: Player = null;
    await play(Tag, room => {
        if(room.state.players.get("halo") && !people(room).some(p => p.it)) loose++;
        dropped = null;
    }, (room, events) => {
        if(!running(room)) return;
        const holders = people(room).filter(p => p.it), halo = room.state.players.get("halo");
        ticks++;
        if(holders.length + (halo ? 1 : 0) !== 1) wrong++;
        if(dropped){
            // Unless someone took it off them as they went.
            const taken = events.some(e => e.type === "halo" && e.from?.name === dropped.name);
            if(!taken && (holders.length || !halo)) passedOn++;
            dropped = null;
        } else if(holders[0] && ticks % 60 === 0){
            // Dead by the next tick.
            dropped = holders[0];
            dropped.death();
            killed++;
        }
    }, (room, seconds, winner) => {
        longest = Math.max(longest, seconds);
        if(winner) won++;
        finds++;
    });
    check(ROUNDS - loose, ROUNDS, "Tag: every round starts with the halo lying loose");
    check(wrong, ticks, "Tag: always exactly one halo, on somebody or lying loose");
    check(passedOn, killed, "Tag: when its holder dies it lies loose, and goes to nobody");
    say(`       ${won} of ${finds} rounds won, longest ${longest.toFixed(0)}s`);

    // ---- Time Bomb
    let kills = 0, lost = 0, blown = 0, strays = 0, falls = 0, back = 0, unfinished = 0, total = 0;
    let victim: Player = null, waiting = 0, fell = new Map<Player, number>(), out = new Set<Player>();
    await play(TimeBomb, () => { victim = null; waiting = 0; fell.clear(); out.clear(); }, (room, events) => {
        if(!running(room)) return;
        const { players } = room.state;
        events.filter(e => e.causeOfDeath === "bomb").forEach(e => {
            blown++;
            out.add(people(room).filter(p => p.name === e.killed.name)[0]);
        });
        // Anyone else who dies is back within a second or so.
        people(room).forEach(p => {
            if(p.alive || out.has(p)){ if(fell.delete(p) && p.alive) back++; return; }
            if(!fell.has(p)){ fell.set(p, 0); falls++; }
            fell.set(p, fell.get(p) + 1);
            if(fell.get(p) > 90) strays++;
        });
        if(victim){
            waiting++;
            const exploded = out.has(victim);
            // Tagged the moment they came back: fair enough.
            if(events.some(e => e.type === "bomb" && e.from.name === victim.name)) { victim = null; return; }
            if(!exploded && people(room).some(p => p.it && p !== victim)) { lost++; victim = null; }
            else if(exploded || (victim.alive && victim.it)) victim = null;
            else if(waiting > 100){ lost++; victim = null; }
        } else if(players.size && Math.random() < 1 / 150){
            const holder = people(room).filter(p => p.it && p.alive)[0];
            if(holder){ holder.death(); victim = holder; waiting = 0; kills++; }
            if(victim){ victim.alive = false; victim.health = 1; room.game.gameMode.onPlayerDeath(victim); }
        }
    }, (room, seconds) => { total += seconds; if(seconds >= 179) unfinished++; });
    check(lost, kills, "Time Bomb: dying never gets rid of the bomb");
    check(strays, falls, "Time Bomb: whoever falls comes back");
    check(unfinished, ROUNDS, "Time Bomb: every round ends");
    say(`       ${blown} blown up, ${falls} fell, ${Math.round(total / ROUNDS)}s a round`);

    say(failures ? `\n${failures} problems` : "\nRules hold");
    process.exit(failures ? 1 : 0);
})();
