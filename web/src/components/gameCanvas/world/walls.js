import * as THREE from 'three';
import Builder from './builder';
import { extrude, paintByHeight } from './ground';
import { toColumns, toLoops, toShapes } from './outline';
import { between, seeded } from './random';

const FRONT = 8;                // with its trim, no nearer than the players, so nobody is lost against a wall or ceiling
const BACK = -240;
const TRIM = 46;

const palette = (high, low, trims) => ({ high: new THREE.Color(high), low: new THREE.Color(low), trims: trims.map(hex => new THREE.Color(hex)) });
const CASTLE = palette(0xa6b4e8, 0x7d8bc9, [0xc9d2ea, 0xbac5e2, 0xd6dcef]);
const MOONSTONE = palette(0x8b8f9c, 0x63666f, [0xc3c5cc, 0xb2b4bc, 0xd0d1d6]);

// Arena walls: pale brick, edged with big cut stones that sit flush with the
// collision line.
export function buildWall(shapes, theme){
    const { high, low, trims } = theme === "moon" ? MOONSTONE : CASTLE;
    const loops = toLoops(toColumns(shapes));
    const brick = extrude(toShapes(loops, () => 0), FRONT, BACK, 6);
    const top = Math.max(...shapes.map(s => s.top0)), bottom = Math.min(...shapes.map(s => s.bottom));
    paintByHeight(brick, y => (top - y) / (top - bottom), high, low);

    const rng = seeded(shapes[0].x0 + top);
    const builder = new Builder();
    loops.forEach(loop => loop.forEach((a, i) => {
        const b = loop[(i + 1) % loop.length];
        const length = Math.hypot(b.x - a.x, b.y - a.y);
        const ux = (b.x - a.x) / length, uy = (b.y - a.y) / length;
        const upright = Math.abs(uy) > 0.5;
        const count = Math.max(1, Math.round(length / 118));
        const size = length / count;
        for(let k = 0; k < count; k++){
            const along = (k + 0.5) * size;
            // The solid is on the left of the edge.
            const x = a.x + ux * along - uy * TRIM / 2, y = a.y + uy * along + ux * TRIM / 2;
            const depth = 26 + (upright ? 0 : 4) + between(rng, 0, 3);
            const paint = trims[Math.floor(rng() * trims.length)];
            if(upright) builder.box(x, y, FRONT - 8, TRIM, size - 3, depth, paint, 5);
            else builder.box(x, y, FRONT - 8, size - 3, TRIM, depth, paint, 5);
        }
        // Fill the notch where two edges meet around the arena's corner.
        const c = loop[(i + 2) % loop.length], next = Math.hypot(c.x - b.x, c.y - b.y);
        const vx = (c.x - b.x) / next, vy = (c.y - b.y) / next;
        if(ux * vy - uy * vx < 0) builder.box(b.x - (uy + vy) * TRIM / 2, b.y + (ux + vx) * TRIM / 2, FRONT - 8, TRIM + 8, TRIM + 8, 36, trims[0], 6);
    }));
    return { brick, trim: builder.build() };
}
