import * as THREE from 'three';

const DEPTH = [-900, 260];

// Falling snow, or embers going up. The same few hundred specks wrap round the
// camera for ever.
export default class Weather {
    constructor(scene, shared, mobile){
        this.scene = scene;
        const count = mobile ? 160 : 380;
        const seeds = new Float32Array(count * 3), kinds = new Float32Array(count);
        for(let i = 0; i < count * 3; i++) seeds[i] = Math.random();
        for(let i = 0; i < count; i++) kinds[i] = Math.random();
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(seeds, 3));
        geometry.setAttribute('kind', new THREE.BufferAttribute(kinds, 1));
        this.uniforms = {
            uTime: shared.uTime,
            uAt: { value: new THREE.Vector2() },
            uSize: { value: new THREE.Vector2(1, 1) },
            uPixels: { value: 1 },
            uEmber: { value: 0 },
            uAmount: { value: 0 },
        };
        this.points = new THREE.Points(geometry, new THREE.ShaderMaterial({
            uniforms: this.uniforms,
            transparent: true,
            depthWrite: false,
            vertexShader: `
                attribute float kind;
                uniform float uTime;
                uniform vec2 uAt;
                uniform vec2 uSize;
                uniform float uPixels;
                uniform float uEmber;
                varying float vKind;
                varying float vLife;
                void main(){
                    float speed = mix(-150.0 - 110.0 * kind, 70.0 + 150.0 * kind, uEmber);
                    vec2 p = position.xy * uSize;
                    p.y += uTime * speed;
                    p.x += uTime * mix(-60.0, 24.0, uEmber) + 34.0 * sin(uTime * (0.7 + kind) + kind * 40.0);
                    p = mod(p - uAt + 0.5 * uSize, uSize) - 0.5 * uSize + uAt;
                    float up = (p.y - uAt.y) / uSize.y + 0.5;
                    // Embers burn out on the way up.
                    vLife = mix(1.0, smoothstep(1.0, 0.45, up) * (0.6 + 0.4 * sin(uTime * 9.0 + kind * 60.0)), uEmber);
                    vKind = kind;
                    vec4 at = viewMatrix * vec4(p, mix(${DEPTH[0].toFixed(1)}, ${DEPTH[1].toFixed(1)}, position.z), 1.0);
                    gl_PointSize = max(1.5, (5.0 + 8.0 * kind) * uPixels / -at.z);
                    gl_Position = projectionMatrix * at;
                }
            `,
            fragmentShader: `
                uniform float uEmber;
                uniform float uAmount;
                varying float vKind;
                varying float vLife;
                void main(){
                    vec3 ember = mix(vec3(1.0, 0.36, 0.08), vec3(1.0, 0.86, 0.4), vKind);
                    gl_FragColor = vec4(mix(vec3(1.0), ember, uEmber), uAmount * vLife * 0.9);
                }
            `
        }));
        this.points.frustumCulled = false;
        this.points.visible = false;
        this.points.renderOrder = 5;
        scene.add(this.points);
    }

    update({ view, dt }, theme){
        const u = this.uniforms;
        const wanted = theme === "snow" || theme === "volcano" ? 1 : 0;
        if(wanted) u.uEmber.value = theme === "volcano" ? 1 : 0;
        u.uAmount.value += (wanted - u.uAmount.value) * (1 - Math.exp(-dt * 4));
        this.points.visible = u.uAmount.value > 0.02;
        const { camera } = view;
        // Enough to cover the view at its furthest point back.
        const spread = 1.15 * (camera.position.z - DEPTH[0]) / camera.position.z;
        u.uSize.value.set(view.width / view.scale * spread, view.height / view.scale * spread);
        u.uAt.value.set(view.x, -view.y);
        u.uPixels.value = view.height * camera.projectionMatrix.elements[5] / 2;
    }

    dispose(){
        this.scene.remove(this.points);
        this.points.geometry.dispose();
        this.points.material.dispose();
    }
}
