import * as THREE from 'three';
import { GROUND_FRONT } from '../constants';
import Builder from './builder';
import { Lumps } from './crumble';
import { between } from './random';

const BACK = -170;
const GAP = 5;                  // between neighbours, so each one shows
const PIECES = 90;              // of each colour that can be falling at once
const WHITE = new THREE.Color(0xffffff);

const dummy = new THREE.Object3D();

// The glossy coloured blocks in Breakout: one mesh for every colour, with an
// instance for each brick that's left.
export function buildBricks(platforms, parent, chips){
    const { width, height } = platforms[0];
    const depth = GROUND_FRONT - BACK;
    const builder = new Builder();
    builder.box(0, 0, 0, width - GAP, height - GAP, depth, WHITE, 7);
    const geometry = builder.build();
    const group = new THREE.Group();
    const rows = new Map();
    platforms.forEach(p => {
        if(!rows.has(p.colour)) rows.set(p.colour, []);
        rows.get(p.colour).push({ platform: p, durability: 100, pressed: 0 });
    });

    const walls = Array.from(rows, ([colour, bricks]) => {
        const paint = new THREE.Color(colour);
        const material = new THREE.MeshPhongMaterial({ color: paint, emissive: paint.clone().multiplyScalar(0.22), specular: 0x777777, shininess: 70 });
        const mesh = new THREE.InstancedMesh(geometry, material, bricks.length);
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        group.add(mesh);
        const rubble = new Lumps(parent, chips, colour, PIECES);
        bricks.forEach((brick, i) => place(mesh, brick, i));
        return { mesh, material, bricks, rubble };
    });

    function place(mesh, { platform: p, durability, pressed }, i){
        const gone = durability <= 0, worn = 1 - Math.max(0, durability) / 100;
        dummy.position.set(p.x + p.width / 2, -p.y - p.height / 2 - pressed * 7, (GROUND_FRONT + BACK) / 2);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(gone ? 0.0001 : 1);
        // Shrinks as it wears, except along the top that people stand on.
        if(!gone){
            dummy.scale.set(1 - worn * 0.22, 1 - worn * 0.22, 1 - worn * 0.1);
            dummy.position.y += p.height * worn * 0.11;
        }
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        mesh.instanceMatrix.needsUpdate = true;
    }

    // Splits in pieces that fly apart, then drop.
    function smash({ platform: p }, rubble){
        const across = 4, down = 2, w = p.width / across, h = p.height / down;
        for(let i = 0; i < across; i++) for(let j = 0; j < down; j++){
            const side = (i + 0.5) / across - 0.5;
            rubble.drop(p.x + (i + 0.5) * w, -p.y - (j + 0.5) * h, between(Math.random, -130, 0), w * 0.86, h * 0.86, 60,
                side * 700 + between(Math.random, -90, 90), between(Math.random, 60, 420), between(Math.random, -260, 160), 0, 0.9);
        }
    }

    return {
        group,
        x0: Math.min(...platforms.map(p => p.x)),
        x1: Math.max(...platforms.map(p => p.x + p.width)),
        update: ({ dt }) => walls.forEach(({ mesh, bricks, rubble }) => {
            bricks.forEach((brick, i) => {
                const now = typeof brick.platform.durability === "number" ? brick.platform.durability : 100;
                if(now === brick.durability && !brick.pressed) return;
                if(now < brick.durability){
                    if(now <= 0 && brick.durability > 0) smash(brick, rubble);
                    brick.pressed = 1;
                }
                brick.durability = now;
                brick.pressed = brick.pressed < 0.02 ? 0 : brick.pressed * Math.exp(-dt * 14);
                place(mesh, brick, i);
            });
            rubble.update(dt);
        }),
        dispose: () => {
            geometry.dispose();
            walls.forEach(({ material, rubble }) => {
                material.dispose();
                rubble.dispose();
            });
        }
    };
}
