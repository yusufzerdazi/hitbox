import ClimberAi from '../players/ai/climberAi';
import Levels from '../level/levels';
import { Room } from 'colyseus';
import { HitboxRoomState } from '../rooms/schema/HitboxRoomState';
import BattleRoyale from './battleRoyale';

const HEAD_START = 4000;        // milliseconds

// Battle royale with the water coming up from the start: keep climbing.
class RisingTide extends BattleRoyale {
    constructor(roomRef: Room<HitboxRoomState>){
        super(roomRef);
        this.title = "Rising Tide";
        this.subtitle = "Keep above it!";
        // Shoving people off is fine; it's the climb that should decide it.
        this.damageEnabled = false;
    }

    makeAi(colour: string, name: string){
        return new ClimberAi(colour, name);
    }

    static levels(){
        return [
            Levels.Spire, Levels.Maze, Levels.SkyIslands, Levels.Summit, Levels.Volcano, Levels.Towers, Levels.Colosseum,
            Levels.Space, Levels.Icebergs, Levels.Canyon
        ];
    }

    onTick(){
        var elapsed = this.roomRef.state.serverTime - HEAD_START;
        if(elapsed > 0) this.raiseWater(elapsed);
    }
}

export default RisingTide;
