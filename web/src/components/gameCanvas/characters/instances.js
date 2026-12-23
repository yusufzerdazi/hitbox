import * as THREE from 'three';

// Every player's legs, shoes, sweat and ground shadows are drawn with one call
// per part. reset(), add() for each, then commit(), every frame.
class Instances {
    constructor(parent, geometry, material, { capacity, outline = null, shadow = false, renderOrder = 0 }){
        this.capacity = capacity;
        this.count = 0;
        this.tints = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
        this.tints.setUsage(THREE.DynamicDrawUsage);
        geometry.setAttribute('tint', this.tints);
        this.mesh = new THREE.InstancedMesh(geometry, material, capacity);
        this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.mesh.castShadow = shadow;
        this.mesh.renderOrder = renderOrder;
        this.meshes = [this.mesh];
        if(outline){
            const hull = new THREE.InstancedMesh(geometry, outline, capacity);
            hull.instanceMatrix = this.mesh.instanceMatrix;
            this.meshes.push(hull);
        }
        this.parent = parent;
        this.meshes.forEach(m => parent.add(m));
    }

    reset(){
        this.count = 0;
    }

    add(matrix, r, g, b){
        if(this.count >= this.capacity) return;
        matrix.toArray(this.mesh.instanceMatrix.array, this.count * 16);
        const i = this.count * 3;
        this.tints.array[i] = r;
        this.tints.array[i + 1] = g;
        this.tints.array[i + 2] = b;
        this.count++;
    }

    commit(){
        this.meshes.forEach(m => {
            m.count = this.count;
            m.visible = this.count > 0;
        });
        if(this.count === 0) return;
        this.mesh.instanceMatrix.updateRange.count = this.count * 16;
        this.mesh.instanceMatrix.needsUpdate = true;
        this.tints.updateRange.count = this.count * 3;
        this.tints.needsUpdate = true;
    }

    dispose(){
        this.meshes.forEach(m => {
            this.parent.remove(m);
            m.material.dispose();
        });
        this.mesh.geometry.dispose();
    }
}

export default Instances;
