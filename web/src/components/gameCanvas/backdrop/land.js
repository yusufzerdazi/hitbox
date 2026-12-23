import * as THREE from 'three';
import { WATER_Y } from '../constants';
import { CRATER_GLSL, WORLD_GLSL, addTints, sceneryMaterial } from './materials';
import { assemble, roundedBox, seededRandom } from './shapes';

const PERIOD = 15000;       // the islands repeat this often in x
const MAX_TILES = 5;
const COLUMNS = 84;
const FIRST_ROW = -1050;
const LAST_ROW = -14500;
const SEA_FLOOR = -160;

// Three loose rows of domes: islets just behind the level, green hills in the
// middle distance and big ones on the horizon.
const ROWS = [
    { count: 7, z: [-1650, -2350], radius: [420, 900], height: [150, 330] },
    { count: 9, z: [-3300, -5600], radius: [900, 1700], height: [330, 640] },
    { count: 9, z: [-7600, -12500], radius: [1700, 2900], height: [900, 1650] },
];

const TREES = [
    { count: 26, z: [-1250, -2900], size: [0.5, 0.85] },
    { count: 34, z: [-2900, -6500], size: [0.9, 1.4] },
    { count: 30, z: [-7000, -12500], size: [1.7, 2.6] },
];

function between([a, b], t){
    return a + (b - a) * t;
}

// Heightfield of rolling islands with trees, tiled along x by instancing.
export default class Land {
    constructor(scene, shared, theme, mobile){
        this.scene = scene;
        this.random = seededRandom(20);
        this.group = new THREE.Group();
        this.group.position.y = -WATER_Y;
        scene.add(this.group);

        this.domes = [];
        ROWS.forEach(row => {
            for(let i = 0; i < row.count; i++){
                this.domes.push({
                    x: (i + 0.15 + 0.7 * this.random()) * PERIOD / row.count,
                    z: between(row.z, this.random()),
                    r: between(row.radius, this.random()),
                    h: between(row.height, this.random())
                });
            }
        });

        this.meshes = [this.buildGround(shared, theme)];
        this.buildTrees(shared, theme, mobile);
        this.meshes.forEach(m => {
            m.frustumCulled = false;
            this.group.add(m);
        });
    }

    // Height above the sea; domes merge softly where they overlap.
    heightAt(x, z){
        let sum = 0;
        for(const { x: dx, z: dz, r, h } of this.domes){
            let ox = Math.abs(x - dx) % PERIOD;
            ox = Math.min(ox, PERIOD - ox) / (r * 1.35);
            const oz = (z - dz) / r;
            const d = ox * ox + oz * oz;
            if(d >= 1) continue;
            const lift = (h - SEA_FLOOR) * Math.pow(1 - d, 1.25);
            sum += Math.pow(lift, 3);
        }
        return SEA_FLOOR + Math.cbrt(sum);
    }

    buildGround(shared, { colours }){
        const rows = [];
        for(let z = FIRST_ROW, step = 130; z > LAST_ROW; z -= step, step *= 1.045) rows.push(z);
        rows.push(LAST_ROW);
        const cell = PERIOD / COLUMNS;
        const points = rows.map((z, j) => {
            const line = [];
            const next = rows[Math.min(j + 1, rows.length - 1)];
            for(let i = 0; i < COLUMNS; i++){
                const px = (i + (j % 2) * 0.5 + (this.random() - 0.5) * 0.45) * cell;
                const pz = z + (next - z) * (this.random() - 0.5) * 0.45;
                line.push(new THREE.Vector3(px, this.heightAt(px, pz), pz));
            }
            line.push(line[0].clone().setX(line[0].x + PERIOD));
            return line;
        });

        const positions = [], normals = [], looks = [];
        const n = new THREE.Vector3(), e = new THREE.Vector3();
        const face = (a, b, c) => {
            if(Math.max(a.y, b.y, c.y) < -40) return;
            n.subVectors(b, a).cross(e.subVectors(c, a)).normalize();
            const speckle = this.random();
            [a, b, c].forEach(v => {
                positions.push(v.x, v.y, v.z);
                normals.push(n.x, n.y, n.z);
                looks.push(v.y, speckle);
            });
        };
        for(let j = 0; j < points.length - 1; j++){
            for(let i = 0; i < COLUMNS; i++){
                const a = points[j][i], b = points[j][i + 1], c = points[j + 1][i], d = points[j + 1][i + 1];
                if(j % 2){ face(a, b, c); face(b, d, c); }
                else { face(a, d, c); face(a, b, d); }
            }
        }
        const geometry = new THREE.InstancedBufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
        geometry.setAttribute('look', new THREE.Float32BufferAttribute(looks, 2));
        const offsets = [];
        for(let i = 0; i < MAX_TILES; i++) offsets.push(i * PERIOD);
        geometry.setAttribute('tile', new THREE.InstancedBufferAttribute(new Float32Array(offsets), 1));
        this.ground = geometry;

        return new THREE.Mesh(geometry, new THREE.ShaderMaterial({
            extensions: { derivatives: true },
            uniforms: { ...shared, sand: colours.sand, grassNear: colours.grassNear, grassFar: colours.grassFar },
            vertexShader: `
                attribute vec2 look;
                attribute float tile;
                uniform vec3 sand;
                uniform vec3 grassNear;
                uniform vec3 grassFar;
                uniform vec3 haze;
                varying vec3 vColour;
                varying vec3 vSand;
                varying vec2 vBeach;
                varying vec3 vAt;
                ${WORLD_GLSL}
                void main(){
                    vec4 p = modelMatrix * vec4(position + vec3(tile, 0.0, 0.0), 1.0);
                    float far = smoothstep(-1200.0, -8000.0, p.z);
                    vec3 c = mix(grassNear, grassFar, far);
                    c *= 0.95 + 0.09 * look.y;
                    vBeach = vec2(look.x, 26.0 + 40.0 * far);
                    float light = dot(normalize(normal), normalize(vec3(-0.36, 0.62, 0.70)));
                    float lit = mix(0.66, 0.44, uSpace) + mix(0.40, 0.66, uSpace) * smoothstep(-0.2, 1.0, light);
                    vAt = vec3(p.xz, 1.0);
                    p.xyz = bend(p.xyz);
                    float fade = hazeAt(p.z);
                    vAt.z -= fade;
                    vColour = mix(c * lit, haze, fade);
                    vSand = mix(sand * (0.4 + 0.6 * lit), haze, fade);
                    gl_Position = projectionMatrix * viewMatrix * p;
                }
            `,
            fragmentShader: `
                varying vec3 vColour;
                varying vec3 vSand;
                varying vec2 vBeach;
                varying vec3 vAt;
                uniform float uSpace;
                ${CRATER_GLSL}
                void main(){
                    float soft = fwidth(vBeach.x) * 0.75 + 0.01;
                    float grass = smoothstep(-soft, soft, vBeach.x - vBeach.y);
                    vec3 c = mix(vSand, vColour, max(grass, uSpace));
                    if(uSpace > 0.0) c += craters(vAt.xy) * uSpace * vAt.z;
                    gl_FragColor = vec4(c, 1.0);
                }
            `
        }));
    }

    buildTrees(shared, { colours }, mobile){
        const box = (w, h, d, r) => roundedBox(w, h, d, r, 1);
        const boxy = assemble([
            { geometry: box(26, 90, 26, 6), part: 0, at: [0, 35, 0] },
            { geometry: box(150, 100, 120, 24), part: 1, at: [0, 125, 0] },
            { geometry: box(100, 76, 90, 20), part: 1, at: [14, 190, 0] },
        ]);
        const cone = (r, h, y) => {
            const g = new THREE.ConeBufferGeometry(r, h, 6);
            g.translate(0, y, 0);
            return { geometry: g, part: 1, flat: true };
        };
        const pine = assemble([
            { geometry: box(22, 70, 22, 5), part: 0, at: [0, 25, 0] },
            cone(78, 110, 105), cone(62, 95, 165), cone(42, 80, 220),
        ]);

        const taken = [];
        const crowded = at => taken.some(t => Math.hypot(t.x - at.x, (t.z - at.z) * 0.7) < 105 * (t.size + at.size) / 2);
        [[boxy, colours.leafB], [pine, colours.leafA]].forEach(([geometry, leaf]) => {
            const spots = [];
            TREES.forEach(({ count, z, size }) => {
                const wanted = Math.round(count * (mobile ? 0.5 : 1));
                for(let i = 0, tries = 0; i < wanted && tries < 4000; tries++){
                    const at = { x: this.random() * PERIOD, z: between(z, this.random()) };
                    at.y = this.heightAt(at.x, at.z);
                    if(at.y < 70 || at.y > 0.94 * 1650) continue;
                    // Trees stand in clumps rather than an even sprinkle.
                    if(Math.sin(at.x * 0.0031) + Math.sin(at.x * 0.0013 + at.z * 0.002) < 0.1 && this.random() > 0.12) continue;
                    at.size = between(size, this.random());
                    if(crowded(at)) continue;
                    taken.push(at);
                    at.turn = (this.random() - 0.5) * 1.2;
                    at.tint = 0.88 + 0.2 * this.random();
                    spots.push(at);
                    i++;
                }
            });
            const mesh = new THREE.InstancedMesh(geometry, sceneryMaterial(shared, [colours.trunk, leaf]), spots.length * MAX_TILES);
            const dummy = new THREE.Object3D();
            const tints = [];
            for(let tile = 0; tile < MAX_TILES; tile++){
                spots.forEach((at, i) => {
                    dummy.position.set(at.x + tile * PERIOD, at.y - 8, at.z);
                    dummy.rotation.y = at.turn;
                    dummy.scale.set(at.size, at.size * (0.85 + 0.3 * at.tint), at.size);
                    dummy.updateMatrix();
                    mesh.setMatrixAt(tile * spots.length + i, dummy.matrix);
                    tints.push(at.tint);
                });
            }
            addTints(geometry, tints);
            mesh.userData.perTile = spots.length;
            this.meshes.push(mesh);
        });
    }

    update({ view }, space){
        // Only draw the tiles the camera can see at the far end of the land.
        const camera = view.camera;
        const reach = (camera.position.z - LAST_ROW) * view.width / 2 / (view.scale * camera.position.z) + 600;
        const first = Math.floor((camera.position.x - reach) / PERIOD);
        const last = Math.floor((camera.position.x + reach) / PERIOD);
        const tiles = Math.min(MAX_TILES, last - first + 1);
        this.group.position.x = first * PERIOD;
        this.ground.instanceCount = tiles;
        this.meshes.forEach(m => {
            if(!m.userData.perTile) return;
            m.count = tiles * m.userData.perTile;
            m.visible = space < 0.5;
        });
    }

    dispose(){
        this.scene.remove(this.group);
        this.meshes.forEach(m => { m.geometry.dispose(); m.material.dispose(); });
    }
}
