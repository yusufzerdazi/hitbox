// Several people playing on one device: each is moved by their own controller, and they come
// and go without disturbing the rest. Run: npx tsx test/guests.ts
import { GameRoom } from "../src/rooms/gameRoom";
import Ranking from "../src/ranking/ranking";
import Constants from "../src/constants";

const say = (text: string) => process.stdout.write(text + "\n");
console.log = () => {};
let failures = 0;
const check = (what: string, passed: boolean) => {
    if(!passed) failures++;
    say(`${passed ? "ok    " : "FAILED"} ${what}`);
};

(async () => {
    const handlers: { [type: string]: (client: any, request?: any) => void } = {};
    const room: any = Object.create(GameRoom.prototype);
    Object.defineProperty(room, "state", { value: null, writable: true });
    Object.assign(room, {
        clock: { start: () => {}, setInterval: () => {} },
        setState: (s: any) => { room.state = s; }, setPatchRate: () => {}, setSimulationInterval: () => {}, broadcast: () => {},
        setMetadata: () => {}, onMessage: (type: string, run: any) => { handlers[type] = run; }, clients: []
    });
    await room.onCreate({ gameMode: "Football" });
    const { players } = room.state;
    const people = () => Array.from(players.keys()).filter(key => !players.get(key).ai && !players.get(key).type).join(" ");
    const ais = () => Array.from(players.values()).filter((p: any) => p.ai && !p.type).length;
    const a: any = { id: "a", sessionId: "a" }, b: any = { id: "b", sessionId: "b" };
    // What 'play' does, without telling anybody outside about it.
    const play = (client: any, name: string) => {
        const Player = require("../src/players/player").default;
        room.addPlayer(client.sessionId, new Player("red", name, null, null).assign({ clientId: client.id, sessionId: client.sessionId }));
        room.manageAiPlayers();
    };

    handlers.addGuest(a, 1);
    check("no guests before anybody's playing", people() === "");
    play(a, "Ann");
    check("one person gets computers to play with", ais() === 3);
    handlers.addGuest(a, 1);
    handlers.addGuest(a, 2);
    check("guests join", people() === "a a:1 a:2");
    check("and count as people", ais() === 0);
    check("each under a name of their own", players.get("a:1").name === "Ann (2)" && players.get("a:2").name === "Ann (3)");
    check("on a team", ["red", "blue"].includes(players.get("a:1").team));
    check("in a round that isn't ranked", Ranking.isUnranked(room));

    for(const seat of [0, -1, 1.5, "1", null, undefined, {}, Constants.MAXGUESTS + 1]) handlers.addGuest(a, seat);
    check("no seats that don't exist", people() === "a a:1 a:2");
    const first = players.get("a:1");
    handlers.addGuest(a, 1);
    check("nobody's seat is taken over", players.get("a:1") === first);

    handlers.right(a, { seat: 1, value: 0.5 });
    handlers.left(a, true);
    handlers.space(a, { seat: 2, value: true });
    const held = (key: string) => { const p = players.get(key); return `${p.left} ${p.right} ${!!p.space} ${p.tapped > 0}`; };
    check("controls only reach whose they are", held("a") === "true false false false" && held("a:1") === "false 0.5 false false" && held("a:2") === "false false true true");
    handlers.space(a, { seat: 2, value: false });
    check("a tap isn't lost when it's let go of", held("a:2") === "false false false true");
    for(const type of ["left", "right", "space", "down", "boostLeft", "boostRight"]) for(const request of [null, undefined, {}, { seat: 9, value: true }, { seat: 0, value: true }, { seat: "1", value: true }, []]) handlers[type](b, request);
    check("nonsense from somebody who isn't playing is ignored", people() === "a a:1 a:2");

    play(b, "Bob");
    handlers.addGuest(b, 1);
    handlers.nameChange(a, "Amy");
    check("a new name is passed on to their guests only", ["a", "a:1", "a:2", "b", "b:1"].map(key => players.get(key).name).join() === "Amy,Amy (2),Amy (3),Bob,Bob (2)");
    handlers.removeGuest(a, 1);
    handlers.removeGuest(a, 0);
    check("a guest can leave by themself, and the rest stay", people().split(" ").sort().join() === "a,a:2,b,b:1");
    await room.onLeave(a, true);
    check("everyone on a device goes with it", people() === "b b:1");
    handlers.quit(b);
    check("or when they quit", people() === "" && ais() === 4);

    say(failures ? `\n${failures} failed` : "\nGuests come and go as they should");
    process.exit(failures ? 1 : 0);
})();
