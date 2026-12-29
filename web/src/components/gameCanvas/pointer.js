import * as THREE from 'three';
import { PALETTE } from './constants';

// Where it may go, in pixels from each edge: clear of the scores above and the
// health bar below.
const MARGIN = { side: 70, top: 260, bottom: 150 };
// The scores, in the top left corner.
const SCORES = { width: 250, height: 220 };
const { clamp } = THREE.MathUtils;

// An arrow at the edge of the screen, towards something that's off it.
export default class Pointer {
    constructor(parent, colour = PALETTE.halo){
        this.parent = parent;
        this.arrow = new THREE.Mesh(
            new THREE.ConeBufferGeometry(1, 1.7, 4).rotateY(Math.PI / 4).rotateZ(-Math.PI / 2),
            new THREE.MeshPhongMaterial({ color: colour, emissive: new THREE.Color(colour).multiplyScalar(0.55), depthTest: false, transparent: true, flatShading: true })
        );
        this.arrow.renderOrder = 1002;
        this.arrow.visible = false;
        parent.add(this.arrow);
    }

    hide(){
        this.arrow.visible = false;
    }

    // Towards the middle of something this wide and tall, in game coordinates. Leave
    // the size out for something small, which the scores can hide as well.
    update({ time, view, showGui }, x, y, width = 0, height = 0){
        const covered = !width && x < view.left + SCORES.width / view.scale && y < view.top + SCORES.height / view.scale;
        const outside = covered || x < view.left - width / 2 || x > view.right + width / 2 || y - height / 2 > view.bottom || y + height / 2 < view.top;
        this.arrow.visible = outside && showGui;
        if(!this.arrow.visible) return;
        const pad = MARGIN.side / view.scale, tall = view.bottom - view.top;
        const top = Math.min(MARGIN.top / view.scale, tall * 0.4), bottom = Math.min(MARGIN.bottom / view.scale, tall * 0.3);
        const px = clamp(x, view.left + pad, view.right - pad), py = clamp(y, view.top + top, view.bottom - bottom);
        this.arrow.position.set(px, -py, 0);
        this.arrow.rotation.z = Math.atan2(py - y, x - px);
        this.arrow.scale.setScalar((22 + 3 * Math.sin(time * 6)) / view.scale);
    }

    dispose(){
        this.parent.remove(this.arrow);
        this.arrow.geometry.dispose();
        this.arrow.material.dispose();
    }
}
