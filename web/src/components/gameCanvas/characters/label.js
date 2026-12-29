import * as THREE from 'three';
import { canvasTexture, makeCanvas } from './faces';
import { SEAT_COLOURS } from '../../../constants/seats';

const FONT = "'UnitBlock', 'Courier New', monospace";
const RESOLUTION = 4;
const NAME_HEIGHT = 22;         // label sizes are in screen pixels
const BAR_WIDTH = 54;
const BAR_HEIGHT = 7;

export const quad = new THREE.PlaneBufferGeometry(1, 1);

let fontReady = false;
if(typeof document !== "undefined" && document.fonts){
    document.fonts.load(`16px 'UnitBlock'`).then(() => { fontReady = true; }, () => { fontReady = true; });
} else {
    fontReady = true;
}

const BAR_VERTEX = `
    varying vec2 vAt;
    uniform vec2 uSize;
    void main(){
        vAt = position.xy * uSize;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`;

// Health with a pale "just lost" trail, and stamina underneath for the local
// players: yellow when there's enough for a boost, grey when there isn't.
const BAR_FRAGMENT = `
    varying vec2 vAt;
    uniform vec2 uSize;
    uniform float uHealth;
    uniform float uTrail;
    uniform float uStamina;
    uniform float uAlpha;
    float box(vec2 p, vec2 half_, float r){
        vec2 q = abs(p) - half_ + r;
        return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
    }
    vec4 bar(vec2 p, vec2 half_, float fill, float trail, vec3 colour){
        float inside = 1.0 - smoothstep(-0.4, 0.4, box(p, half_ - 1.4, half_.y - 1.4));
        float outside = 1.0 - smoothstep(-0.5, 0.5, box(p, half_, half_.y));
        float at = (p.x + half_.x - 1.4) / (2.0 * half_.x - 2.8);
        float edge = 0.5 / half_.x;
        vec3 c = vec3(0.22, 0.22, 0.3);
        c = mix(vec3(1.0, 0.95, 0.85), c, smoothstep(trail - edge, trail + edge, at));
        c = mix(colour * (p.y > 0.6 ? 1.12 : 0.95), c, smoothstep(fill - edge, fill + edge, at));
        return vec4(mix(vec3(0.11, 0.11, 0.16), c, inside), outside);
    }
    void main(){
        vec2 half_ = vec2(${(BAR_WIDTH / 2).toFixed(1)}, ${(BAR_HEIGHT / 2).toFixed(1)});
        vec3 health = uHealth > 0.6 ? vec3(0.35, 0.85, 0.35) : uHealth > 0.3 ? vec3(1.0, 0.72, 0.15) : vec3(1.0, 0.28, 0.25);
        vec4 c = bar(vAt - vec2(0.0, uStamina < 0.0 ? 0.0 : 3.5), half_, uHealth, uTrail, health);
        if(uStamina >= 0.0){
            vec3 stamina = uStamina >= 0.6 ? vec3(1.0, 0.82, 0.25) : vec3(0.62, 0.58, 0.55);
            vec4 s = bar(vAt + vec2(0.0, 3.5), vec2(half_.x, 2.8), uStamina, uStamina, stamina);
            c = vAt.y < 0.4 ? s : c;
        }
        gl_FragColor = vec4(c.rgb, c.a * uAlpha);
    }`;

// Name and bars floating over a player at a constant size on screen.
class Label {
    constructor(parent){
        this.parent = parent;
        this.group = new THREE.Group();
        this.canvas = makeCanvas(8);
        this.texture = canvasTexture(this.canvas);
        this.texture.premultiplyAlpha = false;
        this.name = new THREE.Mesh(quad, new THREE.MeshBasicMaterial({
            map: this.texture, transparent: true, depthTest: false, depthWrite: false
        }));
        this.bars = new THREE.Mesh(quad, new THREE.ShaderMaterial({
            transparent: true, depthTest: false, depthWrite: false,
            uniforms: {
                uSize: { value: new THREE.Vector2(BAR_WIDTH + 2, 16) },
                uHealth: { value: 1 },
                uTrail: { value: 1 },
                uStamina: { value: -1 },
                uAlpha: { value: 1 }
            },
            vertexShader: BAR_VERTEX,
            fragmentShader: BAR_FRAGMENT
        }));
        this.group.add(this.name, this.bars);
        parent.add(this.group);
        this.trail = 1;
    }

    write(text, seat){
        if(this.text === text && this.seat === seat && this.styled === fontReady) return;
        this.text = text;
        this.seat = seat;
        this.styled = fontReady;
        const ctx = this.canvas.getContext('2d');
        const font = `bold ${15 * RESOLUTION}px ${FONT}`;
        ctx.font = font;
        this.width = Math.ceil(ctx.measureText(text).width / RESOLUTION) + 10;
        // WebGL 1 squashes textures that aren't powers of two, so draw at full
        // size in the corner of one that is and show only that part.
        const width = this.width * RESOLUTION, height = NAME_HEIGHT * RESOLUTION;
        this.canvas.width = THREE.MathUtils.ceilPowerOfTwo(width);
        this.canvas.height = THREE.MathUtils.ceilPowerOfTwo(height);
        this.texture.repeat.set(width / this.canvas.width, height / this.canvas.height);
        this.texture.offset.set(0, 1 - this.texture.repeat.y);
        ctx.font = font;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        ctx.lineWidth = 5 * RESOLUTION;
        ctx.strokeStyle = '#1c1c28';
        ctx.strokeText(text, width / 2, height / 2);
        ctx.fillStyle = SEAT_COLOURS[seat] || '#ffffff';
        ctx.fillText(text, width / 2, height / 2);
        this.texture.dispose();
        this.texture.needsUpdate = true;
        // Your own label always sits on top of the crowd.
        this.name.renderOrder = this.bars.renderOrder = seat >= 0 ? 1002 : 1000;
    }

    update(x, y, player, seat, frame, fade = 1){
        this.group.visible = frame.showGui && !!player.name;
        if(!this.group.visible) return;
        const { view, dt } = frame;
        const mine = seat >= 0;
        this.write(player.name, seat);
        // Constant pixels when zoomed out, growing gently when zoomed in.
        const pixel = this.pixel = THREE.MathUtils.clamp(0.7 + view.scale * 0.3, 0.8, 1.35) / view.scale;
        this.group.quaternion.copy(view.camera.quaternion);
        this.group.scale.setScalar(pixel);
        this.group.position.set(x, y, 0);
        const alive = player.alive;
        this.name.scale.set(this.width, NAME_HEIGHT, 1);
        this.name.position.y = alive ? (mine ? 26 : 22) : 12;
        this.name.material.opacity = fade;
        this.bars.visible = alive;
        this.bars.scale.set(BAR_WIDTH + 2, 16, 1);
        this.bars.position.y = 8;

        const health = THREE.MathUtils.clamp(player.health / 100, 0, 1);
        this.trail = health > this.trail ? health : Math.max(health, this.trail - dt * 0.5);
        const u = this.bars.material.uniforms;
        u.uHealth.value = health;
        u.uTrail.value = this.trail;
        u.uStamina.value = mine ? 1 - THREE.MathUtils.clamp(player.boostCooldown / 100, 0, 1) : -1;
    }

    dispose(){
        this.parent.remove(this.group);
        this.texture.dispose();
        this.name.material.dispose();
        this.bars.material.dispose();
    }
}

export default Label;
