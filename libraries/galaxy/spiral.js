// @ts-check
/** A periodic integer-arm Gaussian profile, independent of the atan2 branch cut.
 * @param {number} phase @param {number} count @param {number} distanceScale */
function integerProfile(phase,count,distanceScale){const offset=Math.atan2(Math.sin(phase*count),Math.cos(phase*count))/count;return Math.exp(-.5*(offset*distanceScale)**2);}
/** Fractional counts morph adjacent whole-arm patterns. Each endpoint is periodic;
 * the blend is periodic too and keeps integer recipes exactly unchanged.
 * @param {number} phase @param {number} arms @param {number} distanceScale */
export function spiralArmProfile(phase,arms,distanceScale){const count=Math.max(1,arms),low=Math.floor(count),fraction=count-low,a=integerProfile(phase,low,distanceScale);if(!fraction)return a;const t=fraction*fraction*(3-2*fraction);return a*(1-t)+integerProfile(phase,low+1,distanceScale)*t;}
export const spiralProfileShader=`
float integerSpiralProfile(float phase,float count,float distanceScale){float offset=atan(sin(phase*count),cos(phase*count))/count;return exp(-.5*pow(offset*distanceScale,2.));}
float spiralArmProfile(float phase,float arms,float distanceScale){float count=max(1.,arms),low=floor(count),fraction=count-low;float a=integerSpiralProfile(phase,low,distanceScale);if(fraction==0.)return a;return mix(a,integerSpiralProfile(phase,low+1.,distanceScale),smoothstep(0.,1.,fraction));}
`;
