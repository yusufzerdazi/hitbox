import SpleefAi from '../players/ai/spleefAi';
import Levels from '../level/levels';
import Shape from '../level/shape';
import { Room } from 'colyseus';
import { HitboxRoomState } from '../rooms/schema/HitboxRoomState';
import BattleRoyale from './battleRoyale';
import Player from '../players/player';
import Constants from '../constants';
import Breaker from '../players/breaker';

// What a tick on a platform takes out of it, from 100.
const WEAR = 10;
const BRICK_WEAR = 17;

class Spleef extends BattleRoyale {
    ball: Breaker;          // only where there are bricks for it

    constructor(roomRef: Room<HitboxRoomState>){
        super(roomRef);
        this.damageEnabled = false;
        this.title = "Spleef";
    }

    makeAi(colour: string, name: string){
        return new SpleefAi(colour, name);
    }

    static levels(){
        return [Levels.Spleef, Levels.Breakout];
    }

    setModeSpecificPlayers(){
        super.setModeSpecificPlayers();
        var { level, players } = this.roomRef.state;
        if(!level.platforms.some(p => p.type == "brick")) return;
        this.subtitle = "Stay on the bricks and mind the ball!";
        this.ball = new Breaker(Constants.WIDTH / 2, level.waterY - 60);
        players.set(this.ball.clientId, this.ball);
    }

    onTick(){
        super.onTick();
        if(!this.ball) return;
        var { hit } = this.ball.advance(this.roomRef.state.level, this.people());
        hit.forEach(p => this.roomRef.broadcast("collision", {
            type: "player",
            speed: this.ball.speed(),
            location: { x: p.x + p.width / 2, y: p.y - p.height / 2 }
        }));
    }

    onLanding(platform: Shape, player: Player) {
        if(player.yVelocity > 1.5 * Constants.TERMINAL){
            platform.durability = 0;
        } else {
            platform.durability -= platform.type == "brick" ? BRICK_WEAR : WEAR;
        }
    }
}

export default Spleef;