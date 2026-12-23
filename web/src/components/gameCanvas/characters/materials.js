import * as THREE from 'three';
import { PALETTE } from '../constants';

// Shared by the body, its outline and its shadow: knocks dents into the box as
// health drops, so the silhouette gets battered as well as the paint.
const DENT = `
    uniform float uDent;
    uniform float uSeed;
    float dentAt(vec3 p){
        float broad = sin(p.x * 0.13 + uSeed) * sin(p.y * 0.15 + uSeed * 1.7) * sin(p.z * 0.12 + uSeed * 2.3);
        float fine = sin(p.x * 0.33 + p.y * 0.21 + uSeed * 3.1) * sin(p.y * 0.37 - p.z * 0.29 + uSeed);
        float corner = smoothstep(38.0, 43.0, length(p)) * (0.5 + 0.5 * sin(uSeed * 5.0 + sign(p.x) * 1.9 + sign(p.y) * 3.3 + sign(p.z) * 0.7));
        return -uDent * (7.0 * max(broad, 0.0) + 2.0 * fine + 7.0 * corner);
    }
`;

function patch(source, replacements){
    return Object.keys(replacements).reduce((s, key) => s.replace(key, replacements[key]), source);
}

function compileBody(shader){
    Object.assign(shader.uniforms, this.shared);
    shader.vertexShader = patch(shader.vertexShader, {
        '#include <common>': `#include <common>
            attribute float front;
            varying float vFront;
            varying vec2 vArt;
            varying vec3 vBox;
            ${DENT}`,
        '#include <beginnormal_vertex>': `
            vec3 objectNormal = normal;
            vec3 side = normalize(cross(normal, abs(normal.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
            vec3 over = cross(normal, side);
            float dent = dentAt(position);
            objectNormal = normalize(normal
                - side * (dentAt(position + side * 2.0) - dent) / 2.0
                - over * (dentAt(position + over * 2.0) - dent) / 2.0);`,
        '#include <begin_vertex>': `
            vec3 transformed = position + normal * dent;
            vFront = front;
            vArt = uv;
            vBox = position;`
    });
    shader.fragmentShader = patch(shader.fragmentShader, {
        '#include <common>': `#include <common>
            uniform sampler2D uFace;
            uniform sampler2D uDamage;
            uniform float uDamaged;
            uniform float uBruise;
            uniform float uTeam;
            uniform vec3 uTrim;
            uniform vec4 uFlash;
            varying float vFront;
            varying vec2 vArt;
            varying vec3 vBox;`,
        '#include <map_fragment>': `
            float drawn = 0.0;
            float band = smoothstep(-12.4, -13.0, vBox.y) * uTeam;
            diffuseColor.rgb = mix(diffuseColor.rgb, uTrim, band);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(${new THREE.Color(PALETTE.ink).toArray().map(v => v.toFixed(3)).join(',')}),
                uTeam * (1.0 - smoothstep(0.5, 1.0, abs(vBox.y + 12.7))));
            vec4 scars = texture2D(uDamage, vArt) * uDamaged;
            diffuseColor.rgb = diffuseColor.rgb * (1.0 - scars.a) + scars.rgb;
            if(vFront > 0.5){
                vec2 eye = (vArt - vec2(0.33, 0.57)) * vec2(1.0, 1.1);
                diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36, 0.2, 0.5), uBruise * smoothstep(0.24, 0.13, length(eye)));
                vec4 face = texture2D(uFace, vArt);
                diffuseColor.rgb = diffuseColor.rgb * (1.0 - face.a) + face.rgb;
                drawn = face.a;
            }
            diffuseColor.rgb *= mix(0.8, 1.0, max(smoothstep(-24.0, -4.0, vBox.y), drawn));`,
        'gl_FragColor = vec4( outgoingLight, diffuseColor.a );': `
            float rim = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 3.0);
            outgoingLight += rim * 0.22 * diffuseColor.rgb;
            // Keep the whites of the eyes white on the side away from the sun.
            outgoingLight = mix(outgoingLight, diffuseColor.rgb, 0.65 * drawn);
            gl_FragColor = vec4(mix(outgoingLight, uFlash.rgb, uFlash.a), diffuseColor.a);`
    });
}

// Dents have to show up in the shadow map too, but only the uniforms matter.
function compileInk(shader){
    shader.uniforms.uDent = this.shared.uDent;
    shader.uniforms.uSeed = this.shared.uSeed;
    shader.uniforms.uWidth = this.shared.uWidth;
    shader.vertexShader = patch(shader.vertexShader, {
        '#include <common>': `#include <common>
            uniform float uWidth;
            ${DENT}`,
        '#include <begin_vertex>': `
            #ifdef USE_INSTANCING
                mat4 model = instanceMatrix;
            #else
                mat4 model = modelMatrix;
            #endif
            vec3 size = vec3(length(model[0].xyz), length(model[1].xyz), length(model[2].xyz));
            vec3 transformed = position + normal * (uDent > 0.0 ? dentAt(position) : 0.0) + normal * uWidth / max(size, 0.05);`
    });
}

function compileTinted(shader){
    shader.vertexShader = patch(shader.vertexShader, {
        '#include <common>': `#include <common>
            attribute vec3 tint;
            attribute float tintMask;`,
        '#include <color_vertex>': 'vColor.xyz = mix(color.xyz, tint, tintMask);'
    });
}

// Stands in for a body the level is hiding. Only draws where something nearer
// is in the way, so the visible part of the player is left alone.
export function traceMaterial(body){
    const { uDent, uSeed, uFace } = body.shared;
    return new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        depthFunc: THREE.GreaterDepth,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -8,
        uniforms: { uDent, uSeed, uFace, uColour: { value: body.color }, uStrength: { value: 0 } },
        vertexShader: `
            attribute float front;
            varying float vFront;
            varying vec2 vArt;
            varying vec3 vNormal;
            varying vec3 vEye;
            ${DENT}
            void main(){
                vFront = front;
                vArt = uv;
                vNormal = normalMatrix * normal;
                vec4 at = modelViewMatrix * vec4(position + normal * dentAt(position), 1.0);
                vEye = -at.xyz;
                gl_Position = projectionMatrix * at;
            }`,
        fragmentShader: `
            uniform sampler2D uFace;
            uniform vec3 uColour;
            uniform float uStrength;
            varying float vFront;
            varying vec2 vArt;
            varying vec3 vNormal;
            varying vec3 vEye;
            void main(){
                float rim = 1.0 - abs(dot(normalize(vNormal), normalize(vEye)));
                vec3 colour = mix(uColour, vec3(1.0), 0.15 + 0.85 * smoothstep(0.45, 0.8, rim));
                if(vFront > 0.5){
                    vec4 face = texture2D(uFace, vArt);
                    colour = colour * (1.0 - face.a) + face.rgb;
                }
                gl_FragColor = vec4(colour, 0.8 * uStrength);
            }`
    });
}

// `outline` is the shared { value } holding the outline width in game units.
export function bodyMaterial(colour, face, damage, seed){
    const material = new THREE.MeshPhongMaterial({ color: colour, specular: 0x2a2a2a, shininess: 40 });
    material.shared = {
        uDent: { value: 0 },
        uSeed: { value: seed },
        uFace: { value: face },
        uDamage: { value: damage },
        uDamaged: { value: 0 },
        uBruise: { value: 0 },
        uTeam: { value: 0 },
        uTrim: { value: new THREE.Color(colour) },
        uFlash: { value: new THREE.Vector4(1, 1, 1, 0) }
    };
    material.onBeforeCompile = compileBody;
    return material;
}

export function outlineMaterial(outline, body){
    const material = new THREE.MeshBasicMaterial({ color: PALETTE.ink, side: THREE.BackSide });
    material.shared = {
        uDent: body ? body.shared.uDent : { value: 0 },
        uSeed: body ? body.shared.uSeed : { value: 0 },
        uWidth: outline
    };
    material.onBeforeCompile = compileInk;
    return material;
}

export function tintedMaterial(options){
    const material = new THREE.MeshPhongMaterial({ vertexColors: true, specular: 0x222222, shininess: 30, ...options });
    material.onBeforeCompile = compileTinted;
    return material;
}

export function blobMaterial(){
    return new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
        vertexShader: `
            attribute vec3 tint;
            varying vec2 vAt;
            varying float vStrength;
            void main(){
                vAt = position.xz * 2.0;
                vStrength = tint.x;
                gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
            }`,
        fragmentShader: `
            varying vec2 vAt;
            varying float vStrength;
            void main(){
                gl_FragColor = vec4(0.05, 0.08, 0.15, vStrength * smoothstep(1.0, 0.25, length(vAt)));
            }`
    });
}
