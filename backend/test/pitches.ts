// Every football map should be the same from both ends, kick off cleanly in the middle,
// and be one that computer players can finish a game on.
// Run: npx tsx test/pitches.ts [seconds of play for each] [one map]
import Game from "../src/game";
import Football from "../src/game/football";
import Constants from "../src/constants";
import Physics from "../src/physics/physics";
import Ball from "../src/players/ball";
import Level, { NOT_LAND } from "../src/level/level";
import Slope from "../src/level/slope";
import Player from "../src/players/player";
import { GameRoom } from "../src/rooms/gameRoom";
import { HitboxRoomState } from "../src/rooms/schema/HitboxRoomState";

const SECONDS = Number(process.argv[2]) || 5, ONLY = process.argv[3];
const log = console.log;
let clock = 0, timers: { at: number, run: () => void }[] = [];
(global as any).setTimeout = (run: () => void, wait = 0) => { timers.push({ at: clock + wait, run }); };
let failures = 0;
const fail = (what: string) => { failures++; log("FAIL " + what); };

// Everything as text, as it is and in the mirror.
function outline(level: Level, flip: boolean){
    const x = (at: number) => Math.round((flip ? Constants.WIDTH - at : at) * 10) / 10;
    return level.platforms.map(p => {
        const up = p instanceof Slope && (p.direction === "up-right") !== flip;
        const team = p.type === "goal" ? (p.colour === Constants.TEAM1) !== flip : "";
        return [p.type, x(flip ? p.x + p.width : p.x), Math.round(p.y * 10) / 10, Math.round(p.width * 10) / 10, Math.round(p.height * 10) / 10, p instanceof Slope ? up : "", team].join(" ");
    }).sort();
}

(async () => {
    for(const make of (Football.levels() as (() => Level)[])){
        const level = make();
        if(ONLY && level.name !== ONLY) continue;
        const one = outline(level, false), other = outline(level, true);
        if(one.some((line, i) => line !== other[i])) fail(`${level.name} isn't symmetric: ${one.filter(l => !other.includes(l)).slice(0, 3).join(" | ")}`);

        const ball = new Ball(0, 0), physics = new Physics();
        ball.kickOff(level);
        const started = ball.y, inside = level.platforms.some(p => !NOT_LAND.includes(p.type) &&
            p.rightX() > ball.x && p.leftX() < ball.x + ball.width && p.bottomY() > ball.y - ball.height && p.topY() < ball.y);
        for(let i = 0; i < 1500; i++) physics.calculate([ball], level, { crouchProtects: true } as any);
        if(inside || !ball.alive || !ball.onSurface || Math.abs(ball.x + ball.width / 2 - Constants.WIDTH / 2) > 1)
            fail(`${level.name}: kick off goes wrong (from ${started}, to ${ball.x + ball.width / 2}, ${ball.y})`);

        const room: any = Object.create(GameRoom.prototype);
        Object.defineProperty(room, "state", { value: new HitboxRoomState(), writable: true });
        const goals = { red: 0, blue: 0 }, wins = { red: 0, blue: 0 };
        let falls = 0, lost = 0;
        room.broadcast = (type: string, what: any) => {
            if(type === "event" && what.type === "goal" && what.colour) goals[what.colour === "red" ? "blue" : "red"]++;
            if(type === "event" && what.causeOfDeath === "water") what.killed.name ? falls++ : lost++;
        };
        console.log = () => {};
        room.game = new Game();
        room.game.gameModes = [Football];
        (Football as any).levels = () => [make];
        room.game.initializeGameMode(room);
        room.manageAiPlayers();
        room.game.gameMode.onGameStart();
        const lengths: number[] = [];
        let still = 0, idle = 0, ticks = 0, abandoned = 0;
        for(const end = performance.now() + SECONDS * 1000; performance.now() < end;){
            const mode = room.game.gameMode;
            let length = 0;
            for(; room.game.gameMode === mode && length < 180 * 60; length++){
                clock += 1000 / 60;
                const due = timers.filter(t => t.at <= clock);
                timers = timers.filter(t => t.at > clock);
                due.forEach(t => t.run());
                room.state.serverTime += 1000 / 60;
                if(mode.scores.team1 === 3) wins.red++; else if(mode.scores.team2 === 3) wins.blue++;
                await room.game.gameLoop(room);
                const b: Player = room.state.players.get("ball");
                still = b && Math.hypot(b.xVelocity, b.yVelocity) < 1 ? still + 1 : 0;
                if(still > 300) idle++;
                ticks++;
            }
            if(room.game.gameMode === mode){ abandoned++; await room.game.endGameLogic({ end: true }, room); }
            else lengths.push(length / 60);
        }
        console.log = log;
        lengths.sort((a, b) => a - b);
        const all = goals.red + goals.blue, minutes = ticks / 3600;
        log(`${level.name.padEnd(13)} ${String(lengths.length).padStart(4)} games, middling ${lengths[lengths.length >> 1]?.toFixed(0)}s, longest ${lengths[lengths.length - 1]?.toFixed(0)}s, unfinished ${abandoned}` +
            ` | goals red ${goals.red} blue ${goals.blue} | a minute: ball lost ${(lost / minutes).toFixed(1)}, falls ${(falls / minutes).toFixed(1)} | ball idle ${(100 * idle / ticks).toFixed(1)}%`);
        if(abandoned > lengths.length / 20 || !lengths.length) fail(`${level.name}: too many games never end`);
        // Four standard deviations.
        if(Math.abs(goals.red - goals.blue) > 4 * Math.sqrt(all) + 5) fail(`${level.name}: one end is better than the other`);
    }
    log(failures ? `\n${failures} failed` : "\nEvery pitch is fair");
    process.exit(failures ? 1 : 0);
})();
