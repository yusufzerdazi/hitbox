import * as THREE from 'three';
import { GROUND_BACK } from '../constants';
import { roundedBox } from '../backdrop/shapes';
import { between } from './random';

const FRONT = 96;               // towards the camera, in front of players
const BACK = -300;
const ROWS = 90;
const BULGE = 22;               // the profile from the side panel round to the leading edge
const EMBERS = 60;

// The front is an avalanche of tumbling blocks: white-hot at the very edge,
// cooling to rock behind it. `back` is how far behind the edge they ride.
const BLOCKS = [
    { colour: 0xffe98a, glow: 0x8a6a10, count: 34, size: [40, 84], back: [0, 8], z: [-70, 50], speed: [120, 260] },
    { colour: 0xffa21f, glow: 0x7a3a00, count: 30, size: [60, 120], back: [8, 44], z: [-90, 60], speed: [70, 190] },
    { colour: 0xf2491f, glow: 0x5a1000, count: 26, size: [80, 150], back: [40, 110], z: [-60, 40], speed: [50, 130] },
    { colour: 0x4a1a2a, glow: 0x100006, count: 16, size: [30, 78], back: [8, 90], z: [-50, 74], speed: [90, 230] },
];

const NOISE = `
    float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p){
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
    }
`;

// reach: distance behind the leading edge (0 = the edge itself).
// The surface only ever moves BEHIND the edge, so what you see is what kills.
const VERTEX = `
    uniform float uTime;
    attribute float reach;
    varying vec3 vWorld;
    varying float vReach;
    ${NOISE}
    void main(){
        vec4 world = modelMatrix * vec4(position, 1.0);
        float churn = noise(vec2(world.y * 0.011 - uTime * 1.3, world.z * 0.012 + uTime * 0.7));
        float licks = noise(vec2(world.y * 0.034 + uTime * 2.6, world.z * 0.03));
        float edge = smoothstep(260.0, 0.0, reach);
        world.x -= edge * (16.0 + 26.0 * churn + 12.0 * licks);
        world.z += (1.0 - edge) * 22.0 * (churn - 0.5);
        vWorld = world.xyz;
        vReach = reach;
        gl_Position = projectionMatrix * viewMatrix * world;
    }
`;

const FRAGMENT = `
    uniform float uTime;
    uniform float uEdge;
    varying vec3 vWorld;
    varying float vReach;
    ${NOISE}
    void main(){
        // Long streams dragged backwards by the charge.
        float behind = uEdge - vWorld.x;
        vec2 p = vec2(behind * 0.0016 - uTime * 0.5, vWorld.y * 0.0062);
        float warp = noise(vec2(behind * 0.002 - uTime * 0.3, vWorld.y * 0.003 + uTime * 0.12));
        p.y += warp * 1.6;
        float n = 0.62 * noise(p) + 0.38 * noise(p * vec2(2.3, 2.6) - vec2(uTime * 0.6, 0.0));
        float heat = n * 0.62 + 0.75 * exp(-vReach * 0.0052) - 0.04;
        // Crisp cartoon bands instead of a smooth ramp.
        vec3 colour = vec3(0.30, 0.04, 0.10);
        colour = mix(colour, vec3(0.60, 0.09, 0.10), smoothstep(0.26, 0.275, heat));
        colour = mix(colour, vec3(0.90, 0.25, 0.07), smoothstep(0.42, 0.435, heat));
        colour = mix(colour, vec3(0.97, 0.60, 0.05), smoothstep(0.58, 0.595, heat));
        colour = mix(colour, vec3(1.0, 0.86, 0.25), smoothstep(0.80, 0.815, heat));
        colour = mix(colour, vec3(1.0, 0.98, 0.78), smoothstep(1.0, 1.015, heat));
        gl_FragColor = vec4(colour, 1.0);
    }
`;

const GLOW_FRAGMENT = `
    varying vec2 vUv;
    uniform float uTime;
    void main(){
        float fall = 1.0 - vUv.x;
        float flicker = 0.9 + 0.1 * sin(uTime * 9.0 + vUv.y * 20.0);
        gl_FragColor = vec4(1.0, 0.45, 0.08, fall * fall * 0.62 * flicker);
    }
`;

// Death Wall mode's lethal front: everything left of `edge` (game x) is gone.
class DeathWall {
    constructor(parent){
        this.group = new THREE.Group();
        this.group.visible = false;
        parent.add(this.group);
        this.uniforms = { uTime: { value: 0 }, uEdge: { value: 0 } };

        this.surface = new THREE.Mesh(this.buildSurface(), new THREE.ShaderMaterial({
            uniforms: this.uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT, side: THREE.DoubleSide
        }));
        this.glow = new THREE.Mesh(new THREE.PlaneBufferGeometry(1, 1), new THREE.ShaderMaterial({
            uniforms: this.uniforms, fragmentShader: GLOW_FRAGMENT, transparent: true, depthWrite: false,
            vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }'
        }));
        this.surface.frustumCulled = this.glow.frustumCulled = false;
        this.group.add(this.surface, this.glow);

        this.blockGeometry = roundedBox(1, 1, 1, 0.24, 1);
        this.blocks = BLOCKS.map(kind => {
            const mesh = new THREE.InstancedMesh(this.blockGeometry, new THREE.MeshLambertMaterial({ color: kind.colour, emissive: kind.glow }), kind.count);
            mesh.frustumCulled = false;
            this.group.add(mesh);
            const pick = range => between(Math.random, range[0], range[1]);
            return {
                mesh, seeds: Array.from({ length: kind.count }, (_, i) => ({
                    size: pick(kind.size), back: pick(kind.back), z: pick(kind.z), speed: pick(kind.speed),
                    offset: (i + Math.random()) / kind.count, spin: between(Math.random, -2.4, 2.4), phase: Math.random() * 6
                }))
            };
        });
        this.face = this.buildFace();
        this.group.add(this.face.group);
        this.gaze = 0;
        this.embers = new THREE.InstancedMesh(new THREE.BoxBufferGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xffc23a }), EMBERS);
        this.emberState = Array.from({ length: EMBERS }, () => ({ life: 0, span: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, size: 0 }));
        this.embers.frustumCulled = false;
        this.group.add(this.embers);
        this.dummy = new THREE.Object3D();
        this.edge = null;
    }

    // A sheet bent like a wave: a flat side facing the camera, rolling round to
    // the leading edge at z = 0, then away to the back. Unit height, scaled to
    // the view every frame.
    buildSurface(){
        const profile = [[-1, FRONT, 9000]];
        for(let x = 1400; x > 160; x -= 160) profile.push([-x, FRONT, x]);
        for(let i = 0; i <= BULGE; i++){
            const a = Math.PI / 2 * (1 - i / BULGE);
            profile.push([-130 * (1 - Math.cos(a)), FRONT * Math.sin(a), 130 * (1 - Math.cos(a))]);
        }
        for(let i = 1; i <= 8; i++) profile.push([-90 * (i / 8) * (i / 8), BACK * i / 8, 90 * (i / 8)]);
        profile[0][0] = -9000;
        const positions = [], reach = [], indices = [], n = profile.length;
        for(let row = 0; row <= ROWS; row++){
            profile.forEach(([x, z, r]) => {
                positions.push(x, row / ROWS - 0.5, z);
                reach.push(r);
            });
        }
        for(let row = 0; row < ROWS; row++) for(let i = 0; i + 1 < n; i++){
            const a = row * n + i, b = a + n;
            indices.push(a, a + 1, b, a + 1, b + 1, b);
        }
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geometry.setAttribute('reach', new THREE.Float32BufferAttribute(reach, 1));
        geometry.setIndex(indices);
        return geometry;
    }

    update({ dt, time, level, view, players }){
        const target = level && level.deathWallX;
        this.group.visible = typeof target === "number";
        if(!this.group.visible){
            this.edge = null;
            return;
        }
        // Same easing as the players, so the gap between them stays honest.
        if(this.edge === null || Math.abs(target - this.edge) > 600) this.edge = target;
        else this.edge += (target - this.edge) * (1 - Math.exp(-dt * 40));

        const edge = this.edge;
        const height = (view.bottom - view.top) * 1.7 + 700, middle = -view.y;
        // Off screen: nothing to animate.
        if(edge < view.left - 700){
            this.group.visible = false;
            return;
        }
        this.uniforms.uTime.value = time;
        this.uniforms.uEdge.value = edge;
        this.surface.position.set(edge, middle, 0);
        this.surface.scale.set(1, height, 1);
        this.glow.position.set(edge + 140, middle, GROUND_BACK - 20);
        this.glow.scale.set(420, height, 1);
        this.moveBlocks(time, edge, middle, height);
        this.moveFace(dt, time, edge, view, players);
        this.moveEmbers(dt, edge, view);
    }

    moveBlocks(time, edge, middle, height){
        this.blocks.forEach(({ mesh, seeds }) => {
            for(let i = 0; i < seeds.length; i++){
                const seed = seeds[i];
                // Climb the front forever, wrapping within the visible height.
                const travel = seed.offset * height + time * seed.speed;
                const y = middle - height / 2 + ((travel - middle) % height + height) % height;
                const size = seed.size * (1 + 0.12 * Math.sin(time * 5 + seed.phase));
                const depth = seed.z > 0 ? 130 * (1 - Math.sqrt(1 - (seed.z / FRONT) * (seed.z / FRONT))) : 0;
                // A turning block reaches roughly 0.6 of its size from its centre.
                this.dummy.position.set(edge - depth - seed.back - size * 0.6, y, seed.z);
                this.dummy.rotation.set(time * seed.spin * 0.7 + seed.phase, seed.phase, time * seed.spin);
                this.dummy.scale.setScalar(size);
                this.dummy.updateMatrix();
                mesh.setMatrixAt(i, this.dummy.matrix);
            }
            mesh.instanceMatrix.needsUpdate = true;
        });
    }

    // Furious eyes and a jagged mouth on the side facing the camera.
    buildFace(){
        const shape = points => new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
        const eye = [[-1, 0.72], [1, 0.05], [0.8, -0.5], [0.1, -0.72], [-0.7, -0.45]];
        const outline = [[-1.25, 1.05], [1.3, 0.2], [1.02, -0.72], [0.12, -1], [-0.95, -0.68]];
        const teeth = [[-1.5, 0.5], [-0.9, 0.12], [-0.45, 0.34], [0, 0.02], [0.45, 0.34], [0.9, 0.12], [1.5, 0.5],
            [1.05, -0.42], [0.7, -0.2], [0.35, -0.56], [0, -0.28], [-0.35, -0.56], [-0.7, -0.2], [-1.05, -0.42]];
        const gum = [[-1.8, 0.86], [0, 0.4], [1.8, 0.86], [1.2, -0.62], [0, -0.92], [-1.2, -0.62]];
        const dark = new THREE.MeshBasicMaterial({ color: 0x2b0711, side: THREE.DoubleSide });
        const hot = new THREE.MeshBasicMaterial({ color: 0xfff3b0, side: THREE.DoubleSide });
        const geometries = [];
        const part = (points, material, z, parent, x = 0, y = 0, scale = 1, flip = 1) => {
            const geometry = new THREE.ShapeBufferGeometry(shape(points));
            geometries.push(geometry);
            const mesh = new THREE.Mesh(geometry, material);
            mesh.position.set(x, y, z);
            mesh.scale.set(scale * flip, scale, 1);
            parent.add(mesh);
            return mesh;
        };
        const group = new THREE.Group(), mouth = new THREE.Group(), pupils = [];
        [-1, 1].forEach(side => {
            const socket = new THREE.Group();
            socket.position.set(side * 82, 46, 0);
            socket.scale.x = -side;
            group.add(socket);
            part(outline, dark, 0, socket, 0, 0, 56);
            part(eye, hot, 2, socket, 0, 0, 56);
            const pupil = part([[-0.6, 1], [0.6, 1], [1, 0], [0.6, -1], [-0.6, -1], [-1, 0]], dark, 4, socket, 0, -8, 14);
            pupils.push({ mesh: pupil, side });
        });
        part(gum, dark, 0, mouth, 0, 0, 62);
        part(teeth, hot, 2, mouth, 0, 0, 62);
        mouth.position.y = -84;
        group.add(mouth);
        return { group, mouth, pupils, dispose: () => { geometries.forEach(g => g.dispose()); dark.dispose(); hot.dispose(); } };
    }

    moveFace(dt, time, edge, view, players){
        // Watch whoever is closest to being caught.
        let prey = null;
        for(let i = 0; i < players.length; i++){
            const p = players[i];
            if(p.player.alive && !p.player.type && p.x > edge - 100 && (!prey || p.x < prey.x)) prey = p;
        }
        const goal = prey ? THREE.MathUtils.clamp(-prey.y + 60, -view.bottom + 160, -view.top - 160) : -view.y;
        this.gaze = Math.abs(goal - this.gaze) > 3000 ? goal : this.gaze + (goal - this.gaze) * (1 - Math.exp(-dt * 2.5));
        const near = prey ? THREE.MathUtils.clamp(1 - (prey.x - edge) / 900, 0, 1) : 0;
        const { group, mouth, pupils } = this.face;
        const scale = 1.15 + near * 0.35 + 0.04 * Math.sin(time * 7);
        group.position.set(edge - 300 + near * 40, this.gaze + 8 * Math.sin(time * 3), FRONT + 64);
        group.scale.setScalar(scale);
        group.rotation.z = 0.05 * Math.sin(time * 2.3);
        mouth.scale.y = 0.55 + near * 0.75 + 0.2 * Math.abs(Math.sin(time * (4 + near * 8)));
        pupils.forEach(({ mesh, side }) => { mesh.position.x = -side * 18; });
    }

    moveEmbers(dt, edge, view){
        for(let i = 0; i < EMBERS; i++){
            const ember = this.emberState[i];
            ember.life -= dt;
            if(ember.life <= 0){
                ember.life = ember.span = between(Math.random, 0.5, 1.4);
                ember.x = edge - 10;
                ember.y = -between(Math.random, view.top, view.bottom);
                ember.z = Math.random() > 0.3 ? between(Math.random, -160, -40) : between(Math.random, 50, 90);
                ember.vx = between(Math.random, 500, 1150);
                ember.vy = between(Math.random, 40, 360);
                ember.size = between(Math.random, 5, 13);
            }
            ember.x += ember.vx * dt;
            ember.y += ember.vy * dt;
            ember.vx *= Math.exp(-dt * 1.2);
            this.dummy.position.set(ember.x, ember.y, ember.z);
            this.dummy.rotation.set(0, 0, ember.life * 5);
            this.dummy.scale.setScalar(ember.size * ember.life / ember.span + 0.001);
            this.dummy.updateMatrix();
            this.embers.setMatrixAt(i, this.dummy.matrix);
        }
        this.embers.instanceMatrix.needsUpdate = true;
    }

    dispose(){
        this.group.parent.remove(this.group);
        [this.surface, this.glow, this.embers].forEach(m => { m.geometry.dispose(); m.material.dispose(); });
        this.blocks.forEach(({ mesh }) => mesh.material.dispose());
        this.blockGeometry.dispose();
        this.face.dispose();
    }
}

export default DeathWall;
