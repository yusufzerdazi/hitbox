import BombAi from '../players/ai/bombAi';
import { Room } from 'colyseus';
import { HitboxRoomState } from '../rooms/schema/HitboxRoomState';
import BattleRoyale from './battleRoyale';
import Player from '../players/player';
import Utils from '../utils';

const FIRST_FUSE = 12000;       // milliseconds
const SHORTEST_FUSE = 6000;
const PAUSE = 1200;             // between one bomb and the next
const AWAY = 1000;              // before anyone who fell comes back

// Someone has a bomb. Touch another player to give it to them before it goes off.
// Only the bomb knocks anyone out: whoever falls comes back, bomb and all.
class TimeBomb extends BattleRoyale {
    fuse: number;
    explodesAt: number;
    out: Set<Player>;
    returning: Map<Player, number>;         // when each fallen player is back

    constructor(roomRef: Room<HitboxRoomState>){
        super(roomRef);
        this.title = "Time Bomb";
        this.subtitle = "Pass it on before it blows!";
        this.damageEnabled = false;
        // Or everyone would sit tight.
        this.crouchProtects = false;
        this.fuse = FIRST_FUSE;
        this.explodesAt = null;
        this.out = new Set();
        this.returning = new Map();
        this.roomRef.state.players.forEach(p => p.it = false);
    }

    makeAi(colour: string, name: string){
        return new BombAi(colour, name);
    }

    players(){
        return Array.from(this.roomRef.state.players.values()).filter(p => !p.type);
    }

    survivors(){
        return this.players().filter(p => !this.out.has(p));
    }

    onCollision(player1: Player, player2: Player){
        var from = player1.it ? player1 : player2.it ? player2 : null;
        if(!from) return;
        var to = from == player1 ? player2 : player1;
        from.it = false;
        to.it = true;
        // Long enough to get away.
        to.invincibility = 1000;
        this.roomRef.broadcast("event", {
            type: "bomb",
            from: { name: from.name, colour: from.colour },
            to: { name: to.name, colour: to.colour }
        });
    }

    onTick(){
        var now = this.roomRef.state.serverTime;
        this.bringBack(now);
        var alive = this.survivors().filter(p => p.alive && p.health > 0);
        // Falling doesn't get rid of it, nor stop the clock.
        var holder = this.survivors().filter(p => p.it)[0];

        if(this.explodesAt === null){
            this.explodesAt = now + this.fuse;
        } else if(now >= this.explodesAt){
            if(holder) this.explode(holder);
            this.fuse = Math.max(SHORTEST_FUSE, this.fuse - 1500);
            this.explodesAt = now + PAUSE + this.fuse;
        }
        // After a bomb, or when whoever had it left.
        else if(!holder && alive.length > 0 && now >= this.explodesAt - this.fuse){
            alive[Math.floor(Math.random() * alive.length)].it = true;
        }
        this.roomRef.broadcast("gameCountdown", Math.floor(Math.min(this.fuse, this.explodesAt - now) * 3 / 50));
    }

    bringBack(now: number){
        this.returning.forEach((when, player) => {
            if(now < when) return;
            this.returning.delete(player);
            var { it } = player;
            player.respawn(this.players(), this.roomRef.state.level);
            player.it = it;
        });
    }

    explode(player: Player){
        player.it = false;
        this.out.add(player);
        this.returning.delete(player);
        player.death();
        this.roomRef.broadcast("event", {
            type: "death",
            timestamp: Utils.millis(),
            causeOfDeath: "bomb",
            killed: { name: player.name, colour: player.colour },
            location: { x: player.x, y: player.y },
            method: " blew up"
        });
    }

    onPlayerDeath(player: Player){
        if(!this.out.has(player)) this.returning.set(player, this.roomRef.state.serverTime + AWAY);
    }
}

export default TimeBomb;
