// @ts-check
import {spiralProfileShader} from './spiral.js';
// The CPU counterpart is field.js. Keep formulas aligned; GPU probes test their agreement.
export const fieldShader = /* glsl */`
${spiralProfileShader}
    uniform uint fieldSeed;
    uniform float irregularity, detailStrength;
    uniform int componentCount, detailOctaves, editCount;
    uniform mat4 componentLocal[16];
    uniform vec4 componentShape[16], componentMeta[16];
    uniform float componentRadius[16];
    uniform sampler2D curveData,curveCells,curveIndices;
    uniform ivec2 curveDataSize,curveIndexSize;
    uniform sampler2D brushData, brushCells, brushIndices;
    uniform ivec2 brushDataSize, brushIndexSize;
    uniform vec3 boundsMin, boundsMax;
    const ivec3 brushGrid=ivec3(16,8,16);
    float ease(float v){ return v*v*(3.0-2.0*v); }
    float weight(float footprint,float frequency){return 1.0-smoothstep(0.2,0.5,footprint*frequency);}
    float hashCell(ivec3 p,uint seed){
        uint n=uint(p.x)*374761393u ^ uint(p.y)*668265263u ^ uint(p.z)*2147483647u ^ seed*1274126177u;
        n=(n^(n>>13u))*1274126177u;
        return float(n^(n>>16u))/4294967295.0;
    }
    float noiseValue(vec3 p,uint seed){
        ivec3 cell=ivec3(floor(p)); vec3 u=fract(p); u=u*u*(3.0-2.0*u);
        float a=mix(hashCell(cell,seed),hashCell(cell+ivec3(1,0,0),seed),u.x);
        float b=mix(hashCell(cell+ivec3(0,1,0),seed),hashCell(cell+ivec3(1,1,0),seed),u.x);
        float c=mix(hashCell(cell+ivec3(0,0,1),seed),hashCell(cell+ivec3(1,0,1),seed),u.x);
        float d=mix(hashCell(cell+ivec3(0,1,1),seed),hashCell(cell+ivec3(1,1,1),seed),u.x);
        return mix(mix(a,b,u.y),mix(c,d,u.y),u.z);
    }
    vec4 brushTexel(int index){return texelFetch(brushData,ivec2(index%brushDataSize.x,index/brushDataSize.x),0);}
    vec4 curveTexel(int index){return texelFetch(curveData,ivec2(index%curveDataSize.x,index/curveDataSize.x),0);}
    float curveDensity(vec3 p,vec3 local,int component){
        if(any(lessThan(p,boundsMin))||any(greaterThan(p,boundsMax)))return 0.0;
        ivec3 cell=clamp(ivec3((p-boundsMin)/(boundsMax-boundsMin)*vec3(brushGrid)),ivec3(0),brushGrid-1);
        int ci=cell.x+16*(cell.y+8*cell.z);
        vec2 entry=texelFetch(curveCells,ivec2(ci%64,ci/64),0).rg;float value=0.0;
        for(int j=0;j<int(entry.y);j++){
            int ref=int(entry.x)+j,index=int(texelFetch(curveIndices,ivec2(ref%curveIndexSize.x,ref/curveIndexSize.x),0).r)*5;
            vec4 profile=curveTexel(index+4);if(int(profile.z)!=component)continue;
            vec4 a=curveTexel(index),b=curveTexel(index+1);
            if(any(lessThan(local,min(a.xyz,b.xyz)-vec3(profile.w)))||any(greaterThan(local,max(a.xyz,b.xyz)+vec3(profile.w))))continue;
            vec3 d=b.xyz-a.xyz;float len=dot(d,d),t=clamp(dot(local-a.xyz,d)/len,0.0,1.0);
            float w=mix(a.w,b.w,t);vec4 across=curveTexel(index+2),up=curveTexel(index+3);
            float h=mix(across.w,up.w,t);vec3 v=local-mix(a.xyz,b.xyz,t);
            vec3 q=vec3(dot(v,across.xyz)/w,dot(v,up.xyz)/h,dot(v,d)/sqrt(len)/w);
            float squared=dot(q,q);if(squared<25.0)value=max(value,exp(-0.5*squared)*mix(profile.x,profile.y,t));
        }return value;
    }
    float editedDensity(float density,vec3 p){
        if(editCount==0 || any(lessThan(p,boundsMin)) || any(greaterThan(p,boundsMax))) return density;
        ivec3 cell=clamp(ivec3((p-boundsMin)/(boundsMax-boundsMin)*vec3(brushGrid)),ivec3(0),brushGrid-1);
        int cellIndex=cell.x+brushGrid.x*(cell.y+brushGrid.y*cell.z);
        vec2 entry=texelFetch(brushCells,ivec2(cellIndex%64,cellIndex/64),0).rg;
        int count=int(entry.y), offset=int(entry.x);
        // Each cell contains every intersecting brush, in authoring order. No truncated lists.
        for(int i=0;i<count;i++){
            int ref=offset+i;
            int index=int(texelFetch(brushIndices,ivec2(ref%brushIndexSize.x,ref/brushIndexSize.x),0).r);
            vec4 b=brushTexel(index*2); float q=length(p-b.xyz)/b.w;
            if(q<1.0) density=clamp(density+brushTexel(index*2+1).x*(1.0-ease(q)),0.0,1.0);
        }
        return density;
    }
    float proceduralDensity(vec3 p,float footprint){
        float coarse=0.0, coarseWeight=weight(footprint,10.0); bool coarseReady=coarseWeight<=0.0;
        float plain=0.0, textured=0.0;
        for(int i=0;i<16;i++){
            if(i>=componentCount) break;
            vec4 meta=componentMeta[i], a=componentShape[i];
            if(meta.y==0.0) continue;
            vec3 q=(componentLocal[i]*vec4(p,1.0)).xyz;
            float r=length(q.xz);
            if(meta.x!=4.0&&meta.x!=0.0&&(r>=componentRadius[i] || abs(q.y)>=meta.w)) continue;
            float value,edge=1.0,kind=meta.x;
            if((kind==2.0 || kind==3.0) && !coarseReady){coarse=(noiseValue(p*vec3(5.0,10.0,5.0),fieldSeed)-0.5)*coarseWeight;coarseReady=true;}
            if(kind==4.0)value=curveDensity(p,q,i);
            else if(kind==0.0){ vec3 v=q/a.xyz;float squared=dot(v,v);value=squared>=25.0?0.0:exp(-0.5*squared); }
            else {
                float h=kind==2.0?a.w:kind==1.0?a.y:a.z;
                float vertical=exp(-0.5*pow((q.y-irregularity*0.035*sin(q.x*8.0+q.z*5.0))/h,2.0));
                if(kind==1.0){float radial=r/a.x;value=exp(-radial)*(.65+.175*radial);edge=1.-smoothstep(4.,5.,radial);}
                else if(kind==3.0){float radial=(r-a.x+coarse*irregularity*.1)/a.y;value=exp(-.5*radial*radial);edge=1.-smoothstep(4.,5.,abs(radial));}
                else {
                    float radial=r/componentRadius[i],phase=atan(q.z,q.x)-log(max(radial,.07))*a.y+coarse*irregularity*.8;
                    value=spiralArmProfile(phase,a.x,max(r,.1*componentRadius[i])/(a.z*(.45+.65*radial)))*(.65+.35*radial);
                    edge=1.-smoothstep(.8,1.,radial);
                }
                value*=vertical;
            }
            value*=meta.y*edge;
            if(meta.z==1.0) textured+=value; else plain+=value;
        }
        float detail=0.0, frequency=32.0, amplitude=0.5;
        float fine=0.5;
        if(textured!=0.0){
            if(!coarseReady)coarse=(noiseValue(p*vec3(5.0,10.0,5.0),fieldSeed)-0.5)*coarseWeight;
            float fineWeight=weight(footprint,32.0);
            if(fineWeight>0.0)fine+=(noiseValue(p*vec3(22.0,32.0,22.0),fieldSeed+9u)-0.5)*fineWeight;
        }
        if(detailStrength>0.0 && textured!=0.0){
            for(int i=0;i<6;i++){
                if(i>=detailOctaves) break;
                float w=weight(footprint,frequency); if(w<=0.0) break;
                detail+=amplitude*w*(noiseValue(p*frequency,fieldSeed+31u+uint(i))*2.0-1.0);
                frequency*=2.0; amplitude*=0.65;
            }
        }
        float density=clamp(plain+textured*(0.65+coarse*irregularity*0.7+fine*0.35)*(1.0+detail*detailStrength),0.0,1.0);
        return editedDensity(density,p);
    }
`;
