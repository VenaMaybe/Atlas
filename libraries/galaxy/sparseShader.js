// @ts-check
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
int sampledLevel=-1;
vec4 fetch(sampler2D image,vec2 size,int index){return texelFetch(image,ivec2(index%int(size.x),index/int(size.x)),0);}
vec4 source(int id,int offset){return fetch(sources,sourceSize,id*9+offset);}
mat4 local(int id){return mat4(source(id,0),source(id,1),source(id,2),source(id,3));}
vec2 range(int id,vec3 o,vec3 d){mat4 m=local(id);vec3 p=(m*vec4(o,1.)).xyz,v=mat3(m)*d,lo=source(id,7).xyz,hi=source(id,8).xyz;float a=-1e30,b=1e30;
    for(int axis=0;axis<3;axis++){if(abs(v[axis])<1e-12){if(p[axis]<lo[axis]||p[axis]>hi[axis])return vec2(1e30,-1e30);}else{float x=(lo[axis]-p[axis])/v[axis],y=(hi[axis]-p[axis])/v[axis];a=max(a,min(x,y));b=min(b,max(x,y));}}
    return vec2(orthographic?a:max(a,0.),b);}
vec4 sampleSource(int id,vec3 world){sampledLevel=-1;mat4 frame=local(id);vec3 p=(frame*vec4(world,1.)).xyz,lo=source(id,4).xyz,hi=source(id,5).xyz;
    if(any(lessThan(p,source(id,7).xyz))||any(greaterThan(p,source(id,8).xyz)))return vec4(0.);
    if(any(lessThan(p,lo))||any(greaterThan(p,hi)))return vec4(0.);
    float cone=lodOrthographic?1.:length(world-lodCameraFrame);
    float rootError=source(id,6).w;int node=int(source(id,4).w),slot=-1;vec3 savedLow=lo,savedHigh=hi;
    for(int traversed=0;traversed<65536;traversed++){vec4 entry=fetch(nodes,vec2(256.),node);if(entry.x>=0.){slot=int(entry.x);sampledLevel=int(entry.z);savedLow=lo;savedHigh=hi;}
        if(entry.y<0.||(maxLevel>=0&&int(entry.z)>=maxLevel)||rootError*(hi.x-lo.x)<=cone*lodError)break;vec3 center=(lo+hi)*.5;if(any(lessThanEqual(center,lo))||any(greaterThanEqual(center,hi)))break;ivec3 child=ivec3(greaterThanEqual(p,center));node=int(entry.y)+child.x+2*child.y+4*child.z;
        lo=mix(lo,center,vec3(child));hi=mix(center,hi,vec3(child));}
    if(slot<0)return vec4(0.);float side=atlasSide;vec3 base=vec3(float(slot%int(side)),float((slot/int(side))%int(side)),float(slot/int(side*side)))*18.;
    vec3 uv=(base+vec3(1.)+(p-savedLow)/(savedHigh-savedLow)*16.)/atlasSize;return texture(atlas,uv);}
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
        float ds=(b-a)/float(steps);
        for(int step=0;step<steps;step++){vec3 p=origin+direction*(a+(float(step)+.5)*ds);vec3 channels=vec3(0.);
            for(int j=0;j<count;j++){int id=int(fetch(references,referenceSize,offset+j).x);vec3 value=sampleSource(id,p).rgb;channels+=value;if(value.r>debugPeak){debugPeak=value.r;debugLevel=sampledLevel;}}
            channels.r=clamp(channels.r,0.,1.);
            optical+=channels.r*ds;emission+=channels.g*ds;dust+=channels.b*ds;peak=max(peak,channels.r);}
        cursor=b+max(1e-7,abs(b)*1e-7);
    }
    if(debugMode==1){gl_FragColor=vec4(debugLevel<0?vec3(0.):debugPalette[clamp(debugLevel,0,20)],1.);return;}
    gl_FragColor=vec4(vec3(optical,emission,dust)*exposure,peak);
}`;
