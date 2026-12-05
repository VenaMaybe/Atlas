import test from 'node:test';
import assert from 'node:assert/strict';
import {spiralArmProfile} from '../libraries/galaxy/spiral.js';
import {sampleComponent} from '../libraries/galaxy/field.js';
import {newComponent} from '../libraries/galaxy/authoring.js';
test('whole arm patterns retain the original Gaussian wrapped-angle profile',()=>{
 for(const arms of [1,2,3,7,10])for(let i=0;i<200;i++){const phase=i*.17-16,scale=.5+i*.1,offset=Math.atan2(Math.sin(phase*arms),Math.cos(phase*arms))/arms;assert.equal(spiralArmProfile(phase,arms,scale),Math.exp(-.5*(offset*scale)**2));}
});
test('fractional arm profiles are periodic and bounded across the polar branch cut',()=>{
 for(const arms of [1.1,1.5,2.55454545,3.9,9.99])for(let i=0;i<100;i++){const phase=i*.12-6,scale=.5+i*.1,a=spiralArmProfile(phase,arms,scale),b=spiralArmProfile(phase+2*Math.PI,arms,scale);assert.ok(a>=0&&a<=1);assert.ok(Math.abs(a-b)<1e-12);}
 const c=newComponent('spiral','fractional');c.parameters=[2.55454545,2.4,.1,.445];c.density=.82;
 for(let i=100;i<980;i++){const r=i/1000,a=sampleComponent([-r,0,1e-7],c),b=sampleComponent([-r,0,-1e-7],c);assert.ok(Math.abs(a-b)<1e-5,'no negative-X seam at '+r);}
});
test('fractional profiles morph continuously through whole counts',()=>{
 for(let count=2;count<=9;count++)for(let i=0;i<60;i++){const phase=i*.1,exact=spiralArmProfile(phase,count,8);assert.ok(Math.abs(spiralArmProfile(phase,count-1e-5,8)-exact)<1e-8);assert.ok(Math.abs(spiralArmProfile(phase,count+1e-5,8)-exact)<1e-8);}
 assert.equal(spiralArmProfile(1,2.5,3),(spiralArmProfile(1,2,3)+spiralArmProfile(1,3,3))*.5);
});
