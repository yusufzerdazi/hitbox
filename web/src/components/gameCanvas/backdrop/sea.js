import * as THREE from 'three';
import { GROUND_BACK, GROUND_FRONT } from '../constants';
import { CRATER_GLSL, WORLD_GLSL } from './materials';

const COLUMNS = 90;
const FAR_EDGE = -24000;
const MAX_PLATFORMS = 24;
const SOFT = ["trunk", "leaves", "backgroundleaves", "goal"];

const WAVE_GLSL = `
    // Swells only ever rise above the waterline, so platforms that sit exactly
    // on it never show a gap underneath.
    float waveSize(float z){
        return mix(2.0, 34.0, smoothstep(-300.0, -3200.0, z)) * (1.0 - uSpace);
    }
    float wave(float x, float z){
        float s = sin(x * 0.011 + uTime * 1.3) + sin(x * 0.0053 - z * 0.009 + uTime * 0.9)
            + sin(z * 0.021 + x * 0.004 - uTime * 1.1);
        return waveSize(z) * (0.5 + s / 6.0);
    }
`;

// The sea is a slice of a block of water: a surface running back to the
// horizon and a cut front face below it. Both are one mesh sized to the view
// each frame in the vertex shader, so there is no edge to find. On the moon the
// same slice is solid rock: a cratered plain with layers of stone below.
export default class Sea {
    constructor(scene, shared, theme){
        this.scene = scene;
        const { colours } = theme;
        this.uniforms = {
            ...shared,
            shallow: colours.shallow, sea: colours.sea, deep: colours.deep, abyss: colours.abyss, foam: colours.foam,
            uCamera: { value: new THREE.Vector3() },
            uSpread: { value: 1 },
            uFront: { value: 230 },
            uBottom: { value: 3000 },
        };
        this.surface = new THREE.Mesh(this.buildSheet(), new THREE.ShaderMaterial({
            uniforms: this.uniforms,
            transparent: true,
            extensions: { derivatives: true },
            vertexShader: `
                attribute float cut;
                uniform float uTime;
                uniform vec3 uCamera;
                uniform float uWater;
                uniform float uSpread;
                uniform float uFront;
                uniform float uBottom;
                varying vec3 vAt;
                varying float vCut;
                ${WORLD_GLSL}
                ${WAVE_GLSL}
                void main(){
                    float z = position.z > 0.0 ? position.z * uFront : position.z;
                    vec3 p = vec3(uCamera.x + position.x * uSpread * (uCamera.z - z), uWater, z);
                    p.y += wave(p.x, z);
                    p.y -= position.y * uBottom;
                    vAt = p;
                    vCut = cut;
                    gl_Position = projectionMatrix * viewMatrix * vec4(bend(p), 1.0);
                }
            `,
            fragmentShader: `
                uniform float uTime;
                uniform vec3 uCamera;
                uniform float uWater;
                uniform vec3 haze;
                uniform vec3 shallow;
                uniform vec3 sea;
                uniform vec3 deep;
                uniform vec3 abyss;
                uniform vec3 foam;
                varying vec3 vAt;
                varying float vCut;
                ${WORLD_GLSL}
                ${CRATER_GLSL}
                ${WAVE_GLSL}
                float hash(vec2 p){
                    p = fract(p * vec2(0.1031, 0.1130));
                    p += dot(p, p.yx + 33.33);
                    return fract((p.x + p.y) * p.x * 17.0);
                }
                // Blocky glints that swell and shrink in place.
                float dashes(vec2 at, vec2 cell, float density, float speed){
                    vec2 grid = at / cell;
                    float row = floor(grid.y);
                    grid.x += hash(vec2(row, 3.0)) * 9.0;
                    vec2 id = vec2(floor(grid.x), row);
                    float h = hash(id);
                    float life = max(0.0, sin(uTime * speed * (0.6 + 0.8 * h) + h * 60.0));
                    vec2 d = abs(fract(grid) - 0.5) * cell;
                    vec2 half_ = cell * vec2(0.36 * life * (0.4 + 0.6 * hash(id + 9.0)), 0.13);
                    float r = half_.y;
                    float outside = length(max(d - half_ + r, 0.0)) - r;
                    float soft = fwidth(at.y) * 0.75 + 0.5;
                    return step(1.0 - density, h) * step(0.05, life) * (1.0 - smoothstep(-soft, soft, outside));
                }
                vec3 plain(vec3 c){
                    // Broad patches of darker dust, then craters.
                    float patchy = sin(vAt.x * 0.0013 + 2.0 * sin(vAt.z * 0.0009)) * sin(vAt.z * 0.0017 + vAt.x * 0.0004);
                    return c + 0.035 * patchy + craters(vAt.xz);
                }
                vec4 surface(){
                    float near = smoothstep(-2600.0, 100.0, vAt.z);
                    vec3 c = mix(sea, shallow, 0.25 + 0.5 * near);
                    if(uSpace > 0.99) return vec4(mix(plain(c), haze, hazeAt(vAt.z)), 1.0);
                    float swell = wave(vAt.x, vAt.z) / max(waveSize(vAt.z), 0.001);
                    c = mix(c, shallow, 0.55 * smoothstep(0.52, 0.60, swell));
                    float light = dashes(vAt.xz, vec2(260.0, 62.0), 0.34, 0.9) * smoothstep(-2600.0, -1200.0, vAt.z);
                    light += dashes(vAt.xz + 90.0, vec2(900.0, 210.0), 0.34, 0.7) * smoothstep(-900.0, -1900.0, vAt.z) * smoothstep(-9000.0, -5000.0, vAt.z);
                    c = mix(c, foam, 0.75 * min(light, 1.0));
                    // See-through only where players sink.
                    float alpha = mix(1.0, 0.80, smoothstep(-235.0, -130.0, vAt.z));
                    c = mix(c, plain(c), uSpace);
                    return vec4(mix(c, haze, hazeAt(vAt.z)), max(alpha, uSpace));
                }
                vec4 front(){
                    float top = uWater + wave(vAt.x, vAt.z);
                    float depth = top - vAt.y;
                    float still = 1.0 - uSpace;     // rock doesn't slide about
                    float clock = uTime * still;
                    float soft = fwidth(depth) + 0.5;
                    vec3 c = mix(shallow, sea, smoothstep(0.0, 150.0, depth));
                    // Paper-cut layers, each further back and a step darker.
                    float x = vAt.x;
                    float e1 = 150.0 + 16.0 * sin(x * 0.0105 + clock * 0.7) + 9.0 * sin(x * 0.023 - clock * 0.5);
                    x = vAt.x - uCamera.x * 0.15 * still;
                    float e2 = 390.0 + 30.0 * sin(x * 0.0062 - clock * 0.45) + 14.0 * sin(x * 0.0145 + 2.0);
                    x = vAt.x - uCamera.x * 0.3 * still;
                    float e3 = 800.0 + 55.0 * sin(x * 0.0034 + clock * 0.3 + 1.0) + 24.0 * sin(x * 0.0083);
                    x = vAt.x - uCamera.x * 0.45 * still;
                    float e4 = 1500.0 + 90.0 * sin(x * 0.0021 - clock * 0.2 + 4.0) + 30.0 * sin(x * 0.006);
                    c = mix(c, mix(sea, deep, 0.35), smoothstep(-soft, soft, depth - e1));
                    c = mix(c, mix(sea, deep, 0.75), smoothstep(-soft, soft, depth - e2));
                    c = mix(c, mix(deep, abyss, 0.35), smoothstep(-soft, soft, depth - e3));
                    c = mix(c, abyss, smoothstep(-soft, soft, depth - e4));
                    // Shafts of light leaning in from the sun side.
                    float lean = vAt.x + depth * 0.45;
                    float shaft = smoothstep(0.55, 0.62, 0.5 + 0.25 * (sin(lean * 0.0042 + clock * 0.16) + sin(lean * 0.0097 - clock * 0.11)));
                    c += 0.10 * still * shaft * shallow * (1.0 - smoothstep(60.0, 1100.0, depth));
                    float lip = 7.0 + 2.5 * sin(vAt.x * 0.03 + clock * 1.6);
                    c = mix(foam, c, smoothstep(-soft, soft, depth - lip));
                    float alpha = mix(0.80, 1.0, smoothstep(60.0, 300.0, depth));
                    return vec4(c, max(alpha, uSpace));
                }
                void main(){
                    gl_FragColor = vCut > 0.5 ? front() : surface();
                }
            `
        }));
        // First of the see-through things, so name tags and effects draw over it.
        this.surface.renderOrder = -10;

        // What shows through the clear part: open water, not sky.
        this.behind = new THREE.Mesh(this.buildBehind(), new THREE.ShaderMaterial({
            uniforms: this.uniforms,
            vertexShader: `
                uniform vec3 uCamera;
                uniform float uWater;
                uniform float uSpread;
                uniform float uBottom;
                varying float vDepth;
                void main(){
                    vec3 p = vec3(uCamera.x + position.x * uSpread * (uCamera.z - position.z), uWater - position.y * uBottom, position.z);
                    vDepth = position.y * uBottom;
                    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
                }
            `,
            fragmentShader: `
                uniform vec3 sea;
                uniform vec3 deep;
                varying float vDepth;
                void main(){ gl_FragColor = vec4(mix(sea, deep, smoothstep(0.0, 500.0, vDepth)), 1.0); }
            `
        }));

        this.shore = this.buildShore();
        [this.surface, this.behind, this.shore].forEach(m => {
            m.frustumCulled = false;
            scene.add(m);
        });
    }

    buildSheet(){
        const rows = [];
        for(let i = 0; i <= 44; i++){
            const t = i / 44;
            rows.push([FAR_EDGE * Math.pow(1 - t, 2.6), 0, 0]);
        }
        [0.33, 0.66, 1].forEach(z => rows.push([z, 0, 0]));
        const surfaceRows = rows.length;
        for(let i = 0; i <= 1; i++) rows.push([1, i, 1]);

        const positions = [], cuts = [], index = [];
        rows.forEach(([z, y, cut], j) => {
            for(let i = 0; i <= COLUMNS; i++){
                positions.push(i / COLUMNS * 2 - 1, y, z);
                cuts.push(cut);
                if(i === COLUMNS || j === rows.length - 1 || j === surfaceRows - 1) continue;
                const a = j * (COLUMNS + 1) + i, b = a + COLUMNS + 1;
                index.push(a, b, a + 1, b, b + 1, a + 1);
            }
        });
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geometry.setAttribute('cut', new THREE.Float32BufferAttribute(cuts, 1));
        geometry.setIndex(index);
        return geometry;
    }

    buildBehind(){
        const geometry = new THREE.BufferGeometry();
        const z = GROUND_BACK - 10;
        geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, z, 1, 0, z, -1, 1, z, 1, 1, z], 3));
        geometry.setIndex([0, 2, 1, 2, 3, 1]);
        return geometry;
    }

    // Foam lapping round whatever stands in the water.
    buildShore(){
        const geometry = new THREE.PlaneBufferGeometry(1, 1);
        geometry.rotateX(-Math.PI / 2);
        this.footprints = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PLATFORMS * 2), 2);
        geometry.setAttribute('footprint', this.footprints);
        const mesh = new THREE.InstancedMesh(geometry, new THREE.ShaderMaterial({
            uniforms: this.uniforms,
            transparent: true,
            depthWrite: false,
            extensions: { derivatives: true },
            vertexShader: `
                attribute vec2 footprint;
                uniform float uTime;
                uniform float uWater;
                uniform float uSpace;
                varying vec2 vAt;
                varying vec2 vHalf;
                ${WAVE_GLSL}
                void main(){
                    vHalf = vec2(footprint.y * 0.5, ${((GROUND_FRONT - GROUND_BACK) / 2).toFixed(1)});
                    vAt = position.xz * 2.0 * (vHalf + 70.0);
                    vec3 p = vec3(footprint.x + vAt.x, uWater + 2.5, vAt.y + ${((GROUND_FRONT + GROUND_BACK) / 2).toFixed(1)});
                    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
                }
            `,
            fragmentShader: `
                uniform float uTime;
                uniform float uSpace;
                uniform vec3 foam;
                uniform vec3 deep;
                varying vec2 vAt;
                varying vec2 vHalf;
                void main(){
                    vec2 d = abs(vAt) - vHalf;
                    float away = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
                    float along = vAt.x + vAt.y;
                    float ripple = 4.0 * sin(along * 0.045 + uTime * 1.7) + 3.0 * sin(along * 0.021 - uTime * 1.1);
                    float soft = fwidth(away) + 0.5;
                    float edge = 1.0 - smoothstep(-soft, soft, away - 11.0 - ripple);
                    float line = smoothstep(-soft, soft, away - 32.0 - ripple * 1.4) * (1.0 - smoothstep(-soft, soft, away - 38.0 - ripple * 1.6));
                    float shade = 0.22 * (1.0 - smoothstep(0.0, 66.0, away));
                    float white = max(edge, line * 0.7) * (1.0 - uSpace);
                    gl_FragColor = vec4(mix(deep, foam, white / max(white, shade + 0.001)), max(white, shade));
                }
            `
        }), MAX_PLATFORMS);
        const identity = new THREE.Matrix4();
        for(let i = 0; i < MAX_PLATFORMS; i++) mesh.setMatrixAt(i, identity);
        mesh.renderOrder = -9;
        mesh.count = 0;
        return mesh;
    }

    findShore(level, waterY){
        const count = level && level.platforms ? level.platforms.length : 0;
        if(this.level === level && this.platformCount === count && Math.abs(waterY - this.shoreAt) < 0.5) return;
        this.shoreAt = waterY;
        this.level = level;
        this.platformCount = count;
        let n = 0;
        for(let i = 0; i < count && n < MAX_PLATFORMS; i++){
            const p = level.platforms[i];
            if(p.y >= waterY || p.y + p.height < waterY || SOFT.includes(p.type)) continue;
            this.footprints.setXY(n++, p.x + p.width / 2, p.width);
        }
        this.footprints.needsUpdate = true;
        this.shore.count = n;
    }

    update({ view, level, waterY }){
        const { camera } = view;
        const u = this.uniforms;
        u.uCamera.value.copy(camera.position);
        // Half the view's width per unit of distance, with some to spare.
        u.uSpread.value = view.width / 2 / (view.scale * camera.position.z) * 1.12;
        this.front = u.uFront.value = THREE.MathUtils.clamp(camera.position.z * 0.3, GROUND_FRONT + 12, 230);
        u.uBottom.value = Math.max(600, view.bottom - waterY + 600) * 1.3;
        this.findShore(level, waterY);
    }

    dispose(){
        [this.surface, this.behind, this.shore].forEach(m => {
            this.scene.remove(m);
            m.geometry.dispose();
            m.material.dispose();
        });
    }
}
