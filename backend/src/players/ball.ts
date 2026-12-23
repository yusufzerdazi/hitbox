import Player from './player';
import Constants from '../constants';
import Level, { NOT_LAND } from '../level/level';
import { Round, Squash } from '../physics/rolling';

const DROP = 600;                   // how far up it starts

// The football. Unlike everything else it's round, see physics/rolling.ts.
class Ball extends Player {
    private squash: Squash = null;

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

    get rolling(): Round {
        return { ...Ball.round(this), squash: this.squash };
    }

    follow(r: Round){
        this.x = r.x - r.radius;
        this.y = r.y + r.radius;
        this.xVelocity = r.vx;
        this.yVelocity = r.vy;
        this.angularVelocity = r.spin;
        this.angle = (this.angle || 0) + r.spin;
        this.squash = r.squash;
    }

    respawn(_: Player[], level: Level){
        this.kickOff(level);
    }

    // Dropped onto the lowest ground in the middle that there's room for it on.
    kickOff(level: Level){
        const x = Constants.WIDTH / 2;
        const over = level.platforms.filter(p => !NOT_LAND.includes(p.type) || p.type === "border")
            .filter(p => p.rightX() > x - this.width / 2 && p.leftX() < x + this.width / 2);
        const room = (y: number) => y - Math.max(y - DROP - this.height, ...over.map(p => p.bottomY()).filter(b => b < y));
        const ground = level.groundAt(x).filter(y => y < level.waterY && room(y) > this.height + 50).sort((a, b) => b - a)[0];
        this.reset(x - this.width / 2, ground - room(ground) + this.height + 10);
        this.angularVelocity = this.angle = 0;
        this.squash = null;
    }
}

export default Ball;
