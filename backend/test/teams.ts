// Everyone should start a team game at their own end, on teams of the same size.
// Plays from one round into the next, with people and computer players.
// Run: npx tsx test/teams.ts
import Game from "../src/game";
import Player from "../src/players/player";
import { GameRoom } from "../src/rooms/gameRoom";
import { HitboxRoomState } from "../src/rooms/schema/HitboxRoomState";

const log = console.log;
console.log = () => {};
let failures = 0, rounds = 0;

(async () => {
    for(const people of [0, 1, 2, 3, 6]) for(let game = 0; game < 12; game++){
        const room: any = Object.create(GameRoom.prototype);
        Object.defineProperty(room, "state", { value: new HitboxRoomState(), writable: true });
        room.broadcast = () => {};
        room.game = new Game();
        room.game.initializeGameMode(room);
        for(let i = 0; i < people; i++){
            const p = new Player("green", "person" + i, null, null).assign({ clientId: "p" + i, sessionId: "p" + i });
            room.state.players.set("p" + i, p);
            room.game.gameMode.onPlayerJoin();
            p.respawn(Array.from(room.state.players.values()), room.state.level, room.game.gameMode.teamBased);
        }
        room.manageAiPlayers();
        for(let round = 0; round < 25; round++){
            const { gameMode } = room.game, { level } = room.state;
            const players = (Array.from(room.state.players.values()) as Player[]).filter(p => !p.type);
            if(gameMode.teamBased){
                rounds++;
                const lost = players.filter(p => {
                    const home = level.platforms.filter((g: any) => g.type === "goal" && g.colour === p.team)[0];
                    return !home || p.x < home.leftX() || p.x + p.width > home.rightX() + 1;
                });
                const red = players.filter(p => p.team === "red").length;
                if(lost.length || Math.abs(players.length - 2 * red) > 1){
                    failures++;
                    if(failures < 8) log(`${gameMode.title} on ${level.name}, ${people} people: ${lost.length} of ${players.length} away from home, ${red} red`);
                }
            } else if(players.some(p => p.team)){
                failures++;
                log(`${gameMode.title}: still on teams`);
            }
            await room.game.endGameLogic({ end: true }, room);
        }
    }
    log(failures ? `\n${failures} of ${rounds} team games started badly` : `\nAll ${rounds} team games started at home`);
    process.exit(failures ? 1 : 0);
})();
