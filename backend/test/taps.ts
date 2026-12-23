// Checks that every tap of the jump key does something whenever there's the ground or the
// stamina for it, however the press and the release arrive. Run: npx tsx test/taps.ts
import { GameRoom } from "../src/rooms/gameRoom";
import Player from "../src/players/player";
import Constants from "../src/constants";

const TAPS = 400;
const say = (text: string) => process.stdout.write(text + "\n");
console.log = () => {};

(async () => {
    let failures = 0;
    for(const held of [0, 1, 5]){
        const handlers: { [type: string]: (client: any, request?: any) => void } = {};
        const room: any = Object.create(GameRoom.prototype);
        Object.defineProperty(room, "state", { value: null, writable: true });
        Object.assign(room, {
            clock: { start: () => {}, setInterval: () => {} },
            setState: (s: any) => { room.state = s; }, setPatchRate: () => {}, setSimulationInterval: () => {}, broadcast: () => {},
            setMetadata: () => {}, onMessage: (type: string, run: any) => { handlers[type] = run; }, clients: []
        });
        await room.onCreate({ gameMode: "Tag", map: "Hills" });
        const me = new Player("red", "me", 0, 0);
        me.clientId = me.sessionId = "me";
        const client = { sessionId: "me" };
        const { game, state } = room;
        const only = () => { state.players.clear(); state.players.set("me", me); };
        const tick = () => { only(); game.physics.calculate([me], state.level, game.gameMode); };
        only();
        me.respawn([me], state.level);

        const missed = { ground: 0, air: 0 }, tried = { ground: 0, air: 0 };
        for(let i = 0; i < TAPS; i++){
            for(let t = Math.floor(Math.random() * 90); t > 0; t--) tick();
            if(!me.alive || me.y > 400){ me.respawn([me], state.level); continue; }
            const where = me.onSurface ? "ground" : "air";
            const able = me.onSurface || me.boostCooldown + Constants.BOOSTCOST <= 100;
            handlers.space(client, true);
            let jumped = false;
            for(let t = 0; t < held; t++){ tick(); jumped = jumped || me.yVelocity < -Constants.JUMPSPEED + 2; }
            handlers.space(client, false);
            for(let t = 0; t < 2; t++){ tick(); jumped = jumped || me.yVelocity < -Constants.JUMPSPEED + 2; }
            if(!able) continue;
            tried[where]++;
            if(!jumped) missed[where]++;
        }
        const bad = missed.ground + missed.air;
        if(bad) failures++;
        say(`${bad ? "FAILED" : "ok    "} held ${held} ticks: ${missed.ground} of ${tried.ground} taps missed on the ground, ${missed.air} of ${tried.air} in the air`);
    }
    say(failures ? "\nTaps get lost" : "\nEvery tap counts");
    process.exit(failures ? 1 : 0);
})();
