// @ts-check
// The lab and map interpret combined optical density with the same cartographic material.
// Keep the original lab modes as a compatibility reference for saved studies.
export const cartographicAlphaBody = `
                float alpha=1.0-exp(-optical*pigment*9.0);
                float bands=peak*10.0, edgeDistance=abs(fract(bands+0.5)-0.5), width=max(fwidth(bands),0.018);
                float line=(1.0-smoothstep(width*0.35,width*1.2,edgeDistance))*smoothstep(0.035,0.12,peak);
                if(style==1) alpha=alpha*0.12+line*contour*0.85;
                else if(style==2) alpha=floor(alpha*7.0)/7.0+line*contour*0.3;
                else alpha+=line*contour*0.28;
`;
/** Unified main-map wash: continuous control of quantization and independent ink layers. */
export const watercolorAlphaBody = `
                float continuousAlpha=1.0-exp(-optical*pigment*9.0);
                float quantizedAlpha=floor(continuousAlpha*bandCount)/bandCount;
                float alpha=mix(continuousAlpha,quantizedAlpha,quantization)*washOpacity;
                float bands=peak*10.0, edgeDistance=abs(fract(bands+0.5)-0.5), width=max(fwidth(bands),0.018);
                float line=(1.0-smoothstep(width*0.35,width*1.2,edgeDistance))*smoothstep(0.035,0.12,peak);
                // 1 matches the former Density contours mode at full contour intensity.
                alpha+=line*contour*0.85;
`;
export const pigmentCompositeShader = `varying vec2 screen; uniform sampler2D map; uniform float grain; void main(){
            gl_FragColor=texture2D(map,screen*0.5+0.5);
            float n=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453);
            gl_FragColor.a*=1.0-grain*0.35*n;
            #include <colorspace_fragment>
        }`;
