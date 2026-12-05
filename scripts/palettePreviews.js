// @ts-check
/** Object illustrations remain app-owned; the tile component only lays them out.
 * @param {string} type */
export function objectPalettePreview(type) {
    const preview = document.createElement('span');
    preview.className = `add-object-preview add-${type}-preview`;
    if (type === 'label') preview.textContent = 'Aa';
    if (type === 'other') preview.textContent = '?';
    return preview;
}

/** Labels and illustrative density thumbnails; these are shape previews, not UI icons.
 * @type {Record<string, {label: string}>} */
export const galaxyPaletteItems = {
    gaussian: {label: 'Gaussian'}, bar: {label: 'Bar'}, void: {label: 'Void'},
    disk: {label: 'Disk'}, spiral: {label: 'Spiral'}, ring: {label: 'Ring'},
    curve: {label: 'Curve'}, group: {label: 'Group'}, add: {label: 'Add density'},
    carve: {label: 'Carve'}, noise: {label: 'Noise'}, warp: {label: 'Warp'},
    mask: {label: 'Mask'}, brush: {label: 'Brush'}
};
/** Shared thumbnails avoid repeating drawing work when another Add window opens.
 * @type {Map<string, HTMLCanvasElement>} */
const thumbnails = new Map();
/** Small, stable illustrations of each shape or operation, independent of scene data.
 * @param {string} kind @param {number} x @param {number} y */
function thumbnailDensity(kind, x, y) {
    const gaussian = (/** @type {number} */ a, /** @type {number} */ b) => Math.exp(-4 * (a*a + b*b));
    const radius = Math.hypot(x, y / .63);
    const cloud = gaussian(x, y) * (.72 + .2*Math.sin(13*x + 3*Math.sin(9*y)) + .08*Math.cos(25*y-9*x));
    switch (kind) {
        case 'gaussian': return gaussian(x / .75, y / .82);
        case 'bar': return gaussian((x + .42*y) / .85, (y - .42*x) / .22);
        case 'disk': return Math.exp(-3.5*radius) * Math.max(0, 1-radius);
        case 'ring': return Math.exp(-Math.pow((radius - .58) / .115, 2));
        case 'spiral': {
            const angle = Math.atan2(y / .72, x), r = Math.hypot(x, y / .72);
            return Math.exp(-Math.pow(Math.sin(2*(angle - 4*r)) / .26, 2)) * Math.exp(-2*r*r) * Math.min(1, r*9) + .5*gaussian(x*5,y*5);
        }
        case 'curve': return Math.exp(-Math.pow((y + .45*Math.sin(3*x)) / .16, 2)) * Math.exp(-Math.pow(x / .78, 8));
        case 'void': return cloud * (1 - gaussian(x*2.6, y*2.6));
        case 'add': return .35*cloud + .8*gaussian((x-.12)*2, (y+.08)*2);
        case 'carve': return cloud * (1 - gaussian((x-.12)*2.6, (y+.08)*2.6));
        case 'noise': return cloud;
        case 'warp': return gaussian(x/.8, (y + .22*Math.sin(6*x))/.24);
        case 'mask': return cloud * Math.max(0, Math.min(1, (x+.15)*5));
        case 'brush': return gaussian(x*1.8, y*1.8);
        default: return 0;
    }
}
/** @param {string} kind */
export function galaxyPalettePreview(kind) {
    let source = thumbnails.get(kind);
    if (!source) {
        source = document.createElement('canvas'); source.width = source.height = 96;
        const context = source.getContext('2d');
        if (context) {
            if (kind === 'group') {
                // Several separate concentrations inside one common spatial frame.
                context.strokeStyle = '#7fa9b566'; context.lineWidth = 2;
                context.strokeRect(12, 12, 72, 72);
                for (const [x,y,r] of [[31,33,18],[64,39,15],[49,65,20]]) {
                    const gradient = context.createRadialGradient(x-r*.2,y-r*.2,0,x,y,r);
                    gradient.addColorStop(0,'#c5e2e9'); gradient.addColorStop(.45,'#6b9daa'); gradient.addColorStop(1,'#6b9daa00');
                    context.fillStyle = gradient; context.fillRect(x-r,y-r,r*2,r*2);
                }
            } else {
                const pixels = context.createImageData(96,96);
                for (let y=0; y<96; y++) for (let x=0; x<96; x++) {
                    const px=(x-47.5)/45, py=(y-47.5)/45;
                    const density=Math.min(1,Math.max(0,thumbnailDensity(kind,px,py)));
                    const offset=(y*96+x)*4, light=Math.max(0,1-Math.hypot(px+.25,py+.3));
                    pixels.data[offset]=105+75*light;
                    pixels.data[offset+1]=158+55*light;
                    pixels.data[offset+2]=177+50*light;
                    pixels.data[offset+3]=Math.min(255,Math.round(density*330));
                }
                context.putImageData(pixels,0,0);
                if (kind === 'brush') {
                    context.strokeStyle='#b5d9e4';context.lineWidth=1.5;
                    context.beginPath();context.arc(48,48,21,0,Math.PI*2);context.stroke();
                }
            }
        }
        thumbnails.set(kind,source);
    }
    const preview = document.createElement('canvas'); preview.width=preview.height=96;
    preview.className='galaxy-palette-preview'; preview.getContext('2d')?.drawImage(source,0,0);
    return preview;
}
