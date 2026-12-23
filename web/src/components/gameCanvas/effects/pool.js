import * as THREE from 'three';

function easeOut(t){
    return 1 - (1 - t) * (1 - t) * (1 - t);
}

// Lit by the stage like everything else, plus a per-instance colour and enough
// glow that small bits never go muddy in shade.
function bitMaterial(glow){
    const material = new THREE.MeshLambertMaterial({ color: 0xffffff });
    material.onBeforeCompile = shader => {
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nattribute vec3 tone;\nvarying vec3 vTone;')
            .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTone = tone;');
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vTone;')
            .replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( diffuse * vTone, opacity );')
            .replace('vec3 totalEmissiveRadiance = emissive;', `vec3 totalEmissiveRadiance = vTone * ${glow.toFixed(2)};`);
    };
    return material;
}

// Fixed set of solid particles drawn in one call. spawn() hands back a reused
// particle to fill in; the oldest is recycled when all are busy.
export default class Pool {
    constructor(scene, geometry, capacity, glow = 0.3){
        this.scene = scene;
        this.tone = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
        geometry.setAttribute('tone', this.tone);
        this.mesh = new THREE.InstancedMesh(geometry, bitMaterial(glow), capacity);
        this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.tone.setUsage(THREE.DynamicDrawUsage);
        this.mesh.frustumCulled = false;
        this.mesh.count = 0;
        scene.add(this.mesh);
        this.particles = [];
        for(let i = 0; i < capacity; i++){
            this.particles.push({ age: 1, life: 0, colour: new THREE.Color() });
        }
        this.next = 0;
        this.busy = false;
        this.dummy = new THREE.Object3D();
    }

    spawn(x, y, z, vx, vy, vz, size, life, colour){
        const p = this.particles[this.next];
        this.next = (this.next + 1) % this.particles.length;
        this.busy = true;
        p.x = x; p.y = y; p.z = z;
        p.vx = vx; p.vy = vy; p.vz = vz;
        p.sx = p.sy = p.sz = size;
        p.life = life;
        p.age = 0;
        p.gravity = 0;
        p.drag = 0;
        p.from = 1;             // starting scale, eases to 1
        p.shrink = 4;           // higher holds its size for longer
        p.spin = 0;
        p.rx = p.ry = p.rz = 0;
        p.floor = -Infinity;    // bounces here
        p.sink = -Infinity;     // vanishes here on the way down
        p.sway = 0;
        p.column = false;       // rises and falls from a fixed base
        p.colour.set(colour);
        return p;
    }

    update(dt){
        if(!this.busy) return;
        const { dummy, mesh, tone } = this;
        let n = 0;
        for(let i = 0; i < this.particles.length; i++){
            const p = this.particles[i];
            if(p.age >= p.life) continue;
            p.age += dt;
            if(p.age >= p.life) continue;
            const t = p.age / p.life;
            const slow = Math.exp(-p.drag * dt);
            p.vx *= slow; p.vy *= slow; p.vz *= slow;
            p.vy -= p.gravity * dt;
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.z += p.vz * dt;
            if(p.y < p.floor && p.vy < 0){
                p.y = p.floor;
                p.vy *= -0.45;
                p.vx *= 0.7;
                p.vz *= 0.7;
                p.spin *= 0.6;
            }
            if(p.y < p.sink && p.vy < 0){
                p.age = p.life;
                continue;
            }
            const turn = p.spin * dt;
            p.rx += turn; p.ry += turn * 0.7; p.rz += turn * 0.4;
            const scale = (p.from + (1 - p.from) * easeOut(Math.min(1, t * 3))) * (1 - Math.pow(t, p.shrink));
            if(p.column){
                const rise = Math.sin(Math.PI * Math.pow(t, 0.6));
                dummy.position.set(p.x, p.y + p.sy * rise / 2, p.z);
                dummy.scale.set(p.sx * (0.5 + 0.5 * rise), Math.max(0.01, p.sy * rise), p.sz * (0.5 + 0.5 * rise));
            } else {
                dummy.position.set(p.x + p.sway * Math.sin(p.age * 7 + p.rz), p.y, p.z);
                dummy.scale.set(p.sx * scale, p.sy * scale, p.sz * scale);
            }
            dummy.rotation.set(p.rx, p.ry, p.rz);
            dummy.updateMatrix();
            mesh.setMatrixAt(n, dummy.matrix);
            tone.setXYZ(n, p.colour.r, p.colour.g, p.colour.b);
            n++;
        }
        mesh.count = n;
        mesh.visible = n > 0;
        this.busy = n > 0;
        mesh.instanceMatrix.needsUpdate = true;
        tone.needsUpdate = true;
    }

    dispose(){
        this.scene.remove(this.mesh);
        this.mesh.geometry.dispose();
        this.mesh.material.dispose();
    }
}
