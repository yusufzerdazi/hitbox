import GameMode from './gameMode';
import Levels from '../level/levels';
import { GameRoom } from '../rooms/gameRoom';
import { Room } from "colyseus";
import { HitboxRoomState } from "../rooms/schema/HitboxRoomState";
import EndStatus from '../ranking/endStatus';

// Milliseconds before the water starts to rise under anyone still running away.
const SUDDEN_DEATH = 45 * 1000;

class BattleRoyale extends GameMode {
    title: string;
    subtitle: string;

    constructor(roomRef: Room<HitboxRoomState>){
        super(roomRef);
        this.damageEnabled = true;
        this.roomRef.state.level = this.getLevel();
        this.title = "Battle Royale";
        this.subtitle = "Be the last one standing!";
        this.setModeSpecificPlayers();
    }

    static levels(players: number = 0){
        return players < 10 ? [...super.levels(), Levels.Basic, Levels.Box] : super.levels();
    }

    onTick(){
        var late = this.roomRef.state.serverTime - SUDDEN_DEATH;
        if(late < 0) return;
        var subtitle = "Sudden death! It's rising...";
        if(this.subtitle != subtitle){
            this.subtitle = subtitle;
            this.roomRef.broadcast("gameMode", { title: this.title, subtitle: this.subtitle, round: (this.roomRef as GameRoom).game.roundName() });
        }
        this.raiseWater(late);
    }

    // Slow at first, then faster and faster. `elapsed` is in milliseconds.
    raiseWater(elapsed: number){
        this.roomRef.state.level.waterY -= Math.min(4, 0.9 + elapsed / 40000);
    }

    people(){
        return Array.from(this.roomRef.state.players.values()).filter(p => !p.type);
    }

    // Everyone still in with a chance.
    survivors(){
        return this.people().filter(c => c.alive);
    }

    endCondition() {
        var alivePlayers = this.survivors();
        var alive = alivePlayers.length;
        var people = this.people().length;
        if(alive > 1 || people < 2){
            if(!(people == 1 && alive == 0)){
                return new EndStatus(false);
            }
        }
        if(alive == 1){
            return new EndStatus(true, alivePlayers[0]);
        }
        if(alive == 0){
            return new EndStatus(true);
        }
        return new EndStatus(false);
    }
}

export default BattleRoyale;