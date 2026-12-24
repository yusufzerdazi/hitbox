import Player from './player';
import Constants from '../constants';
import Level from '../level/level';
import Shape from '../level/shape';

const SIZE = 90;
const SLOWEST = 19, FASTEST = 36;       // pixels a tick
const WARMUP = 30 * 60;                 // ticks to get up to full speed
const STEEP = 0.45;                     // least share of its speed that goes up or down
const BAT = 26;                         // how far it sticks out of the water
const KNOCK = 1.4;                      // how much harder than its own speed it knocks people

// The ball in Breakout. It goes in straight lines, bounces off everything, and takes
// out any brick it touches. It isn't part of the physics: call `advance` every tick.
class Breaker extends Player {
    private ticks: number = 0;
    private hits = new Map<string, number>();       // when each player was last hit

    constructor(x: number, y: number){
        super("white", "", x - SIZE / 2, y, true);
        this.type = "breaker";
        this.width = this.height = SIZE;
        this.clientId = "breaker";
        this.aim(Math.random() - 0.5, -1);
    }

    private get pace(){
        return SLOWEST + (FASTEST - SLOWEST) * Math.min(1, this.ticks / WARMUP);
    }

    // Keeps to its pace, and never so flat that it takes for ever to get anywhere.
    private aim(x: number, y: number){
        const length = Math.hypot(x, y) || 1;
        const up = Math.sign(y || -1) * Math.max(STEEP, Math.abs(y) / length);
        this.xVelocity = Math.sign(x || 1) * Math.sqrt(Math.max(0, 1 - up * up)) * this.pace;
        this.yVelocity = up * this.pace;
    }

    private touches(s: { leftX(): number, rightX(): number, topY(): number, bottomY(): number }){
        return this.x < s.rightX() && this.x + SIZE > s.leftX() && this.y > s.topY() && this.y - SIZE < s.bottomY();
    }

    // Returns the bricks it broke and the players it hit.
    advance(level: Level, players: Player[]): { broken: Shape[], hit: Player[] } {
        this.ticks++;
        this.aim(this.xVelocity, this.yVelocity);
        const broken: Shape[] = [];
        // One way at a time, so it's clear which side of something it ran into.
        this.x += this.xVelocity;
        const beside = level.platforms.filter(p => p.durability > 0 && this.touches(p));
        if(beside.length){
            this.x -= this.xVelocity;
            this.xVelocity *= -1;
        }
        this.y += this.yVelocity;
        const across = level.platforms.filter(p => p.durability > 0 && this.touches(p));
        if(across.length){
            this.y -= this.yVelocity;
            this.yVelocity *= -1;
        }
        // The bat, which always gets there. It sends the ball off at any angle.
        if(this.y > level.waterY - BAT && this.yVelocity > 0){
            this.y = level.waterY - BAT;
            this.aim(2.4 * (Math.random() - 0.5), -1);
        }
        beside.concat(across).filter(p => p.type === "brick" && p.durability > 0).forEach(p => {
            p.durability = 0;
            broken.push(p);
        });
        const hit = players.filter(p => {
            if(p.type || !p.alive || p.health <= 0 || this.ticks - (this.hits.get(p.clientId) || -100) < 20) return false;
            return p.x < this.x + SIZE && p.x + p.width > this.x && p.y > this.y - SIZE && p.y - p.height < this.y;
        });
        hit.forEach(p => {
            this.hits.set(p.clientId, this.ticks);
            p.xVelocity = KNOCK * this.xVelocity;
            p.yVelocity = Math.min(KNOCK * this.yVelocity, -Constants.JUMPSPEED / 2);
            p.onSurface = false;
            p.ledge = 0;
        });
        return { broken, hit };
    }

    move(){}
}

export default Breaker;
