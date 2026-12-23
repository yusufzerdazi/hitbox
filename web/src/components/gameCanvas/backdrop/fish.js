import * as THREE from 'three';
import { addTints, sceneryMaterial } from './materials';
import { assemble, roundedBox, seededRandom } from './shapes';

const WIDTH = 15000;
const COUNT = 42;

// Toy fish cruising in front of the cut face of the sea, to give the deep
// water some life when the camera is pulled back.
export default class Fish {
    constructor(scene, shared, { colours }){
        this.scene = scene;
        const random = seededRandom(5);
        const fin = (w, h, x, y, turn, part) => ({ geometry: roundedBox(w, h, 12, 5, 1), at: [x, y, 0], turn, part });
        const geometry = assemble([
            { geometry: roundedBox(84, 50, 34, 16, 1), part: 0 },
            fin(34, 20, -52, 12, -0.7, 1),
            fin(34, 20, -52, -12, 0.7, 1),
            fin(34, 18, -4, 29, -0.3, 1),
            { geometry: roundedBox(10, 12, 38, 4, 1), part: 2, at: [24, 7, 0] },
        ]);
        this.fish = [];
        const tints = [];
        for(let i = 0; i < COUNT; i++){
            const depth = 170 + 1500 * Math.pow(random(), 1.4);
            this.fish.push({
                // Loose schools: neighbours share a heading, speed and height.
                x: Math.floor(i / 3) * WIDTH * 3 / COUNT + (i % 3) * 170 + 60 * random(),
                depth: i % 3 ? this.fish[i - 1].depth + 130 * (random() - 0.5) : depth,
                speed: i % 3 ? this.fish[i - 1].speed : (random() < 0.5 ? -1 : 1) * (45 + 60 * random()),
                size: 0.6 + 0.5 * random(),
                phase: random() * 6
            });
            tints.push(1.05 - 0.5 * Math.min(1, this.fish[i].depth / 1500));
        }
        addTints(geometry, tints);
        this.mesh = new THREE.InstancedMesh(geometry, sceneryMaterial(shared, [colours.fish, colours.fishFin, colours.abyss], { haze: false, ambient: 0.75 }), COUNT);
        this.mesh.frustumCulled = false;
        scene.add(this.mesh);
        this.dummy = new THREE.Object3D();
    }

    // `front` is where the cut face of the sea currently is.
    update({ time, view, waterY }, front, space){
        this.mesh.visible = view.bottom > waterY + 60 && space < 0.5;
        if(!this.mesh.visible) return;
        const { dummy } = this;
        for(let i = 0; i < COUNT; i++){
            const f = this.fish[i];
            const x = f.x + time * f.speed;
            const swish = Math.sin(time * 5 + f.phase);
            dummy.position.set(
                x - WIDTH * Math.round((x - view.x) / WIDTH),
                -waterY - f.depth + 14 * Math.sin(time * 0.8 + f.phase),
                front + 24
            );
            dummy.rotation.set(0, (f.speed < 0 ? Math.PI : 0) + swish * 0.22, 0);
            dummy.scale.setScalar(f.size);
            dummy.updateMatrix();
            this.mesh.setMatrixAt(i, dummy.matrix);
        }
        this.mesh.instanceMatrix.needsUpdate = true;
    }

    dispose(){
        this.scene.remove(this.mesh);
        this.mesh.geometry.dispose();
        this.mesh.material.dispose();
    }
}
