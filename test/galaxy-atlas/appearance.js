// @ts-check
/** @typedef {'auto'|'procedural'|'sampled'|'reference'} Backend */
/** @typedef {{pigment:number, contours:number, grain:number, style:string, color:string, paper:string, semantic:boolean, grid:boolean, systems:boolean, cut:boolean, section:number, quality:number, tilt:number, backend:Backend, resolution:number, sectionOnly:boolean, interactive:boolean, diagnostics:boolean,previewPreset:'balanced'|'performance'|'unlimited'}} Appearance */
/** @type {Readonly<Appearance>} */
export const defaultAppearance = Object.freeze({ pigment: 0.65, contours: 0.28, grain: 0.25, style: 'wash', color: '#7fa9b5', paper: '#faf9f5', semantic: true, grid: true, systems: true, cut: false, section: 0, quality: 112, tilt: 0, backend: 'auto', resolution: 0.5, sectionOnly: false, interactive: true, diagnostics: false,previewPreset:'balanced' });
