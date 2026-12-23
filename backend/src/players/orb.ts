import Player from './player';
import Constants from '../constants';
import Level from '../level/level';
import Shape from '../level/shape';


class Orb extends Player {
    highest: number = 450;      // above the ground: a jump and a bit

    constructor(){
        super("yellow", "", 0, 0, true);
        this.orb = true;
        this.type = "orb";
        this.width = Constants.PLAYERWIDTH;
        this.height = Constants.PLAYERHEIGHT;
        this.clientId = "orb";
    }

    // Always somewhere that can be reached.
    respawn(players: Player[], level: Level){
        for(var tries = 0; tries < 50; tries++){
            var { x, y } = level.openGround(this.width * 2);
            this.reset(x - this.width / 2, y - 30 - Math.random() * this.highest);
            if(!level.platforms.some(p => this.overlaps(p))) return;
        }
    }

    overlaps(p: Shape){
        return !["trunk", "leaves", "backgroundleaves", "goal"].includes(p.type) &&
            this.x + this.width > p.leftX() && this.x < p.rightX() && this.y > p.topY() && this.y - this.height < p.bottomY();
    }
}

export default Orb;