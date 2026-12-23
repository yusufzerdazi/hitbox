import Square from "./square";
import { Schema, type, ArraySchema } from "@colyseus/schema";
import Shape from "./shape";
import Tree from "./tree";
import CompositeShape from "./compositeShape";
import Slope from "./slope";
import Constants from "../constants";

// Pieces of a level that can't be stood on.
export const NOT_LAND = ["border", "trunk", "leaves", "backgroundleaves", "hillfill", "goal"];

class Level extends Schema {
    @type([Shape]) platforms: ArraySchema<Shape>;
    @type("string") name: string;
    @type("number") scale: number;
    @type(Square) spawnArea: Square;
    @type("number") gravity: number;
    @type("number") currentDistance: number;
    @type("number") maxDistance: number;
    @type("number") deathWallX: number;
    @type("string") theme: string;          // "volcano" or "snow", otherwise fields (or the moon)
    @type("number") waterY: number;         // what players drown in; some modes raise it
    @type(Square) zone: Square;             // the part of the map to hold in King of the Hill
    @type([Square]) gates: ArraySchema<Square>;     // what a race goes through, in order, on every lap
    @type("number") laps: number;
    grip: number;                           // below 1, the ground is slippery

    constructor(name: string, platforms: ArraySchema<Shape>, spawnArea: Square, scale: number, gravity: number = 1,
            { theme = null, grip = 1, gates = [], laps = 1 }: { theme?: string, grip?: number, gates?: Square[], laps?: number } = {}){
        super();
        this.name = name;
        this.platforms = new ArraySchema<Shape>(
            ...([] as Shape[]).concat.apply(
                [],
                platforms.map((p) =>
                    p instanceof CompositeShape ? Array.from(p.components.values()) : [p]
                )
            )
        );
        this.scale = scale;
        this.spawnArea = spawnArea;
        this.gravity = gravity;
        this.theme = theme;
        this.grip = grip;
        this.gates = new ArraySchema<Square>(...gates);
        this.laps = laps;
        this.waterY = Constants.HEIGHT;
        this.currentDistance = 0;
        this.maxDistance = 0;
    }

    // Stamina that comes back per tick in the air. Jumps last longer in low gravity, so
    // it has to come back more slowly there for each one to cost as much height.
    get airRecovery(){
        return Constants.AIRRECOVERY * this.gravity;
    }

    // How many gates there are to go through, counting every lap.
    get course(){
        return this.gates.length * this.laps;
    }

    gate(number: number): Square {
        return this.gates[number % this.gates.length];
    }

    // Whether someone who's been through so many gates is in the next one.
    through(b: { x: number, y: number }, number: number): boolean {
        if(number >= this.course) return false;
        const next = this.gate(number);
        return b.x + Constants.PLAYERWIDTH >= next.leftX() && b.x <= next.rightX() && b.y > next.topY() && b.y - Constants.PLAYERHEIGHT < next.bottomY();
    }

    // Tops of everything that can be stood on at x, however high.
    groundAt(x: number): number[] {
        return this.platforms
            .filter(p => !NOT_LAND.includes(p.type) && p.durability > 0 && x >= p.leftX() && x <= p.rightX())
            .map(p => {
                if(!(p instanceof Slope)) return p.topY();
                const along = (x - p.x) / p.width;
                return p.y + p.height * (p.direction === "up-right" ? 1 - along : along);
            });
    }

    // A random stretch of open ground at least `width` across.
    openGround(width: number): { x: number, y: number } {
        const { spawnArea } = this;
        const solid = this.platforms.filter(p => p.type !== "border" && (p.type === "hillfill" || !NOT_LAND.includes(p.type)));
        let found: { x: number, y: number };
        for(let i = 0; i < 400; i++){
            const x = spawnArea.leftX() + Math.random() * spawnArea.width;
            const tops = this.groundAt(x).filter(y => y < this.waterY &&
                !solid.some(p => x >= p.leftX() && x <= p.rightX() && p.topY() < y - 1 && p.bottomY() > y - 220));
            if(!tops.length) continue;
            found = { x, y: tops[Math.floor(Math.random() * tops.length)] };
            const { y } = found;
            if([-1, 1].every(side => this.groundAt(x + side * width / 2).some(other => Math.abs(other - y) < 120))) break;
        }
        return found;
    }
}

export default Level;