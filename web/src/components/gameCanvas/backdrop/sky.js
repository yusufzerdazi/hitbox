import * as THREE from 'three';
import { BEND, BEND_START, sceneryMaterial } from './materials';
import { assemble, roundedBox } from './shapes';

const FAR = 42000;

// Gradient sky with the square sun, plus stars and the Earth when seen from the
// moon. All of it is anchored to the camera, so it never runs out.
export default class Sky {
    constructor(scene, shared, theme){
        this.scene = scene;
        this.point = new THREE.Vector3();
        const { colours } = theme;
        this.uniforms = {
            ...shared,
            skyTop: colours.skyTop,
            sun: colours.sun,
            uHorizon: { value: 0 },
            uAspect: { value: 1 },
            uSunAt: { value: new THREE.Vector2() },
            uDrift: { value: new THREE.Vector2() },
        };
        this.quad = new THREE.Mesh(new THREE.PlaneBufferGeometry(2, 2), new THREE.ShaderMaterial({
            uniforms: this.uniforms,
            depthTest: false,
            depthWrite: false,
            vertexShader: `
                varying vec2 vAt;
                void main(){ vAt = position.xy; gl_Position = vec4(position.xy, 1.0, 1.0); }
            `,
            fragmentShader: `
                uniform vec3 skyTop;
                uniform vec3 haze;
                uniform vec3 sun;
                uniform float uHorizon;
                uniform float uAspect;
                uniform float uSpace;
                uniform float uTime;
                uniform vec2 uSunAt;
                uniform vec2 uDrift;
                varying vec2 vAt;
                float hash(vec2 p){
                    p = fract(p * vec2(123.34, 456.21));
                    p += dot(p, p + 45.32);
                    return fract(p.x * p.y);
                }
                // Square stars, a few of them bigger and twinkling.
                float stars(vec2 at, float cells, float density){
                    vec2 grid = at * cells;
                    vec2 id = floor(grid);
                    float h = hash(id);
                    vec2 centre = vec2(0.25) + 0.5 * vec2(hash(id + 7.1), hash(id + 3.7));
                    vec2 d = abs(fract(grid) - centre);
                    float size = 0.025 + 0.055 * hash(id + 1.3);
                    float twinkle = 0.65 + 0.35 * sin(uTime * (1.0 + 2.0 * h) + h * 90.0);
                    return step(max(d.x, d.y), size) * step(1.0 - density, h) * twinkle;
                }
                void main(){
                    float up = clamp((vAt.y - uHorizon) / (1.35 - uHorizon), 0.0, 1.0);
                    vec3 c = mix(haze, skyTop, pow(up, 0.8));
                    vec2 toSun = (vAt - uSunAt) * vec2(uAspect, 1.0);
                    c = mix(c, sun, 0.35 * exp(-3.2 * dot(toSun, toSun)) * (1.0 - 0.6 * uSpace));
                    if(uSpace > 0.01){
                        vec2 at = vAt * vec2(uAspect, 1.0) + uDrift;
                        float band = 0.5 + 0.5 * sin(at.x * 1.7 + at.y * 2.6 + 0.6);
                        c += vec3(0.035, 0.04, 0.06) * band * band * uSpace;
                        float s = stars(at, 9.0, 0.45) + 0.8 * stars(at + 5.0, 19.0, 0.4);
                        c += vec3(0.95, 0.93, 1.0) * s * uSpace * smoothstep(0.0, 0.06, up);
                    }
                    gl_FragColor = vec4(c, 1.0);
                }
            `
        }));
        this.quad.frustumCulled = false;
        this.quad.renderOrder = -20;
        scene.add(this.quad);

        const spokes = [];
        for(let i = 0; i < 8; i++){
            const turn = i * Math.PI / 4;
            spokes.push({
                geometry: roundedBox(i % 2 ? 330 : 520, 230, 230, 90),
                part: 1, turn, at: [Math.cos(turn) * 1950, Math.sin(turn) * 1950, 0]
            });
        }
        this.sunMaterial = sceneryMaterial(shared, [colours.sun, colours.sunSide], { haze: false, ambient: 0.86 });
        this.sun = new THREE.Mesh(assemble([{ geometry: roundedBox(2300, 2300, 1100, 420, 3), part: 0 }]), this.sunMaterial);
        this.rays = new THREE.Mesh(assemble(spokes), this.sunMaterial);

        this.earth = this.buildEarth(shared);
        [this.sun, this.rays, this.earth].forEach(m => { m.frustumCulled = false; scene.add(m); });
    }

    // What hangs over the moon: sea, land and cloud, each a cap of a smaller
    // sphere just breaking the surface.
    buildEarth(shared){
        const radius = 1500;
        const cap = (part, lift) => ([longitude, latitude, size]) => {
            const from = (lift - size) * radius, flat = Math.cos(latitude) * from;
            return {
                geometry: new THREE.IcosahedronBufferGeometry(size * radius, 3), part, flat: true,
                at: [Math.sin(longitude) * flat, Math.sin(latitude) * from, Math.cos(longitude) * flat]
            };
        };
        const pieces = [
            { geometry: new THREE.IcosahedronBufferGeometry(radius, 3), flat: true },
            ...[
                [-0.55, 0.65, 0.72], [-0.2, 0.42, 0.54], [-0.3, -0.3, 0.64], [-0.22, -0.68, 0.46], [0.95, 0.5, 0.66], [1.15, 0.05, 0.7],
                [1.2, -0.45, 0.54], [2.1, 0.6, 0.76], [2.5, 0.3, 0.6], [3.4, -0.45, 0.64], [4.4, 0.3, 0.56]
            ].map(cap(1, 1.03)),
            ...[
                [0, 1.5, 0.6], [0, -1.5, 0.66], [0.3, 0.1, 0.42], [0.46, 0.04, 0.38], [-0.95, 0.05, 0.42], [0.5, -0.6, 0.42],
                [1.7, 0.25, 0.42], [2.6, -0.2, 0.44], [3.7, 0.15, 0.42], [4.6, -0.3, 0.44]
            ].map(cap(2, 1.055)),
        ];
        const slots = [0x2f7fe0, 0x58b85a, 0xffffff].map(hex => ({ value: new THREE.Color(hex) }));
        return new THREE.Mesh(assemble(pieces), sceneryMaterial(shared, slots, { haze: false, ambient: 0.3 }));
    }

    // Put a mesh at a spot on screen (-1..1 each way), far behind everything.
    pin(mesh, camera, u, v, scale){
        mesh.position.set(u, v, 0.5).unproject(camera).sub(camera.position).normalize();
        mesh.position.multiplyScalar(FAR).add(camera.position);
        mesh.scale.setScalar(scale);
        mesh.visible = scale > 0.01;
    }

    update(frame, space){
        const { camera, x, y } = frame.view;
        const u = this.uniforms;

        // Where the curved sea disappears from view, see BEND.
        const above = Math.max(50, camera.position.y + frame.waterY);
        const d = camera.position.z + BEND_START;
        const behind = Math.sqrt(d * d + above / BEND) - d;
        const drop = 2 * BEND * behind;
        this.point.set(camera.position.x, camera.position.y - drop * 1000, camera.position.z - 1000).project(camera);
        u.uHorizon.value = Math.max(-1, this.point.y);
        u.uAspect.value = camera.aspect;

        const wide = Math.min(1, camera.aspect / 1.4);
        const sunX = -0.4 - 0.06 * Math.sin(x / 9000), sunY = 0.62 + 0.05 * Math.sin(y / 4000);
        u.uSunAt.value.set(sunX, sunY);
        u.uDrift.value.set(x * 0.00003, -y * 0.00003);
        const size = 0.92 * (0.65 + 0.35 * wide);
        this.pin(this.sun, camera, sunX, sunY, size * (1 - 0.45 * space));
        this.pin(this.rays, camera, sunX, sunY, size * (1 - space));
        this.sun.rotation.set(0.12, 0.35 + 0.12 * Math.sin(frame.time * 0.4), 0.08 * Math.sin(frame.time * 0.3));
        this.rays.rotation.set(0, 0.15, frame.time * 0.12);
        this.pin(this.earth, camera, 0.27 - 0.1 * Math.sin(x / 9000), 0.7 + 0.05 * Math.sin(y / 4000), space * (0.55 + 0.4 * wide));
        this.earth.rotation.set(0.25, frame.time * 0.02 - 0.2, 0.3);
    }

    dispose(){
        [this.quad, this.sun, this.rays, this.earth].forEach(m => {
            this.scene.remove(m);
            m.geometry.dispose();
            m.material.dispose();
        });
    }
}
