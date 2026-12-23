import HaloAi from '../players/ai/haloAi';
import GameMode from './gameMode';
import { Room } from 'colyseus';
import { HitboxRoomState } from '../rooms/schema/HitboxRoomState';
import { GameRoom } from '../rooms/gameRoom';
import Player from '../players/player';
import Halo from '../players/halo';
import EndStatus from '../ranking/endStatus';

const LENGTH = 15 * 1000;       // milliseconds
const OVERTIME = 10 * 1000;     // for someone to grab a halo that's loose at the end

// Have the halo when time runs out. It starts out lying somewhere in the level, and
// goes back to lying somewhere whenever its holder dies.
class Tag extends GameMode {
    finished: boolean;
    gameLength: number;

    constructor(roomRef: Room<HitboxRoomState>){
        super(roomRef);
        this.damageEnabled = false;
        this.roomRef.state.level = this.getLevel();
        this.gameLength = LENGTH;
        this.title = "Tag";
        this.subtitle = "Keep the halo!";
        this.finished = false;
        this.setModeSpecificPlayers();
        this.roomRef.state.players.forEach(p => p.it = false);
        this.placeHalo();
    }

    makeAi(colour: string, name: string){
        return new HaloAi(colour, name);
    }

    players(){
        return Array.from(this.roomRef.state.players.values()).filter(p => !p.type);
    }

    placeHalo(){
        var halo = new Halo();
        halo.respawn(this.players(), this.roomRef.state.level);
        this.roomRef.state.players.set(halo.clientId, halo);
    }

    endCondition(){
        var late = this.roomRef.state.serverTime - this.gameLength;
        if(late <= 0) return new EndStatus(false);
        var players = this.players();
        var winner = players.filter(p => p.it)[0];
        if(!winner && late < OVERTIME) return new EndStatus(false);
        this.finished = true;
        return new EndStatus(true, players.length > 1 && winner ? winner : null);
    }

    onCollision(player1: Player, player2: Player){
        var halo = player1.type == "halo" ? player1 : player2.type == "halo" ? player2 : null;
        if(halo){
            // Two can reach it at once; the first gets it.
            if(this.roomRef.state.players.get(halo.clientId) != halo) return;
            this.roomRef.state.players.delete(halo.clientId);
            this.give(halo == player1 ? player2 : player1);
        }
        else if(player1.it) this.give(player2, player1);
        else if(player2.it) this.give(player1, player2);
    }

    give(to: Player, from: Player = null){
        if(from) from.it = false;
        to.it = true;
        to.invincibility = 1000;
        this.roomRef.broadcast("event", {
            type: "halo",
            from: from && { name: from.name, colour: from.colour },
            to: { name: to.name, colour: to.colour }
        });
    }

    onPlayerDeath(player: Player){
        if(player.it){
            player.it = false;
            this.placeHalo();
        }
        setTimeout(() => {
            if(!this.finished) player.respawn(this.players(), this.roomRef.state.level);
        }, 1000);
    }

    onTick(){
        var halo = this.roomRef.state.players.get("halo");
        if(halo){
            halo.xVelocity = 0;
            halo.yVelocity = 0;
        }
        // Its holder left.
        else if(!this.players().some(p => p.it)) this.placeHalo();

        var left = this.gameLength - this.roomRef.state.serverTime;
        var subtitle = "Next to grab it wins!";
        if(left < 0 && this.subtitle != subtitle){
            this.subtitle = subtitle;
            this.roomRef.broadcast("gameMode", { title: this.title, subtitle, round: (this.roomRef as GameRoom).game.roundName() });
        }
        this.roomRef.broadcast("gameCountdown", Math.floor(Math.max(0, left) * 3 / 50));
    }
}

export default Tag;
