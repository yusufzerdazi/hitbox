import HillAi from '../players/ai/hillAi';
import GameMode from './gameMode';
import Player from '../players/player';
import Square from '../level/square';
import { Room } from 'colyseus';
import { HitboxRoomState } from '../rooms/schema/HitboxRoomState';
import EndStatus from '../ranking/endStatus';

const GOAL = 30;                // points to win
const POINT = 500;              // milliseconds as king for each
const MOVES = 12000;            // milliseconds before the hill goes somewhere else
const WIDTH = 420;
const HEIGHT = 300;

// Whoever gets to the hill first is king, and scores until they're knocked out of
// it. The hill keeps moving.
class KingOfTheHill extends GameMode {
    finished: boolean;
    movesAt: number;
    held: Map<string, number>;
    last: number;
    king: string;

    constructor(roomRef: Room<HitboxRoomState>){
        super(roomRef);
        this.damageEnabled = true;
        this.roomRef.state.level = this.getLevel();
        this.title = "King of the Hill";
        this.subtitle = "Knock the king out! First to " + GOAL;
        // Or the king could just sit there.
        this.crouchProtects = false;
        this.finished = false;
        this.held = new Map();
        this.last = 0;
        this.roomRef.state.players.forEach(p => p.lives = 0);
        this.setModeSpecificPlayers();
        this.moveHill();
    }

    makeAi(colour: string, name: string){
        return new HillAi(colour, name);
    }

    moveHill(){
        var { level, serverTime } = this.roomRef.state;
        var { x, y } = level.openGround(WIDTH);
        // Reaches down a little so it covers sloping ground.
        level.zone = new Square(x - WIDTH / 2, y - HEIGHT, WIDTH, HEIGHT + 90, "zone");
        this.movesAt = (this.last ? serverTime : 0) + MOVES;
    }

    inside(player: Player){
        var { zone } = this.roomRef.state.level;
        var middle = player.x + player.width / 2;
        return middle >= zone.leftX() && middle <= zone.rightX() && player.y >= zone.topY() && player.y <= zone.bottomY();
    }

    onTick(){
        var { serverTime, players, level } = this.roomRef.state;
        var passed = this.last ? serverTime - this.last : 0;
        this.last = serverTime;
        if(serverTime >= this.movesAt) this.moveHill();

        var contenders = Array.from(players.values()).filter(p => !p.type && p.alive && this.inside(p));
        var king = contenders.filter(p => p.clientId == this.king)[0] || contenders[0];
        this.king = king ? king.clientId : null;
        level.zone.colour = king ? king.colour : null;
        if(!king) return;
        var held = (this.held.get(king.clientId) || 0) + passed;
        if(held >= POINT){
            held -= POINT;
            king.lives += 1;
        }
        this.held.set(king.clientId, held);
    }

    endCondition(){
        var players = Array.from(this.roomRef.state.players.values());
        var winner = players.filter(p => p.lives >= GOAL)[0];
        if(!winner) return new EndStatus(false);
        this.finished = true;
        return new EndStatus(true, players.length > 1 ? winner : null);
    }

    onPlayerDeath(player: Player){
        var players = Array.from(this.roomRef.state.players.values());
        var { lives } = player;
        setTimeout(() => {
            if(!this.finished){
                player.respawn(players, this.roomRef.state.level);
                player.lives = lives;
            }
        }, 1000);
    }
}

export default KingOfTheHill;
