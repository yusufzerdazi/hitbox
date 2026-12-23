import Ai from './ai';
import { Body } from './terrain';

// Rising Tide: up. They head for the top as soon as the water moves.
class ClimberAi extends Ai {
    protected aim(){
        this.goal = this.summit = this.wayUp();
    }

    protected rest(b: Body){
        // Stamina is what saves them at the very end.
        return super.rest(b) + b.tired * 0.05;
    }
}

export default ClimberAi;
