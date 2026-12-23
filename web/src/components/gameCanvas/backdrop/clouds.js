import * as THREE from 'three';
import { WATER_Y } from '../constants';
import { addTints, sceneryMaterial } from './materials';
import { assemble, roundedBox, seededRandom } from './shapes';

const WIDTH = 52000;        // each cloud wraps round within this much x

// [x, y, width, height, depth] of the blocks in each kind of cloud
const KINDS = [
    [[0, 0, 900, 260, 420], [-210, 170, 380, 260, 340], [160, 210, 460, 340, 360], [430, 60, 300, 200, 300]],
    [[0, 0, 760, 220, 380], [90, 150, 420, 240, 320], [-330, 40, 260, 180, 280]],
    [[0, 0, 1150, 240, 440], [-300, 170, 420, 280, 360], [90, 230, 480, 380, 380], [420, 120, 340, 240, 320], [-560, 30, 260, 170, 260]],
];

// Bands of sky: how far back, how high above the sea, how big, how many.
const BANDS = [
    { z: [-1500, -2600], y: [900, 5200], size: [0.3, 0.5], count: 26 },
    { z: [-3500, -6500], y: [900, 5600], size: [0.6, 1.0], count: 34 },
    { z: [-8500, -13500], y: [1500, 6500], size: [1.2, 1.9], count: 30 },
];

// Blocky clouds, which shrink away to nothing on the moon.
export default class Clouds {
    constructor(scene, shared, theme){
        this.scene = scene;
        this.material = sceneryMaterial(shared, [theme.colours.cloud], {
            ambient: 0.8,
            extra: { cloudShade: theme.colours.cloudShade },
        });
        // Cool undersides, so the clouds read as solid blocks.
        this.material.fragmentShader = this.material.fragmentShader
            .replace('uniform vec3 haze;', 'uniform vec3 haze;\nuniform vec3 cloudShade;')
            .replace('gl_FragColor', 'c = mix(cloudShade, c, smoothstep(-0.75, 0.35, vNormal.y * 0.8 + vNormal.z * 0.45));\ngl_FragColor');
        const random = seededRandom(77);
        const kinds = KINDS.map(() => []);
        BANDS.forEach(({ z, y, size, count }) => {
            for(let i = 0; i < count; i++){
                kinds[Math.floor(random() * KINDS.length)].push({
                    x: (i + random()) * WIDTH / count,
                    y: y[0] + (y[1] - y[0]) * Math.pow(random(), 1.2),
                    z: z[0] + (z[1] - z[0]) * random(),
                    size: size[0] + (size[1] - size[0]) * random(),
                    speed: 14 + 22 * random(),
                    spin: random() * 6
                });
            }
        });
        this.meshes = KINDS.map((blocks, i) => {
            const geometry = assemble(blocks.map(([x, y, w, h, d]) => ({
                geometry: roundedBox(w, h, d, 90, 2), at: [x, y, 0]
            })));
            const clouds = kinds[i];
            addTints(geometry, clouds.map(() => 1));
            const mesh = new THREE.InstancedMesh(geometry, this.material, clouds.length);
            mesh.frustumCulled = false;
            mesh.userData.clouds = clouds;
            scene.add(mesh);
            return mesh;
        });
        this.dummy = new THREE.Object3D();
    }

    update({ time, view }, space){
        const camera = view.camera.position;
        const spread = view.width / 2 / (view.scale * camera.z);
        const { dummy } = this;
        this.meshes.forEach(mesh => {
            const { clouds } = mesh.userData;
            mesh.visible = space < 0.98;
            if(!mesh.visible) return;
            let n = 0;
            for(let i = 0; i < clouds.length; i++){
                const c = clouds[i];
                let x = c.x + time * c.speed;
                x -= WIDTH * Math.round((x - camera.x) / WIDTH);
                if(Math.abs(x - camera.x) > spread * (camera.z - c.z) + 800 * c.size) continue;
                dummy.position.set(x, c.y - WATER_Y + 12 * Math.sin(time * 0.35 + c.spin), c.z);
                dummy.scale.setScalar(c.size * (1 - space));
                dummy.rotation.y = 0.15 * Math.sin(c.spin * 3);
                dummy.updateMatrix();
                mesh.setMatrixAt(n++, dummy.matrix);
            }
            mesh.count = n;
            mesh.instanceMatrix.needsUpdate = true;
        });
    }

    dispose(){
        this.meshes.forEach(m => { this.scene.remove(m); m.geometry.dispose(); });
        this.material.dispose();
    }
}
