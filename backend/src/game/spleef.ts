import SpleefAi from '../players/ai/spleefAi';
import Levels from '../level/levels';
import Shape from '../level/shape';
import { Room } from 'colyseus';
import { HitboxRoomState } from '../rooms/schema/HitboxRoomState';
import BattleRoyale from './battleRoyale';
import Player from '../players/player';
import Constants from '../constants';
import EndStatus from '../ranking/endStatus';

class Spleef extends BattleRoyale {
    winner: any;

    constructor(roomRef: Room<HitboxRoomState>){
        super(roomRef);
        this.damageEnabled = false;
        this.title = "Spleef";
    }

    makeAi(colour: string, name: string){
        return new SpleefAi(colour, name);
    }

    static levels(){
        return [Levels.Spleef];
    }

    onLanding(platform: Shape, player: Player) {
        if(player.yVelocity > 1.5 * Constants.TERMINAL){
            platform.durability = 0;
        } else {
            platform.durability -= 10;
        }
    }
}

export default Spleef;