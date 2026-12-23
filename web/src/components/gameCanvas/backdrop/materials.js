import * as THREE from 'three';

// Things behind the level curve down and fade with distance, like the far side
// of a toy globe. It keeps the horizon low on screen at every camera height, so
// there is always sky behind the players.
export const BEND = 1e-5;
export const BEND_START = 400;

export const WORLD_GLSL = `
    uniform float uSpace;
    vec3 bend(vec3 p){
        float behind = max(0.0, -p.z - ${BEND_START.toFixed(1)});
        p.y -= ${BEND.toExponential()} * behind * behind;
        return p;
    }
    float hazeAt(float z){
        float near = 0.2 * smoothstep(300.0, 1400.0, -z);
        // No air on the moon, so far hills stay crisp.
        return (1.0 - (1.0 - near) * exp(-max(0.0, -z - 300.0) / 6500.0)) * (1.0 - 0.8 * uSpace);
    }
`;

// Brightness to add for craters scattered over the ground plane: a dark bowl,
// darker still under the wall nearest the sun, with a pale rim.
export const CRATER_GLSL = `
    float craterHash(vec2 p){
        p = fract(p * vec2(0.1031, 0.1130));
        p += dot(p, p.yx + 33.33);
        return fract((p.x + p.y) * p.x * 17.0);
    }
    float craterLayer(vec2 at, float cell, float density){
        vec2 id = floor(at / cell);
        float r = cell * mix(0.13, 0.36, craterHash(id + 3.1));
        vec2 room = vec2(craterHash(id + 1.7), craterHash(id + 5.3)) - 0.5;
        vec2 d = (at - (id + 0.5 + room * (1.0 - 2.5 * r / cell)) * cell) / r;
        float blur = length(fwidth(at)) / r;
        float soft = 0.75 * blur + 0.02;
        float away = length(d);
        float bowl = 1.0 - smoothstep(1.0 - soft, 1.0 + soft, away);
        float rim = 1.0 - smoothstep(1.22 - soft, 1.22 + soft, away) - bowl;
        float shadow = bowl * smoothstep(0.86 - soft, 0.86 + soft, length(d - vec2(0.24, 0.20)));
        return step(craterHash(id), density) * (0.10 * rim - 0.11 * bowl - 0.16 * shadow) * (1.0 - smoothstep(0.35, 1.1, blur));
    }
    float craters(vec2 at){
        return max(-0.24, craterLayer(at, 420.0, 0.6) + craterLayer(at + 170.0, 1100.0, 0.55) + craterLayer(at + 900.0, 3100.0, 0.6));
    }
`;

// Unlit-by-the-stage toy shading for scenery. `slots` are up to four theme
// colours picked per vertex by the `part` attribute.
export function sceneryMaterial(shared, slots, { haze = true, ambient = 0.62, extra = {}, vertexMove = '' } = {}){
    const uniforms = { ...shared, ...extra };
    slots.forEach((slot, i) => { uniforms['uSlot' + i] = slot; });
    return new THREE.ShaderMaterial({
        uniforms,
        vertexShader: `
            attribute float part;
            #ifdef USE_INSTANCING
            attribute float tint;
            #endif
            uniform float uTime;
            ${slots.map((_, i) => `uniform vec3 uSlot${i};`).join('\n')}
            varying vec3 vColour;
            varying float vHaze;
            varying vec3 vNormal;
            ${WORLD_GLSL}
            void main(){
                vec4 p = vec4(position, 1.0);
                vec3 n = normal;
                float shade = 1.0;
                #ifdef USE_INSTANCING
                    p = instanceMatrix * p;
                    n = mat3(instanceMatrix) * n;
                    shade = tint;
                #endif
                p = modelMatrix * p;
                vNormal = mat3(modelMatrix) * n;
                ${vertexMove}
                ${haze ? 'p.xyz = bend(p.xyz); vHaze = hazeAt(p.z);' : 'vHaze = 0.0;'}
                vColour = uSlot0;
                ${slots.map((_, i) => i ? `if(part > ${i - 1}.5) vColour = uSlot${i};` : '').join('\n')}
                vColour *= shade;
                gl_Position = projectionMatrix * viewMatrix * p;
            }
        `,
        fragmentShader: `
            uniform vec3 haze;
            varying vec3 vColour;
            varying float vHaze;
            varying vec3 vNormal;
            void main(){
                float light = dot(normalize(vNormal), normalize(vec3(-0.36, 0.62, 0.70)));
                vec3 c = vColour * (${ambient.toFixed(2)} + ${(1.06 - ambient).toFixed(2)} * smoothstep(-0.35, 1.0, light));
                gl_FragColor = vec4(mix(c, haze, vHaze), 1.0);
            }
        `
    });
}

export function addTints(geometry, tints){
    geometry.setAttribute('tint', new THREE.InstancedBufferAttribute(new Float32Array(tints), 1));
}
