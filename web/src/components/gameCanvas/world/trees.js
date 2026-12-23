import * as THREE from 'three';
import Builder from './builder';
import { CYLINDER, PUFF, transform } from './parts';
import { between, seeded } from './random';

const DEPTH = -150;             // the whole tree stays behind the lane

const BARK = new THREE.Color(0x8a6544);
const BARK_DARK = new THREE.Color(0x5f422c);
const LEAF_TOP = new THREE.Color(0x9be04a);
const LEAF = new THREE.Color(0x57b52f);
const LEAF_DARK = new THREE.Color(0x2c7d34);

// parts: the trunk, leaves and backgroundleaves rectangles of one tree.
// Geometry is relative to the foot of the trunk.
export function buildTree(parts){
    const trunk = parts.find(p => p.type === "trunk");
    const crown = parts.find(p => p.type === "leaves");
    if(!trunk || !crown) return null;
    const origin = { x: trunk.x + trunk.width / 2, y: -(trunk.y + trunk.height) };
    const rng = seeded(origin.x + origin.y);

    const wood = new Builder();
    const height = trunk.height + crown.height * 0.35, radius = trunk.width * 0.4;
    const bark = (x, y) => new THREE.Color().copy(BARK_DARK).lerp(BARK, y + 0.5);
    wood.add(new THREE.CylinderBufferGeometry(0.72, 1, 1, 9), transform(0, height / 2, DEPTH, radius, height, radius), bark);
    for(let i = 0; i < 5; i++){
        const a = i / 5 * Math.PI * 2 + 0.3;
        wood.add(PUFF, transform(Math.cos(a) * radius * 0.9, 3, DEPTH + Math.sin(a) * radius * 0.9, radius * 0.42, radius * 0.6, radius * 0.42, 0, -a, 0), BARK_DARK);
    }
    [-1, 1].forEach(side => wood.add(CYLINDER,
        transform(side * 48, trunk.height * 0.86, DEPTH, 8, 130, 8, 0, 0, -side * 0.85), BARK));

    const leaves = new Builder();
    const shade = new THREE.Color();
    const puff = (x, y, z, w, h, tone) => {
        const depth = Math.min(Math.min(w, h) * 0.46, 74);
        leaves.add(PUFF, transform(x, y, DEPTH + z, w / 2, h / 2, depth, 0, between(rng, -0.12, 0.12), between(rng, -0.05, 0.05)), (px, py) => {
            const t = py * 0.5 + 0.5;
            return (t < 0.5 ? shade.copy(LEAF_DARK).lerp(LEAF, t * 2) : shade.copy(LEAF).lerp(LEAF_TOP, t * 2 - 1)).multiplyScalar(tone);
        });
    };
    parts.filter(p => p.type === "backgroundleaves").forEach((p, i) => {
        puff(p.x + p.width / 2 - origin.x, -(p.y + p.height / 2) - origin.y, -24 - i * 6, p.width * 0.88, p.height * 0.84, 0.9);
    });
    // Stacked slabs that together fill the leaves rectangle.
    const w = crown.width, h = crown.height, low = -(crown.y + crown.height) - origin.y;
    [[-0.3, 0.22, 0.42, 0.44, 14, 0.95], [0.28, 0.25, 0.46, 0.5, 6, 0.98], [0, 0.34, 0.5, 0.6, 22, 1], [-0.16, 0.66, 0.46, 0.5, 8, 1.03], [0.17, 0.72, 0.4, 0.46, 0, 1.05]]
        .forEach(([x, y, width, height, z, tone]) => puff(
            x * w + between(rng, -8, 8), low + y * h + between(rng, -6, 6), z, width * w * between(rng, 0.95, 1.05), height * h * between(rng, 0.95, 1.05), tone
        ));
    return {
        origin, wood: wood.build(), leaves: leaves.build(), pivot: trunk.height,
        x0: origin.x - w / 2, x1: origin.x + w / 2, phase: rng() * 6
    };
}
