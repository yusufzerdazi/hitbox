import * as THREE from 'three';
import Builder from './builder';
import { BLOB, bush, CYLINDER, flower, transform } from './parts';
import { seeded } from './random';

const FRONT = 8;                // shallower than the players, so the walls never cover one standing beside it
const BACK = -205;

const c = hex => new THREE.Color(hex);
const CREAM = c(0xfff1d6), PLASTER = c(0xf4dfbb), PLASTER_LOW = c(0xe6c797), TIMBER = c(0xffffff), STONE = c(0xa9a7b5), STONE_DARK = c(0x8a8899);
const GLASS = c(0x8fd8f7), GLASS_LIGHT = c(0xd9f5ff), GOLD = c(0xffcf3f), LEAF = c(0x55d35c), LEAF_DARK = c(0x27994a), TERRACOTTA = c(0xc9683c);

// parts: the wall, door, four windows (all "house") and the "roof" of one
// house. The wall and roof silhouettes are solid; everything else is trim.
export function buildHouse(parts){
    const walls = parts.filter(p => p.type === "house").sort((a, b) => b.width * b.height - a.width * a.height);
    const wall = walls[0], roof = parts.find(p => p.type === "roof");
    if(!wall) return null;
    const rng = seeded(wall.x);
    const origin = { x: wall.x + wall.width / 2, y: -(wall.y + wall.height) };
    const rect = p => ({ x: p.x + p.width / 2 - origin.x, y: -(p.y + p.height / 2) - origin.y, w: p.width, h: p.height });
    const builder = new Builder();
    const W = wall.width, H = wall.height, depth = FRONT - BACK, mid = (FRONT + BACK) / 2;

    // Plaster box, painted darker towards the ground.
    const shell = new THREE.BoxBufferGeometry(1, 1, 1);
    const plaster = new THREE.Color();
    builder.add(shell, transform(0, H / 2, mid, W, H, depth), (x, y) => plaster.copy(PLASTER_LOW).lerp(PLASTER, y + 0.5));
    shell.dispose();
    for(let i = 0; i < 12; i++){
        const w = W / 12;
        builder.box(-W / 2 + w * (i + 0.5), 20, FRONT + 1, w - 2, 40, 14, i % 2 ? STONE : STONE_DARK, 4);
    }
    [-1, 1].forEach(side => builder.box(side * (W / 2 - 13), H / 2 + 18, FRONT, 26, H - 38, 14, TIMBER, 3));
    builder.box(0, H * 0.52, FRONT, W - 52, 20, 12, TIMBER, 3);

    const door = walls.slice(1).find(p => p.colour !== "#E4F6F8" && p.y + p.height > wall.y + wall.height - 5);
    const doorColour = c(door && door.colour ? door.colour : 0xa6231f).lerp(c(0xff4b3a), 0.45);
    const doorDark = doorColour.clone().multiplyScalar(0.72);
    if(door){
        const { x, y, w, h } = rect(door);
        builder.box(x, y + 5, FRONT + 4, w + 24, h + 12, 16, TIMBER, 3);
        builder.box(x, y, FRONT + 9, w, h, 12, doorColour, 2);
        [[-1, 0.2], [1, 0.2], [-1, -0.24], [1, -0.24]].forEach(([sx, sy]) =>
            builder.box(x + sx * w * 0.21, y + h * sy, FRONT + 15, w * 0.32, h * 0.34, 4, doorDark, 2));
        builder.add(BLOB, transform(x + w * 0.38, y - 5, FRONT + 20, 5), GOLD);
        builder.box(x, 6, FRONT + 12, w + 34, 12, 24, STONE, 3);
        // Little awning over the door.
        const awning = new THREE.Matrix4().makeRotationX(0.55).setPosition(x, y + h / 2 + 26, FRONT + 16);
        for(let i = 0; i < 5; i++) builder.box((i - 2) * 22, 0, 0, 22, 6, 34, i % 2 ? doorColour : TIMBER, 2, awning);
    }

    walls.slice(1).filter(p => p !== door).forEach(p => {
        const { x, y, w, h } = rect(p);
        const upper = y > H / 2;
        const glass = new THREE.Color();
        const pane = new THREE.PlaneBufferGeometry(1, 1);
        builder.add(pane, transform(x, y, FRONT + 1.5, w, h, 1), (px, py) => glass.copy(GLASS).lerp(GLASS_LIGHT, py + 0.5));
        [[-0.3, 34], [-0.12, 12], [0.24, 24]].forEach(([dx, width]) => {
            const glare = new THREE.Matrix4().makeRotationZ(-0.5).setPosition(x + dx * w, y, FRONT + 2.5);
            builder.add(pane, glare.multiply(new THREE.Matrix4().makeScale(width, h * 0.72, 1)), TIMBER);
        });
        pane.dispose();
        const t = 13;
        [-1, 1].forEach(s => {
            builder.box(x + s * (w / 2 - t / 2 + 4), y, FRONT + 7, t, h + 8, 16, TIMBER, 3);
            builder.box(x, y + s * (h / 2 - t / 2 + 4), FRONT + 7, w - 2 * t + 9, t, 16, TIMBER, 3);
            // Shutters
            const sx = x + s * (w / 2 + 25);
            builder.box(sx, y, FRONT + 5, 38, h + 6, 10, doorColour, 3);
            for(let i = 0; i < 6; i++) builder.box(sx, y + (i - 2.5) * h / 6.4, FRONT + 11, 28, h / 9, 4, doorDark, 1.5);
        });
        builder.box(x, y, FRONT + 6, 8, h - t, 9, TIMBER, 2);
        builder.box(x, y, FRONT + 6, w - t, 8, 8, TIMBER, 2);
        builder.box(x, y - h / 2 - 9, FRONT + 11, w + 22, 10, 26, CREAM, 3);
        if(upper){
            builder.box(x, y - h / 2 - 25, FRONT + 15, w - 6, 24, 22, TERRACOTTA, 4);
            for(let i = 0; i < 7; i++){
                const fx = x + (i - 3) * (w - 40) / 6;
                builder.add(BLOB, transform(fx, y - h / 2 - 10, FRONT + 17, 17, 12, 11), i % 2 ? LEAF : LEAF_DARK);
                flower(builder, rng, fx, y - h / 2 - 12, FRONT + 20, 19);
            }
        }
    });

    // Garden strip. The house is solid, so nobody is ever behind these.
    [-0.44, -0.33, -0.17, 0.17, 0.3, 0.44].forEach((fx, i) => bush(builder, rng, fx * W, -3, FRONT + 18, i % 2 ? 24 : 30, LEAF, LEAF_DARK));

    if(roof) buildRoof(builder, rect(roof), doorColour);
    return { origin, geometry: builder.build(), chimney: roof && { x: rect(roof).w * 0.24, y: rect(roof).y + rect(roof).h / 2 + 122, z: -150 } };
}

// A steep tiled mansard: slopes towards the camera, but keeps the flat top and
// upright ends that players actually collide with.
function buildRoof(builder, { x, y, w, h }, red){
    const low = y - h / 2, top = y + h / 2, eaves = 44, ridge = 28;
    const deep = red.clone().multiplyScalar(0.62);
    const profile = new THREE.Shape([[-228, 0], [eaves - 8, 0], [eaves - 8, 14], [ridge - 8, h - 14], [-205, h - 14], [-228, 14]].map(([z, up]) => new THREE.Vector2(z, up)));
    const body = new THREE.ExtrudeBufferGeometry(profile, { depth: w - 12, bevelEnabled: false });
    // Profile is drawn in (z, y); turn it to run along x.
    body.applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-1, 0, 0)));
    builder.add(body, new THREE.Matrix4().setPosition(x + w / 2 - 6, low, 0), deep);
    body.dispose();

    const rows = 7, pitch = Math.atan2(eaves - ridge, h);
    const tones = [red, red.clone().lerp(new THREE.Color(0xff8a4a), 0.28), red.clone().multiplyScalar(0.86)];
    const tile = new THREE.CylinderBufferGeometry(1, 1, 1, 10, 1, false, -Math.PI / 2, Math.PI);
    tile.rotateX(Math.PI / 2);          // half disc hanging down, facing the camera
    const across = Math.round((w - 36) / 44), size = (w - 36) / across, rowHeight = (h - 26) / rows;
    for(let row = 0; row < rows; row++){
        const up = 20 + (row + 0.5) * rowHeight;
        const z = eaves - (eaves - ridge) * up / h;
        const shift = row % 2 ? 0.5 : 0;
        for(let i = 0; i < across + (row % 2 ? 1 : 0); i++){
            const left = Math.max(0, i - shift), right = Math.min(across, i + 1 - shift);
            const tx = x - (w - 36) / 2 + (left + right) / 2 * size, tw = (right - left) * size;
            const lean = new THREE.Matrix4().makeRotationX(-pitch - 0.1).setPosition(tx, low + up, z);
            const paint = tones[(row * 5 + i * 3 + (i * row) % 4) % 3];
            builder.box(0, 4, 0, tw - 1.5, rowHeight * 0.8, 9, paint, 3, lean);
            builder.add(tile, lean.clone().multiply(transform(0, 4 - rowHeight * 0.38, 0, tw / 2 - 0.7, rowHeight * 0.42, 9)), paint);
        }
    }
    tile.dispose();

    // Barge boards, gutter and the walkable ridge.
    [-1, 1].forEach(s => {
        const board = new THREE.Matrix4().makeRotationX(-pitch).setPosition(x + s * (w / 2 - 9), y - 6, (eaves + ridge) / 2 + 4);
        builder.box(0, 0, 0, 18, h - 10, 14, TIMBER, 4, board);
    });
    builder.box(x, low + 8, eaves - 2, w, 16, 18, TIMBER, 4);
    builder.box(x, top - 9, (ridge + 12 - 212) / 2, w, 18, ridge + 12 + 212, red, 5);
    for(let i = 0; i < 22; i++) builder.box(x + (i - 10.5) * (w / 22), top - 14, ridge + 13, w / 22 - 3, 24, 12, i % 2 ? tones[1] : tones[2], 4);

    // Chimney, behind the lane.
    const cx = x + w * 0.24;
    for(let i = 0; i < 4; i++) for(let k = 0; k < 2; k++){
        builder.box(cx + (k - 0.5) * 34 + (i % 2 ? 5 : -5), top + 12 + i * 24, -150, 34, 23, 62, (i + k) % 2 ? STONE : STONE_DARK, 3);
    }
    builder.box(cx, top + 102, -150, 92, 14, 76, TIMBER, 4);
    builder.add(CYLINDER, transform(cx, top + 116, -150, 17, 22, 17), TERRACOTTA);
}
