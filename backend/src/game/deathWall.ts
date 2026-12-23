import RunnerAi from '../players/ai/runnerAi';
import GameMode from './gameMode';
import Levels from '../level/levels';
import Constants from '../constants';
import Square from '../level/square';
import Utils from '../utils';
import { Room } from 'colyseus';
import { HitboxRoomState } from '../rooms/schema/HitboxRoomState';
import EndStatus from '../ranking/endStatus';
import Tree from '../level/tree';

class DeathWall extends GameMode {
    jumpDistance: number;
    last: Square;
    maxDistance: number;
    deathWallSpeed: number;
    winner: any;

    constructor(roomRef: Room<HitboxRoomState>){
        super(roomRef);
        this.damageEnabled = false;
        this.roomRef.state.level = this.getLevel();
        this.title = "Death Wall";
        this.subtitle = "Don't touch the wall!";
        this.jumpDistance = 2 * ((2 * Constants.JUMPSPEED) / Constants.VERTICALACCELERATION) * Constants.TERMINAL;
        this.last = this.roomRef.state.level.platforms[0];
        this.roomRef.state.level.deathWallX = - 2000;
        this.deathWallSpeed = 10;
        this.winner = null;
        this.setModeSpecificPlayers();
    }

    makeAi(colour: string, name: string){
        return new RunnerAi(colour, name);
    }

    static levels(){
        return [Levels.DeathWall];
    }

    endCondition(){
        var players = Array.from(this.roomRef.state.players.values());
        var alivePlayers = players.filter(c => c.alive)
        var alive = alivePlayers.length;
        if(alive > 1 || players.length < 2){
            if(!(players.length == 1 && alive == 0)){
                return new EndStatus(false);
            }
        }
        if(alive == 1){
            this.winner = alivePlayers[0];
        }
        if(alive == 0){
            return new EndStatus(true, this.winner);
        }
        return new EndStatus(false);
    }

    // How far a jump and a second one in the air carry a runner who has to come
    // down `climb` higher than they left.
    reach(climb: number){
        var g = Constants.VERTICALACCELERATION, v = Constants.JUMPSPEED;
        var eachJump = (v + Math.sqrt(Math.max(0, v * v - g * climb))) / g;
        return 2 * eachJump * Constants.TERMINAL;
    }

    onGameStart(){
        this.roomRef.state.level.currentDistance = 0;
    }

    onTick(){
        var players = Array.from(this.roomRef.state.players.values());
        var farthestRigthPlatformX = Math.max.apply(Math, this.roomRef.state.level.platforms.map((platform) => platform.rightX()));
        var farthestRightPlayer = Math.max.apply(Math, players.map(c => c.x));
        this.deathWallSpeed = Math.min(Constants.TERMINAL + 1, this.deathWallSpeed * 1.001);
        if(players.length > 0){
            this.roomRef.state.level.deathWallX += this.deathWallSpeed;
        } else {
            this.roomRef.state.level.deathWallX = - 2000;
            this.deathWallSpeed = 10;
        }
        this.roomRef.state.level.currentDistance = Math.max(farthestRightPlayer, this.roomRef.state.level.currentDistance);
        this.roomRef.state.maxDistance = Math.max(this.roomRef.state.level.currentDistance, this.roomRef.state.maxDistance);
        players.forEach(p => {
            if(p.x < this.roomRef.state.level.deathWallX && p.health > 0){
                p.death();
                this.roomRef.broadcast("event", {
                    type: "death",
                    timestamp: Utils.millis(),
                    causeOfDeath: "wall",
                    colour: "orange",
                    killed: {
                        name: p.name,
                        colour: p.colour
                    },
                    location: {
                        x: p.x,
                        y: p.y
                    },
                    method: " was consumed by the wall"
                })
            }
        })
        if(farthestRightPlayer + 4000 < farthestRigthPlatformX){
            return false;
        }

        var newPlatformY = Constants.HEIGHT / 2 - Math.random() * 1000;
        var gap = this.jumpDistance * Math.random() + farthestRigthPlatformX / 50;
        var newPlatformX = this.last.rightX() + Math.min(gap, 0.75 * this.reach(this.last.topY() - newPlatformY));
        var newPlatformWidth = 200 + Math.random() * 1000;
        var newPlatformHeight = 200;

        this.last = new Square(newPlatformX, newPlatformY, newPlatformWidth, newPlatformHeight);
        this.roomRef.state.level.platforms.push(this.last);
        if(Math.random() > 0.75){
            new Tree(newPlatformX + newPlatformWidth / 2, newPlatformY, 400, 400).components.forEach(t => {
                this.roomRef.state.level.platforms.push(t);
            });
        }
        return true;
    }
}

export default DeathWall;