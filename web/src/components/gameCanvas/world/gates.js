import * as THREE from 'three';
import { PALETTE } from '../constants';
import Pointer from '../pointer';
import Builder from './builder';

const BEHIND = -70;             // stands behind the players, like the zone
const TALLEST = 430;            // of the posts; the light goes on up
const POST = 16;
const CLOTH = 74;               // height of the banner
const NEXT = new THREE.Color(PALETTE.halo);
const LATER = new THREE.Color(0xffffff);
const DONE = new THREE.Color(0x6d7787);
const INK = new THREE.Color(PALETTE.ink);
const WHITE = new THREE.Color(0xffffff);

const vertexShader = 'varying vec2 vAt; void main(){ vAt = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const fragmentShader = `
    varying vec2 vAt;
    uniform vec3 colour;
    uniform float strength;
    uniform float uTime;
    void main(){
        float up = pow(1.0 - vAt.y, 0.8);
        float bands = 0.8 + 0.2 * step(0.5, fract(vAt.y * 7.0 - uTime * 0.7));
        gl_FragColor = vec4(colour, strength * up * bands);
    }`;

// What a race goes through: a banner on two posts for each gate, chequered at the end
// of a lap. The next one is lit up, and pointed at when it's off screen.
export default class Gates {
    constructor(parent){
        this.parent = parent;
        this.pointer = new Pointer(parent);
        this.plane = new THREE.PlaneBufferGeometry(1, 1).translate(0, 0.5, 0);
        this.time = { value: 0 };
        this.gates = [];
        this.level = null;
        this.count = 0;
    }

    update(frame){
        const { level, players, time, dt } = frame;
        const count = level && level.gates ? level.gates.length : 0;
        if(this.level !== level || this.count !== count || this.moved(level)){
            this.clear();
            this.level = level;
            this.count = count;
            for(let i = 0; i < count; i++){
                // Where they're coming from, so the arrows point the right way.
                const from = i ? level.gates[i - 1].x : level.laps > 1 ? level.gates[count - 1].x : -Infinity;
                this.gates.push(this.build(level.gates[i], i === count - 1, level.gates[i].x < from ? -1 : 1));
            }
        }
        if(!count) return this.pointer.hide();
        this.time.value = time;

        // Whoever's furthest on, if there are several people here.
        const me = players.filter(({ seat }) => seat >= 0)
            .reduce((best, one) => !best || (one.player.lives || 0) > (best.player.lives || 0) ? one : best, null);
        const passed = me ? me.player.lives || 0 : 0;
        const over = passed >= count * (level.laps || 1);
        const next = me && !over ? passed % count : -1;
        this.gates.forEach((gate, i) => {
            // Behind you on this lap, and not coming round again.
            const done = !!me && next !== i && (over || (i < next && passed + count >= count * (level.laps || 1)));
            const colour = i === next ? NEXT : done ? DONE : LATER;
            const blend = 1 - Math.exp(-dt * 9);
            gate.paint.color.lerp(colour, blend);
            gate.paint.emissive.copy(gate.paint.color).multiplyScalar(i === next ? 0.35 + 0.15 * Math.sin(time * 5) : 0.05);
            gate.glow.uniforms.colour.value.copy(gate.paint.color);
            const { strength } = gate.glow.uniforms;
            strength.value += ((i === next ? 0.75 : done ? 0 : 0.14) - strength.value) * blend;
            // Pops as somebody gets through it.
            if(this.passed !== undefined && passed > this.passed && (this.passed % count) === i) gate.pop = 1;
            gate.pop *= Math.exp(-dt * 5);
            gate.banner.scale.setScalar(1 + 0.45 * gate.pop);
            gate.banner.rotation.x = Math.sin(time * 1.8 + i) * 0.06;
        });
        this.passed = passed;

        if(next < 0) return this.pointer.hide();
        const { x, y, width, height } = level.gates[next];
        const tall = Math.min(height, TALLEST);
        this.pointer.update(frame, x + width / 2, y + height - tall / 2, width, tall);
    }

    // Levels are made afresh every round, but in case one changes in place.
    moved(level){
        return this.gates.some((gate, i) => gate.x !== level.gates[i].x || gate.y !== level.gates[i].y);
    }

    build({ x, y, width, height }, finish, way){
        const tall = Math.min(height, TALLEST), wide = width + POST;
        const group = new THREE.Group();
        group.position.set(x + width / 2, -(y + height), BEHIND);
        const paint = new THREE.MeshPhongMaterial({ color: LATER, specular: 0x444444, vertexColors: true });

        const frame = new Builder();
        [-1, 1].forEach(side => {
            frame.box(side * wide / 2, tall / 2, 0, POST, tall, POST, WHITE, 4);
            frame.box(side * wide / 2, 9, 0, POST + 18, 18, POST + 18, WHITE, 5);
        });
        const posts = new THREE.Mesh(frame.build(), paint);

        const cloth = new Builder();
        const w = wide + 34;
        if(finish){
            const across = 8, down = 4;
            for(let i = 0; i < across; i++) for(let j = 0; j < down; j++){
                cloth.box((i + 0.5) * w / across - w / 2, -(j + 0.5) * CLOTH / down, 0, w / across, CLOTH / down, 10, (i + j) % 2 ? INK : WHITE, 0.5);
            }
        } else {
            cloth.box(0, -CLOTH / 2, 0, w, CLOTH, 10, WHITE, 4);
            // Arrows along it.
            const arrow = new THREE.Shape([[-9, -20], [9, 0], [-9, 20], [5, 20], [23, 0], [5, -20]].map(([px, py]) => new THREE.Vector2(px - 7, py)));
            const shape = new THREE.ExtrudeBufferGeometry(arrow, { depth: 3, bevelEnabled: false });
            [-1, 0, 1].forEach(i => cloth.add(shape, new THREE.Matrix4().makeRotationZ(way > 0 ? 0 : Math.PI).setPosition(i * 40, -CLOTH / 2, 5), INK));
            shape.dispose();
        }
        const banner = new THREE.Mesh(cloth.build(), paint);
        banner.position.set(0, tall + 8, 6);
        posts.castShadow = banner.castShadow = true;

        const glow = new THREE.ShaderMaterial({
            uniforms: { colour: { value: LATER.clone() }, strength: { value: 0 }, uTime: this.time },
            vertexShader, fragmentShader, transparent: true, depthWrite: false, side: THREE.DoubleSide
        });
        const curtain = new THREE.Mesh(this.plane, glow);
        curtain.scale.set(width, height, 1);
        curtain.position.z = -4;
        group.add(curtain, posts, banner);
        this.parent.add(group);
        return { x, y, group, paint, glow, posts, banner, pop: 0 };
    }

    clear(){
        this.gates.forEach(({ group, paint, glow, posts, banner }) => {
            this.parent.remove(group);
            [paint, glow, posts.geometry, banner.geometry].forEach(x => x.dispose());
        });
        this.gates = [];
        this.passed = undefined;
    }

    dispose(){
        this.clear();
        this.plane.dispose();
        this.pointer.dispose();
    }
}
