// @ts-check
import * as THREE from 'three';
import { brickSize } from './producer.js';
/** Shared sparse GPU storage. Subvolume uploads use the public Three.js copy API;
 * no renderer-private texture handles, full-atlas uploads per page, or readbacks.
 * @param {ReturnType<import('./pageCache.js').createPageCache>} cache */
export function createBrickAtlas(cache){
    const side=Math.ceil(Math.cbrt(cache.stats().slots)),size=side*brickSize;
    // Allocate GPU storage without creating and uploading an empty CPU copy of
    // the entire atlas. Only produced bricks are uploaded below. Page readiness
    // prevents the renderer from sampling any uninitialized slot.
    const storageBytes=size**3*4*Float32Array.BYTES_PER_ELEMENT;
    const texture=new THREE.Data3DTexture(null,size,size,size);texture.source.dataReady=false;
    texture.type=THREE.FloatType;texture.format=THREE.RGBAFormat;texture.minFilter=texture.magFilter=THREE.LinearFilter;texture.unpackAlignment=1;texture.needsUpdate=true;
    const nodeData=new Float32Array(65536*4),nodes=new THREE.DataTexture(nodeData,256,256,THREE.RGBAFormat,THREE.FloatType);nodes.needsUpdate=true;
    /** @type {Map<number,import('./pageCache.js').Page>} */const pending=new Map();
    /** Slot content identity permits clean pages in forked recipes to share GPU data. */
    /** @type {Map<number,NonNullable<import('./pageCache.js').Page['data']>>} */const uploaded=new Map();
    let uploadCount=0,dirty=true,disposed=false;
    const changed=()=>{dirty=true;};
    return {
        texture,nodes,side,size,changed,
        /** @param {import('./pageCache.js').Page} page */
        produced(page){if(page.slot>=0)pending.set(page.id,page);dirty=true;},
        /** @param {THREE.WebGLRenderer} renderer */
        flush(renderer){if(disposed||renderer.getContext().isContextLost())return;
            renderer.initTexture(texture);
            let count=0;
            for(const [id,page] of pending){pending.delete(id);if(page.slot<0||!page.data)continue;
                if(uploaded.get(page.slot)===page.data)continue;
                const source=new THREE.Data3DTexture(page.data.data,brickSize,brickSize,brickSize);source.format=THREE.RGBAFormat;source.type=THREE.FloatType;source.unpackAlignment=1;
                const slot=page.slot,position=new THREE.Vector3(slot%side*brickSize,Math.floor(slot/side)%side*brickSize,Math.floor(slot/(side*side))*brickSize);
                renderer.copyTextureToTexture(source,texture,null,position);source.dispose();
                uploaded.set(slot,page.data);uploadCount++;dirty=true;if(++count>=2)break;
            }
            if(dirty){nodeData.fill(-1);
                // Compact generation IDs avoid hashing a complete serialized
                // galaxy recipe six times per node on every upload batch.
                const resident=new Set(cache.nodes.filter(page=>page.data&&uploaded.get(page.slot)===page.data).map(page=>JSON.stringify([cache.recipes.get(page.key)?.epoch,page.level,page.bounds.min])));
                for(const page of cache.nodes){if(page.id>=65536)break;const offset=page.id*4;
                const ready=!!page.data&&uploaded.get(page.slot)===page.data,epoch=cache.recipes.get(page.key)?.epoch;
                let missing=0;if(ready)for(let axis=0;axis<3;axis++)for(let side=0;side<2;side++){const min=page.bounds.min.slice();min[axis]+=(side?1:-1)*(page.bounds.max[axis]-page.bounds.min[axis]);if(!resident.has(JSON.stringify([epoch,page.level,min])))missing|=1<<(axis*2+side);}
                nodeData[offset]=ready?page.slot:-1;nodeData[offset+1]=page.children;nodeData[offset+2]=page.level;nodeData[offset+3]=missing;}
                nodes.needsUpdate=true;dirty=false;}
        },
        ready:/** @param {number} id */(id)=>!!cache.nodes[id]?.data&&uploaded.get(cache.nodes[id].slot)===cache.nodes[id].data,
        reset(){uploaded.clear();pending.clear();texture.needsUpdate=true;for(const page of cache.nodes)if(page.slot>=0&&page.data)pending.set(page.id,page);dirty=true;},
        stats:()=>({bytes:storageBytes+nodeData.byteLength,uploads:uploadCount,queuedUploads:pending.size,ready:uploaded.size}),
        dispose(){disposed=true;texture.dispose();nodes.dispose();pending.clear();uploaded.clear();}
    };
}
