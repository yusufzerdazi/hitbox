import * as THREE from 'three';
import { GROUND_BACK, GROUND_FRONT } from '../constants';
import Builder from './builder';
import { between, seeded } from './random';

const POOL = 150;
const GRAVITY = 2500;           // outruns falling players, so rubble never hides them for long
const LIFE = 1.3;

// Lumps of falling platform. One fixed pool per colour, reused in a ring.
export class Lumps {
    constructor(parent, material, colour, count = POOL){
        const builder = new Builder();
        builder.box(0, 0, 0, 1, 1, 1, new THREE.Color(colour), 0.14);
        this.mesh = new THREE.InstancedMesh(builder.build(), material, count);
        this.mesh.castShadow = true;
        this.mesh.frustumCulled = false;
        this.mesh.visible = false;
        this.lumps = Array.from({ length: count }, () => ({ life: 0, span: LIFE, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, w: 1, h: 1, d: 1, spin: 0, angle: 0 }));
        this.next = 0;
        this.dummy = new THREE.Object3D();
        parent.add(this.mesh);
    }

    drop(x, y, z, w, h, d, vx, vy, vz, delay = 0, span = LIFE){
        const lump = this.lumps[this.next];
        this.next = (this.next + 1) % this.lumps.length;
        Object.assign(lump, { life: span + delay, span, x, y, z, w, h, d, vx, vy, vz, angle: 0, spin: vx * 0.012 });
        this.mesh.visible = true;
    }

    update(dt){
        if(!this.mesh.visible) return;
        let alive = 0;
        for(let i = 0; i < this.lumps.length; i++){
            const lump = this.lumps[i];
            if(lump.life > 0){
                lump.life -= dt;
                if(lump.life < lump.span){
                    lump.vy -= GRAVITY * dt;
                    lump.x += lump.vx * dt;
                    lump.y += lump.vy * dt;
                    lump.z += lump.vz * dt;
                    lump.angle += lump.spin * dt;
                }
                alive++;
            }
            const size = Math.max(0.0001, Math.min(1, lump.life / 0.45));
            this.dummy.position.set(lump.x, lump.y, lump.z);
            this.dummy.rotation.set(lump.angle * 0.7, 0, lump.angle);
            this.dummy.scale.set(lump.w * size, lump.h * size, lump.d * size);
            this.dummy.updateMatrix();
            this.mesh.setMatrixAt(i, this.dummy.matrix);
        }
        this.mesh.instanceMatrix.needsUpdate = true;
        this.mesh.visible = alive > 0;
    }

    dispose(){
        this.mesh.parent.remove(this.mesh);
        this.mesh.geometry.dispose();
    }
}

class Crumble {
    constructor(parent, material){
        this.soil = new Lumps(parent, material, 0x9a6442);
        this.grass = new Lumps(parent, material, 0xc98a3a);
    }

    // The whole platform breaks up and drops.
    collapse({ x0, x1, top, bottom }){
        const across = Math.max(3, Math.round((x1 - x0) / 74)), down = Math.max(2, Math.round((top - bottom) / 74));
        const w = (x1 - x0) / across, h = (top - bottom) / down;
        for(let i = 0; i < across; i++) for(let j = 0; j < down; j++) for(let k = 0; k < 2; k++){
            const x = x0 + (i + 0.5) * w, y = top - (j + 0.5) * h;
            const side = (i + 0.5) / across - 0.5;
            const delay = (down - 1 - j) * 0.03 + Math.random() * 0.05;
            // The row in the lane drops back out of the players' way and goes first.
            if(k) this.soil.drop(x, y, -150, w * 0.96, h * 0.96, 170, side * 260 + between(Math.random, -50, 50), between(Math.random, -60, 90), between(Math.random, -60, -10), delay);
            else this.soil.drop(x, y, 0, w * 0.96, h * 0.96, GROUND_FRONT * 2, side * 320 + between(Math.random, -50, 50), between(Math.random, -160, 0), between(Math.random, -420, -300), delay, 0.62);
        }
        for(let i = 0; i < across; i++){
            this.grass.drop(x0 + (i + 0.5) * w, top - 9, (GROUND_FRONT + GROUND_BACK) / 2, w, 22, GROUND_FRONT - GROUND_BACK, between(Math.random, -110, 110), between(Math.random, -80, 60), between(Math.random, -260, -140), 0.04, 0.7);
        }
    }

    // A few crumbs off the underside when somebody lands.
    shed({ x0, x1, bottom }){
        for(let i = 0; i < 6; i++){
            const size = between(Math.random, 9, 24);
            this.soil.drop(between(Math.random, x0 + 20, x1 - 20), bottom + 4, between(Math.random, -60, 14),
                size, size * 0.8, size, between(Math.random, -40, 40), -20, between(Math.random, 0, 30), Math.random() * 0.12);
        }
    }

    update(dt){
        this.soil.update(dt);
        this.grass.update(dt);
    }

    dispose(){
        this.soil.dispose();
        this.grass.dispose();
    }
}

// Zigzag cracks over the front and top of a platform, ordered so that drawing
// the first part of the index buffer shows them part-grown.
export function buildCracks({ x0, x1, top, bottom, origin, face }){
    const rng = seeded(x0 + top * 3);
    const width = x1 - x0, height = top - bottom;
    const quads = [];
    const crack = (x, y, dx, dy, steps, thickness, born, onTop) => {
        let left = null;
        for(let i = 0; i <= steps; i++){
            const w = thickness * (1 - i / steps) + 0.6;
            // Across the crack, so ribbons keep their width whichever way they run.
            const length = Math.hypot(dx, dy), nx = -dy / length * w, ny = dx / length * w;
            const now = [x - nx, y - ny, x + nx, y + ny];
            if(left) quads.push({ born: born + i / steps * 0.45, corners: left.concat(now), onTop });
            left = now;
            const kink = between(rng, -0.9, 0.9);
            x += dx + dy * kink;
            y += dy - dx * kink;
            if(x < x0 + 14 || x > x1 - 14 || (!onTop && y < bottom + 12)) break;
            if(i > 0 && i < steps - 2 && rng() > 0.62){
                const side = rng() > 0.5 ? 1 : -1;
                crack(x, y, dy * -0.8 * side + dx * 0.4, dy * 0.55, Math.floor((steps - i) * 0.7), thickness * 0.55, born + i / steps * 0.45, onTop);
            }
        }
    };
    const count = Math.max(4, Math.round(width / 62));
    for(let i = 0; i < count; i++){
        const x = x0 + (i + between(rng, 0.2, 0.8)) * width / count, born = ((i * 5) % count) / count * 0.55;
        crack(x, top - 14, between(rng, -5, 5), -height / 10, 9, 6.5, born, false);
        crack(x, GROUND_FRONT - 16, between(rng, -5, 5), -24, 9, 7, born, true);
    }
    quads.sort((a, b) => a.born - b.born);
    const positions = [];
    quads.forEach(({ corners, onTop }) => {
        for(let i = 0; i < 4; i++){
            const x = corners[i * 2] - origin.x, v = corners[i * 2 + 1];
            if(onTop) positions.push(x, 0.8, Math.max(v, GROUND_BACK + 10));
            else {
                // Follow the bulge of the grass lip, then lie on the soil.
                const y = v - origin.y;
                positions.push(x, y, y > -46 ? GROUND_FRONT + 14 : face(y) + 1.6);
            }
        }
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    const indices = [];
    for(let i = 0; i < quads.length; i++){
        const a = i * 4;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    geometry.setIndex(indices);
    return geometry;
}

export default Crumble;
