import Player from './player';
import Constants from '../constants';
import Level from '../level/level';
import { Round } from '../physics/rolling';

// The football. Unlike everything else it's round, see physics/rolling.ts.
class Ball extends Player {
    constructor(x: number, y: number){
        super("red", "", x, y, true);
        this.type = "ball";
        this.width = Constants.BALLWIDTH;
        this.height = Constants.BALLWIDTH;
        this.angularVelocity = 0;
        this.angle = 0;
        this.clientId = "ball";
    }

    static round(p: Player): Round {
        const radius = p.width / 2;
        return { x: p.x + radius, y: p.y - radius, vx: p.xVelocity, vy: p.yVelocity, spin: p.angularVelocity || 0, radius };
    }

    follow(r: Round){
        this.x = r.x - r.radius;
        this.y = r.y + r.radius;
        this.xVelocity = r.vx;
        this.yVelocity = r.vy;
        this.angularVelocity = r.spin;
        this.angle = (this.angle || 0) + r.spin;
    }

    respawn(clients: Player[], level: Level){
        super.respawn(clients, level);
        this.x = (Constants.WIDTH - this.width) / 2;
        this.angularVelocity = 0;
    }
}

export default Ball;
