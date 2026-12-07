// @ts-check
import {brickSize,brickBorder,brickInterior} from './producer.js';
/** Data-driven tile references and page indirection replace the fixed sampler array.
 * The shader never scans off-screen galaxies. Contributor counts are dynamic and
 * lists are complete. All resolved contributions combine before material mapping. */
export const sparseShader=`
precision highp float;precision highp sampler3D;
varying vec2 screen;
uniform sampler3D atlas;
uniform sampler2D nodes,sources,tiles,references;
uniform vec2 sourceSize,tileSize,referenceSize,pixels;
uniform float atlasSide,atlasSize,exposure,lodError;
uniform mat3 basis;uniform vec3 cameraFrame,lodCameraFrame;uniform bool lodOrthographic;uniform vec4 lens;uniform bool orthographic;
uniform int steps,debugMode,maxLevel;uniform vec3 debugPalette[21];
uniform bool contourPeaks;
bool smoothPeak=false;
int sampledLevel=-1;
vec4 fetch(sampler2D image,vec2 size,int index){return texelFetch(image,ivec2(index%int(size.x),index/int(size.x)),0);}
vec4 source(int id,int offset){return fetch(sources,sourceSize,id*9+offset);}
vec3 sourcePreview(int id,vec3 value){if(source(id,5).w<1.5)return value;vec3 meta=source(id,6).xyz;return vec3(value.r>0.?exp2(log2(value.r)-meta.r):0.,value.g>0.?exp2(log2(value.g)-meta.g):0.,value.b>0.?exp2(log2(value.b)-meta.b):0.);}
mat4 local(int id){return mat4(source(id,0),source(id,1),source(id,2),source(id,3));}
vec2 range(int id,vec3 o,vec3 d){mat4 m=local(id);vec3 p=(m*vec4(o,1.)).xyz,v=mat3(m)*d,lo=source(id,7).xyz,hi=source(id,8).xyz;float a=-1e30,b=1e30;
    for(int axis=0;axis<3;axis++){if(abs(v[axis])<1e-12){if(p[axis]<lo[axis]||p[axis]>hi[axis])return vec2(1e30,-1e30);}else{float x=(lo[axis]-p[axis])/v[axis],y=(hi[axis]-p[axis])/v[axis];a=max(a,min(x,y));b=min(b,max(x,y));}}
    return vec2(orthographic?a:max(a,0.),b);}
vec4 sampleSlot(int slot,vec3 lo,vec3 hi,vec3 p){float side=atlasSide;vec3 base=vec3(float(slot%int(side)),float((slot/int(side))%int(side)),float(slot/int(side*side)))*${brickSize}.;
    vec3 q=vec3(${brickBorder}.)+(p-lo)/(hi-lo)*${brickInterior}.;
    if(!smoothPeak)return textureLod(atlas,(base+q)/atlasSize,0.);
    // Positive cubic B-spline weights need eight hardware trilinear fetches.
    // Border samples keep the entire kernel inside this slot, including faces.
    vec3 i=floor(q-.5),f=q-.5-i,one=1.-f;
    vec3 w0=one*one*one/6.,w1=(3.*f*f*f-6.*f*f+4.)/6.,w2=(-3.*f*f*f+3.*f*f+3.*f+1.)/6.,w3=f*f*f/6.;
    vec3 g0=w0+w1,g1=w2+w3,h0=base+i-.5+w1/g0,h1=base+i+1.5+w3/g1;
    vec4 value=vec4(0.);
    for(int z=0;z<2;z++)for(int y=0;y<2;y++)for(int x=0;x<2;x++){
        vec3 uv=vec3(x==0?h0.x:h1.x,y==0?h0.y:h1.y,z==0?h0.z:h1.z)/atlasSize;
        value+=textureLod(atlas,uv,0.)*(x==0?g0.x:g1.x)*(y==0?g0.y:g1.y)*(z==0?g0.z:g1.z);
    }return value;}
// Quadrature always uses trilinear filtering. Keep its entry point explicit so
// drivers cannot expand the cubic peak filter again for both ancestor samples.
vec4 sampleLinearSlot(int slot,vec3 lo,vec3 hi,vec3 p){float side=atlasSide;
    vec3 base=vec3(float(slot%int(side)),float((slot/int(side))%int(side)),float(slot/int(side*side)))*${brickSize}.;
    vec3 q=vec3(${brickBorder}.)+(p-lo)/(hi-lo)*${brickInterior}.;
    return textureLod(atlas,(base+q)/atlasSize,0.);}
vec4 sampleSource(int id,vec3 world){sampledLevel=-1;mat4 frame=local(id);vec3 p=(frame*vec4(world,1.)).xyz,lo=source(id,4).xyz,hi=source(id,5).xyz;
    if(any(lessThan(p,source(id,7).xyz))||any(greaterThan(p,source(id,8).xyz)))return vec4(0.);
    if(any(lessThan(p,lo))||any(greaterThan(p,hi)))return vec4(0.);
    float cone=lodOrthographic?1.:length(world-lodCameraFrame);
    float rootError=source(id,6).w;
    float desiredLevel=lodError>0.?max(0.,log2(max(1e-30,rootError*(hi.x-lo.x)/max(1e-30,cone*lodError)))):1e20;
    if(maxLevel>=0)desiredLevel=min(desiredLevel,float(maxLevel));
    int node=int(source(id,4).w),slot=-1,parentSlot=-1;float level=0.,parentLevel=0.;vec3 savedLow=lo,savedHigh=hi,parentLow=lo,parentHigh=hi;vec4 smoothValue=vec4(0.);
    for(int traversed=0;traversed<65536;traversed++){vec4 entry=fetch(nodes,vec2(256.),node);if(entry.x>=0.){
        if(smoothPeak){float blend=slot<0?1.:clamp((desiredLevel-level)/max(1.,entry.z-level),0.,1.);
            if(slot>=0){vec3 cell=(p-lo)/(hi-lo)*${brickInterior}.;int missing=int(entry.w);
                for(int axis=0;axis<3;axis++){if((missing&(1<<(axis*2)))!=0)blend*=smoothstep(0.,2.,cell[axis]);if((missing&(1<<(axis*2+1)))!=0)blend*=smoothstep(0.,2.,${brickInterior}.-cell[axis]);}}
            smoothValue=mix(smoothValue,sampleSlot(int(entry.x),lo,hi,p),blend);}
        parentSlot=slot;parentLow=savedLow;parentHigh=savedHigh;parentLevel=level;slot=int(entry.x);level=entry.z;sampledLevel=int(entry.z);savedLow=lo;savedHigh=hi;}
        if(entry.y<0.||(maxLevel>=0&&int(entry.z)>=maxLevel)||rootError*(hi.x-lo.x)<=cone*lodError)break;vec3 center=(lo+hi)*.5;if(any(lessThanEqual(center,lo))||any(greaterThanEqual(center,hi)))break;ivec3 child=ivec3(greaterThanEqual(p,center));node=int(entry.y)+child.x+2*child.y+4*child.z;
        lo=mix(lo,center,vec3(child));hi=mix(center,hi,vec3(child));}
    if(smoothPeak)return smoothValue;
    if(slot<0)return vec4(0.);vec4 value=sampleLinearSlot(slot,savedLow,savedHigh,p);
    if(parentSlot>=0&&lodError>0.){float blend=clamp((desiredLevel-parentLevel)/max(1.,level-parentLevel),0.,1.);value=mix(sampleLinearSlot(parentSlot,parentLow,parentHigh,p),value,blend);}
    return value;}

// Contours use a ray maximum, not an integral. Uniform quadrature samples can
// slide past a thin ridge as the camera tilts, producing repeated false ripples.
// Refine only bracketed maxima; the optical/emission/dust quadrature is unchanged.
void main(){
    vec3 origin=cameraFrame,direction;
    if(orthographic){origin+=basis*vec3((screen-lens.zw)*lens.xy,0.);direction=basis*vec3(0.,0.,-1.);}
    else direction=normalize(basis*vec3((screen+lens.zw)*lens.xy,-1.));
    ivec2 tile=ivec2(gl_FragCoord.xy/16.);vec4 list=texelFetch(tiles,tile,0);int offset=int(list.x),count=int(list.y);
    float cursor=-1e30,optical=0.,emission=0.,dust=0.,peak=0.,debugPeak=0.;int debugLevel=-1;
    // Each pass consumes one or more intersecting support intervals. Empty gaps
    // require no ray samples. The loop bound is data, not a project-wide source cap.
    for(int pass=0;pass<count;pass++){
        float a=1e30,b=-1e30;
        for(int j=0;j<count;j++){int id=int(fetch(references,referenceSize,offset+j).x);vec2 r=range(id,origin,direction);if(r.y>r.x&&r.y>cursor&&r.x<a){a=max(cursor,r.x);b=r.y;}}
        if(b<=a)break;
        for(int merge=0;merge<count;merge++){float previous=b;for(int j=0;j<count;j++){int id=int(fetch(references,referenceSize,offset+j).x);vec2 r=range(id,origin,direction);if(r.y>r.x&&r.x<=b&&r.y>=a)b=max(b,r.y);}if(previous==b)break;}
        float ds=(b-a)/float(steps),intervalPeak=0.,peakPosition=a,previous=0.,beforePrevious=0.,refined=0.;
        // Quadrature and golden-section searches share a single sparse sampler
        // call site. Duplicating it makes drivers inline the full tree traversal
        // and cubic filter repeatedly, causing very long cold shader compilation.
        int step=0,search=-1;bool beginSearch=false,terminal=false;
        float left=0.,right=0.,x=0.,y=0.,fx=0.,fy=0.,best=0.;
        const float ratio=.61803398875;
        for(;;){
            if(search<0&&!beginSearch&&step==steps){
                if(!contourPeaks||debugMode!=0)break;
                if(previous>=beforePrevious&&previous>.035){left=max(a,b-1.5*ds);right=b;}
                else if(intervalPeak>.035&&refined==0.){left=max(a,peakPosition-ds);right=min(b,peakPosition+ds);}
                else break;
                beginSearch=true;terminal=true;
            }
            if(beginSearch){search=0;x=right-ratio*(right-left);y=left+ratio*(right-left);fx=0.;fy=0.;best=0.;beginSearch=false;}
            bool searching=search>=0,chooseRight=search==1||(search>=2&&fx<fy);
            if(search>=2){
                if(chooseRight){left=x;x=y;fx=fy;y=left+ratio*(right-left);}
                else{right=y;y=x;fy=fx;x=right-ratio*(right-left);}
            }
            float distance=searching?(chooseRight?y:x):a+(float(step)+.5)*ds;
            vec3 p=origin+direction*distance,channels=vec3(0.),additive=vec3(0.);
            smoothPeak=searching;
            for(int j=0;j<count;j++){int id=int(fetch(references,referenceSize,offset+j).x);vec3 value=sampleSource(id,p).rgb,preview=sourcePreview(id,value);if(source(id,5).w<.5)channels+=preview;else additive+=preview;if(!searching&&value.r>debugPeak){debugPeak=value.r;debugLevel=sampledLevel;}}
            channels.r=clamp(channels.r,0.,1.);channels+=additive;
            if(searching){
                best=max(best,channels.r);if(chooseRight)fy=channels.r;else fx=channels.r;
                search++;
                if(search==10){refined=max(refined,best);search=-1;if(terminal)break;}
            }else{
                optical+=channels.r*ds;emission+=channels.g*ds;dust+=channels.b*ds;
                if(channels.r>intervalPeak){intervalPeak=channels.r;peakPosition=distance;}
                if(contourPeaks&&debugMode==0&&step>=1&&previous>=max(beforePrevious,channels.r)&&previous>min(beforePrevious,channels.r)&&previous>.035){
                    float center=a+(float(step)-.5)*ds;left=max(a,center-ds);right=center+ds;beginSearch=true;}
                beforePrevious=previous;previous=channels.r;step++;
            }
        }
        smoothPeak=false;
        peak=max(peak,refined>0.?refined:intervalPeak);
        cursor=b+max(1e-7,abs(b)*1e-7);
    }
    if(debugMode==1){gl_FragColor=vec4(debugLevel<0?vec3(0.):debugPalette[clamp(debugLevel,0,20)],1.);return;}
    bool legacyOnly=true;for(int j=0;j<count;j++){int id=int(fetch(references,referenceSize,offset+j).x);if(source(id,5).w>=.5)legacyOnly=false;}
    gl_FragColor=vec4(vec3(optical,emission,dust)*exposure,legacyOnly?min(1.,peak):peak);
}`;
