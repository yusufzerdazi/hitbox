import RaceAi from '../players/ai/raceAi';
import GameMode from './gameMode';
import Levels from '../level/levels';
import Player from '../players/player';
import Square from '../level/square';
import Constants from '../constants';
import { Room } from 'colyseus';
import { HitboxRoomState } from '../rooms/schema/HitboxRoomState';
import EndStatus from '../ranking/endStatus';

const LONGEST = 2 * 60 * 1000;      // milliseconds before whoever is ahead wins

// First through every gate, in order, on every lap. A player's lives are the number
// they've been through; falling in puts them back at the last one.
class Race extends GameMode {
    winner: Player;

    constructor(roomRef: Room<HitboxRoomState>){
        super(roomRef);
        this.damageEnabled = false;
        this.roomRef.state.level = this.getLevel();
        this.title = "Race";
        this.subtitle = "First to the finish!";
        this.winner = null;
        this.roomRef.state.players.forEach(p => p.lives = 0);
        this.setModeSpecificPlayers();
    }

    makeAi(colour: string, name: string){
        return new RaceAi(colour, name);
    }

    static levels(){
        return [Levels.Speedway, Levels.Downhill, Levels.LavaRun, Levels.Moonshot, Levels.Switchback];
    }

    private racers(){
        return Array.from(this.roomRef.state.players.values()).filter(p => !p.type);
    }

    // Side by side on the start line, in any order.
    onGameStart(){
        var { spawnArea } = this.roomRef.state.level;
        var racers = this.racers().sort(() => Math.random() - 0.5);
        var apart = Math.min(80, (spawnArea.width - Constants.PLAYERWIDTH) / racers.length);
        racers.forEach((p, i) => p.reset(spawnArea.leftX() + i * apart, spawnArea.bottomY()));
        super.onGameStart();
    }

    onTick(){
        var { level, serverTime } = this.roomRef.state;
        this.racers().filter(p => p.alive && p.health > 0).forEach(p => {
            if(level.through(p, p.lives)) p.lives += 1;
            if(p.lives >= level.course && !this.winner) this.winner = p;
        });
        if(!this.winner && serverTime > LONGEST) this.winner = this.leader();
    }

    // The most gates, then the nearest to the next.
    leader(){
        var { level } = this.roomRef.state;
        var toGo = (p: Player) => Math.abs(level.gate(p.lives).x - p.x);
        return this.racers().sort((a, b) => b.lives - a.lives || toGo(a) - toGo(b))[0];
    }

    endCondition(){
        if(!this.winner) return new EndStatus(false);
        return new EndStatus(true, this.racers().length > 1 ? this.winner : null);
    }

    onPlayerDeath(player: Player){
        var { lives } = player;
        var { level } = this.roomRef.state;
        setTimeout(() => {
            if(this.winner) return;
            var area: Square = null;
            if(lives > 0){
                var last = level.gate(lives - 1);
                area = new Square(last.x + last.width / 2 - 250, last.bottomY() - 420, 500, 380);
            }
            player.respawn(Array.from(this.roomRef.state.players.values()), level, false, area);
            player.lives = lives;
        }, 1000);
    }
}

export default Race;
