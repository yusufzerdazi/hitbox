import * as THREE from 'three';
import { PALETTE } from '../constants';
import Pointer from '../pointer';
import Builder from './builder';

const BEHIND = -70;             // the curtain hangs behind the players
const BELOW = 90;               // how far the zone reaches under its ground
const BEAM = 2600;
const IDLE = new THREE.Color(PALETTE.halo);

const fade = (power, top) => `
    varying vec2 vAt;
    uniform vec3 colour;
    uniform float strength;
    uniform float uTime;
    void main(){
        float up = pow(1.0 - vAt.y, ${power.toFixed(1)});
        float bands = 0.85 + 0.15 * step(0.5, fract(vAt.y * ${top.toFixed(1)} - uTime * 0.5));
        float edge = 1.0 - pow(abs(vAt.x * 2.0 - 1.0), 6.0) * 0.35;
        gl_FragColor = vec4(colour, strength * up * bands * edge);
    }`;

// The hill in King of the Hill: posts, a curtain and a beam of light in the king's
// colour with a crown on top, and a pointer to it when it's off screen.
export default class Zone {
    constructor(parent){
        this.parent = parent;
        this.group = new THREE.Group();
        this.colour = { value: IDLE.clone() };
        this.time = { value: 0 };
        const curtain = (power, strength, bands) => new THREE.ShaderMaterial({
            uniforms: { colour: this.colour, uTime: this.time, strength: { value: strength } },
            vertexShader: 'varying vec2 vAt; void main(){ vAt = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
            fragmentShader: fade(power, bands), transparent: true, depthWrite: false, side: THREE.DoubleSide
        });
        this.plane = new THREE.PlaneBufferGeometry(1, 1).translate(0, 0.5, 0);
        this.curtain = new THREE.Mesh(this.plane, curtain(0.5, 0.85, 5));
        this.beam = new THREE.Mesh(this.plane, curtain(1.6, 0.26, 14));
        this.solid = new THREE.MeshPhongMaterial({ color: 0xffffff, specular: 0x444444 });
        this.gold = new THREE.MeshPhongMaterial({ color: PALETTE.halo, emissive: 0x9a6200, specular: 0xffffff, shininess: 80 });
        this.box = new THREE.BoxBufferGeometry(1, 1, 1);
        this.posts = [-1, 1].map(() => new THREE.Mesh(this.box, this.solid));
        this.crownShape = buildCrown();
        this.crown = new THREE.Mesh(this.crownShape, this.gold);
        this.group.add(this.beam, this.curtain, ...this.posts, this.crown);
        this.group.visible = false;

        parent.add(this.group);
        this.pointer = new Pointer(parent);
        this.grown = 0;
    }

    update(frame){
        const { level, time, dt, view } = frame;
        const zone = level && level.zone;
        this.group.visible = !!zone;
        if(!zone) return this.pointer.hide();
        this.time.value = time;
        if(this.x !== zone.x || this.y !== zone.y){
            // Shoots up wherever it lands.
            this.x = zone.x;
            this.y = zone.y;
            this.grown = 0;
        }
        this.grown = Math.min(1, this.grown + dt * 2.2);
        const rise = 1 - Math.pow(1 - this.grown, 3);
        if(zone.colour) this.colour.value.lerp(this.king(zone.colour), 1 - Math.exp(-dt * 10));
        else this.colour.value.lerp(IDLE, 1 - Math.exp(-dt * 10));
        this.solid.color.copy(this.colour.value);
        this.solid.emissive.copy(this.colour.value).multiplyScalar(0.35);

        const { width } = zone, x = zone.x + width / 2;
        const height = zone.height, foot = -(zone.y + zone.height);
        this.group.position.set(x, foot, 0);
        this.curtain.position.z = this.beam.position.z = BEHIND;
        this.curtain.scale.set(width, height * rise, 1);
        this.beam.position.y = BELOW;
        this.beam.position.z = BEHIND - 4;
        this.beam.scale.set(width * 0.55, BEAM * rise, 1);
        this.posts.forEach((post, i) => {
            post.position.set((i ? 1 : -1) * width / 2, height * rise / 2, BEHIND);
            post.scale.set(12, height * rise, 12);
        });
        const size = Math.max(1, 0.6 / view.scale);
        this.crown.position.set(0, height * rise + 34 * size + Math.sin(time * 2.4) * 6, BEHIND);
        this.crown.rotation.y = time * 1.3;
        this.crown.scale.setScalar(size * (0.4 + 0.6 * rise));

        this.pointer.update(frame, x, zone.y + height / 2, width, height);
    }

    king(colour){
        if(this.named !== colour){
            this.named = colour;
            this.named_ = new THREE.Color(colour);
        }
        return this.named_;
    }

    dispose(){
        this.parent.remove(this.group);
        this.pointer.dispose();
        [this.plane, this.box, this.crownShape, this.solid, this.gold, this.curtain.material, this.beam.material].forEach(x => x.dispose());
    }
}

// A ring of blocks with five points.
function buildCrown(){
    const builder = new Builder();
    const white = new THREE.Color(0xffffff);
    const sides = 10;
    for(let i = 0; i < sides; i++){
        const a = i / sides * Math.PI * 2, tall = i % 2 ? 34 : 18;
        builder.box(Math.cos(a) * 24, tall / 2 - 10, Math.sin(a) * 24, 15, tall, 15, white, 3);
    }
    return builder.build();
}
