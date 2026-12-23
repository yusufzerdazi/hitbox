import * as THREE from 'three';
import { BufferGeometryUtils } from 'three/examples/jsm/utils/BufferGeometryUtils';

function paint(geometry, hex){
    const colour = new THREE.Color(hex);
    const count = geometry.attributes.position.count;
    const colours = new Float32Array(count * 3);
    for(let i = 0; i < count; i++) colours.set([colour.r, colour.g, colour.b], i * 3);
    geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
    return geometry;
}

// Comic "POW" shape: uneven spikes in stacked layers.
function burst(layers){
    const spikes = 11;
    const pieces = layers.map(([hex, size], layer) => {
        const shape = new THREE.Shape();
        for(let i = 0; i < spikes * 2; i++){
            const angle = i / (spikes * 2) * Math.PI * 2;
            const r = size * (i % 2 ? 0.56 : [1, 0.8, 0.94, 0.74][(i / 2) % 4]);
            const x = Math.cos(angle) * r, y = Math.sin(angle) * r;
            if(i) shape.lineTo(x, y); else shape.moveTo(x, y);
        }
        const g = new THREE.ExtrudeBufferGeometry(shape, { depth: 0.08, bevelEnabled: false });
        g.translate(0, 0, layer * 0.09);
        return paint(g, hex);
    });
    const merged = BufferGeometryUtils.mergeBufferGeometries(pieces);
    pieces.forEach(p => p.dispose());
    return merged;
}

const EACH = 8;

// Short-lived shapes that pop and go: comic bursts, shockwaves, water ripples.
export default class Flashes {
    constructor(scene){
        this.scene = scene;
        const ring = new THREE.RingBufferGeometry(0.80, 1, 40);
        const flat = new THREE.RingBufferGeometry(0.84, 1, 40);
        flat.rotateX(-Math.PI / 2);
        const solid = () => new THREE.MeshBasicMaterial({ vertexColors: true });
        const clear = () => new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
        this.kinds = {
            pow: this.build(burst([[0xff7a1a, 1], [0xffd23f, 0.78], [0xffffff, 0.48]]), solid),
            tap: this.build(burst([[0xffffff, 1], [0xfff1b8, 0.62]]), solid),
            fire: this.build(burst([[0xe8361b, 1], [0xff9d1f, 0.78], [0xfff0a0, 0.48]]), solid),
            ring: this.build(ring, clear),
            ripple: this.build(flat, clear),
        };
    }

    build(geometry, material){
        const slots = [];
        for(let i = 0; i < EACH; i++){
            const mesh = new THREE.Mesh(geometry, material());
            mesh.visible = false;
            this.scene.add(mesh);
            slots.push({ mesh, age: 1, life: 0 });
        }
        return { slots, next: 0, geometry };
    }

    pop(kind, x, y, z, size, life, colour, delay = 0){
        const pool = this.kinds[kind];
        const slot = pool.slots[pool.next];
        pool.next = (pool.next + 1) % EACH;
        slot.mesh.position.set(x, y, z);
        slot.mesh.rotation.z = kind === "ripple" ? 0 : Math.random() * 6;
        if(colour !== undefined) slot.mesh.material.color.set(colour);
        slot.size = size;
        slot.life = life;
        slot.age = -delay;
        slot.spin = kind === "ripple" || kind === "ring" ? 0 : (Math.random() - 0.5) * 3;
        return slot;
    }

    update(dt){
        for(const kind in this.kinds){
            const { slots } = this.kinds[kind];
            const spreads = kind === "ring" || kind === "ripple";
            for(let i = 0; i < slots.length; i++){
                const s = slots[i];
                if(s.age >= s.life) continue;
                s.age += dt;
                const t = s.age / s.life;
                s.mesh.visible = t > 0 && t < 1;
                if(!s.mesh.visible) continue;
                if(spreads){
                    s.mesh.scale.setScalar(s.size * (0.15 + 0.85 * (1 - (1 - t) * (1 - t))));
                    s.mesh.material.opacity = 0.9 * (1 - t);
                } else {
                    // Snap open past full size, settle, then snap shut.
                    const open = t < 0.25 ? 1.18 * t / 0.25 : t < 0.45 ? 1.18 - 0.18 * (t - 0.25) / 0.2 : 1 - Math.pow((t - 0.45) / 0.55, 2);
                    const size = Math.max(0.001, s.size * open);
                    s.mesh.scale.set(size, size, 30);
                    s.mesh.rotation.z += s.spin * dt;
                }
            }
        }
    }

    dispose(){
        for(const kind in this.kinds){
            const { slots, geometry } = this.kinds[kind];
            slots.forEach(({ mesh }) => { this.scene.remove(mesh); mesh.material.dispose(); });
            geometry.dispose();
        }
    }
}
