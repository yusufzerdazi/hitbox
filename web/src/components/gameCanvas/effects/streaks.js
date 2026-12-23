import * as THREE from 'three';

const BOOSTS = 10;
const LINES = 6;
const LIFE = 0.32;

// Speed lines that stay attached to a boosting player.
export default class Streaks {
    constructor(scene){
        this.scene = scene;
        // A wedge pointing back along -x from the origin.
        const geometry = new THREE.CylinderBufferGeometry(0.5, 0.02, 1, 4, 1).toNonIndexed();
        geometry.rotateY(Math.PI / 4);
        geometry.translate(0, -0.5, 0);
        geometry.rotateZ(-Math.PI / 2);
        this.tone = new THREE.InstancedBufferAttribute(new Float32Array(BOOSTS * LINES * 3), 3);
        geometry.setAttribute('tone', this.tone);
        const material = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.85, depthWrite: false });
        material.onBeforeCompile = shader => {
            shader.vertexShader = shader.vertexShader
                .replace('#include <common>', '#include <common>\nattribute vec3 tone;\nvarying vec3 vTone;')
                .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTone = tone;');
            shader.fragmentShader = shader.fragmentShader
                .replace('#include <common>', '#include <common>\nvarying vec3 vTone;')
                .replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( diffuse * vTone, opacity );');
        };
        this.mesh = new THREE.InstancedMesh(geometry, material, BOOSTS * LINES);
        this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.mesh.frustumCulled = false;
        this.mesh.count = 0;
        scene.add(this.mesh);
        this.boosts = [];
        for(let i = 0; i < BOOSTS; i++) this.boosts.push({ age: LIFE, name: null, direction: null, lines: [], colour: new THREE.Color() });
        this.next = 0;
        this.white = new THREE.Color(0xffffff);
        this.mix = new THREE.Color();
        this.dummy = new THREE.Object3D();
    }

    start(name, direction, colour){
        const boost = this.boosts[this.next];
        this.next = (this.next + 1) % BOOSTS;
        boost.age = 0;
        boost.name = name;
        boost.direction = direction;
        boost.colour.set(colour);
        for(let i = 0; i < LINES; i++){
            boost.lines[i] = boost.lines[i] || {};
            boost.lines[i].across = (i + 0.2 + 0.6 * Math.random()) / LINES;
            boost.lines[i].length = 90 + 130 * Math.random();
            boost.lines[i].width = 10 + 10 * Math.random();
            boost.lines[i].z = -26 + (i % 3) * 22;
        }
    }

    // `trail` is called for each live boost, to drop solid bits along the way.
    update(dt, players, trail){
        let n = 0;
        const { dummy, mesh, mix } = this;
        for(let b = 0; b < BOOSTS; b++){
            const boost = this.boosts[b];
            if(boost.age >= LIFE) continue;
            boost.age += dt;
            let found = null;
            for(let i = 0; i < players.length; i++){
                if(players[i].player.name === boost.name) found = players[i];
            }
            if(boost.age >= LIFE || !found || !found.player.alive) { boost.age = LIFE; continue; }
            const { xVelocity, yVelocity, width = 50, height = 80 } = found.player;
            const { direction } = boost;
            const moving = direction === "right" ? xVelocity > 8 : direction === "left" ? xVelocity < -8 : yVelocity > 8;
            if(!moving && boost.age > 0.08) { boost.age = LIFE; continue; }
            trail(found, boost);
            const t = boost.age / LIFE;
            const reach = Math.min(1, t * 4) * (1 - t * t * t);
            for(let i = 0; i < LINES; i++){
                const line = boost.lines[i];
                const gap = 10 + 60 * t * line.across;
                if(direction === "down"){
                    dummy.position.set(found.x + width * line.across, -found.y + height + gap, line.z);
                    dummy.rotation.set(0, 0, -Math.PI / 2);
                } else {
                    const right = direction === "right";
                    dummy.position.set(found.x + (right ? -gap : width + gap), -found.y + height * (0.12 + 0.85 * line.across), line.z);
                    dummy.rotation.set(0, 0, right ? 0 : Math.PI);
                }
                const thick = line.width * (1 - t);
                dummy.scale.set(Math.max(0.01, line.length * reach), Math.max(0.01, thick), Math.max(0.01, thick));
                dummy.updateMatrix();
                mesh.setMatrixAt(n, dummy.matrix);
                mix.copy(boost.colour).lerp(this.white, i % 2 ? 0.55 : 1);
                this.tone.setXYZ(n, mix.r, mix.g, mix.b);
                n++;
            }
        }
        if(!n && !mesh.count) return;
        mesh.count = n;
        mesh.instanceMatrix.needsUpdate = true;
        this.tone.needsUpdate = true;
    }

    dispose(){
        this.scene.remove(this.mesh);
        this.mesh.geometry.dispose();
        this.mesh.material.dispose();
    }
}
