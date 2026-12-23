const PASS_THROUGH = ["trunk", "leaves", "goal", "backgroundleaves", "hillfill"];
const REACH = 90;           // how far to either side of a player to look
const STEP_UP = 24;         // surfaces this far above the feet still count

// Finds what's underfoot, so feet can plant on slopes and airborne players get
// a shadow. look() narrows the level down once per player; height() is cheap.
function surface(p, x){
    if(p.type !== "slope") return p.y;
    const along = (x - p.x) / p.width;
    return p.y + p.height * (p.direction === "up-left" ? along : 1 - along);
}

class Ground {
    constructor(){
        this.solid = [];
        this.mass = [];         // what can hide a player: solids plus hill innards
        this.near = [];
    }

    refresh(level){
        const count = level && level.platforms ? level.platforms.length : 0;
        if(this.level === level && this.count === count) return;
        this.level = level;
        this.count = count;
        this.solid.length = this.mass.length = 0;
        for(let i = 0; i < count; i++){
            const p = level.platforms[i];
            if(!p) continue;
            if(!PASS_THROUGH.includes(p.type)) this.solid.push(p);
            if(!PASS_THROUGH.includes(p.type) || p.type === "hillfill") this.mass.push(p);
        }
    }

    look(x, y){
        this.near.length = 0;
        this.y = y;
        // Extent of the level surface the player is standing on.
        this.left = Infinity;
        this.right = -Infinity;
        for(let i = 0; i < this.solid.length; i++){
            const p = this.solid[i];
            if(p.x > x + REACH || p.x + p.width < x - REACH || p.y + p.height < y - STEP_UP) continue;
            if(p.durability !== undefined && p.durability <= 0) continue;
            this.near.push(p);
            if(p.type !== "slope" && Math.abs(p.y - y) < 4){
                this.left = Math.min(this.left, p.x);
                this.right = Math.max(this.right, p.x + p.width);
            }
        }
    }

    // Game y of the first surface at or below the player's feet; Infinity if none.
    height(x){
        let best = Infinity;
        for(let i = 0; i < this.near.length; i++){
            const p = this.near[i];
            if(x < p.x || x > p.x + p.width) continue;
            const top = surface(p, x);
            if(top >= this.y - STEP_UP && top < best) best = top;
        }
        return best;
    }

    // Is this point inside the level's bulk?
    covers(x, y){
        for(let i = 0; i < this.mass.length; i++){
            const p = this.mass[i];
            if(x < p.x || x > p.x + p.width || y > p.y + p.height || y < p.y) continue;
            if(p.durability !== undefined && p.durability <= 0) continue;
            if(y > surface(p, x)) return true;
        }
        return false;
    }
}

export default Ground;
