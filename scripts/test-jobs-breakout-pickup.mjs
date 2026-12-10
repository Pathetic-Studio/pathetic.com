import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import ts from 'typescript';
import * as THREE from 'three';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const temporary=await fs.mkdtemp(path.join(os.tmpdir(),'jobs-pickup-'));
try {
 await fs.symlink(path.join(root,'node_modules'),path.join(temporary,'node_modules'),'dir');
 const source=await fs.readFile(path.join(root,'components/jobs/breakout/weapon-pickup.ts'),'utf8');
 await fs.writeFile(path.join(temporary,'pickup.mjs'),ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2020}}).outputText);
 const {WeaponPickup}=await import(pathToFileURL(path.join(temporary,'pickup.mjs')));
 // Exercise the actual camera conversion without constructing a WebGL renderer.
 // Other imports are only used inside engine methods this test never invokes.
 const engineSource=(await fs.readFile(path.join(root,'components/jobs/breakout/engine.ts'),'utf8')).replace(/^import(?! \* as THREE).*$/gm,'');
 await fs.writeFile(path.join(temporary,'engine.mjs'),ts.transpileModule(engineSource,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2020}}).outputText);
 const {BreakoutEngine}=await import(pathToFileURL(path.join(temporary,'engine.mjs')));
 const scene=new THREE.Scene(),parent=new THREE.Group(),art=new THREE.Group();
 const geometry=new THREE.BoxGeometry(.2,.14,.45),material=new THREE.MeshStandardMaterial(),mesh=new THREE.Mesh(geometry,material);art.add(mesh);parent.add(art);scene.add(parent);
 parent.position.set(1.1,1.6,-2.12);parent.rotation.set(.1,.3,.2);art.rotation.y=Math.PI/2;art.scale.setScalar(1.2);
 const circular={};circular.self=circular;art.userData.propBody=circular;mesh.userData.propBody=circular;
 let disposals=0;geometry.addEventListener('dispose',()=>disposals++);material.addEventListener('dispose',()=>disposals++);
 const pickup=new WeaponPickup(),target=new THREE.Matrix4().compose(new THREE.Vector3(0,2.6,1.8),new THREE.Quaternion().setFromEuler(new THREE.Euler(-.1,0,.2)),art.scale);
 for(const heavy of [false,true])for(const fps of [30,60,120]) {
  pickup.begin(art,scene,10,heavy);const initial=new THREE.Matrix4();pickup.copyPose(initial);
  assert(initial.elements.every((value,i)=>Math.abs(value-art.matrixWorld.elements[i])<1e-10),'Pickup starts at the exact visible desk pose');
  assert.equal(pickup.object.children[0].geometry,geometry);assert.equal(pickup.object.children[0].material,material);
  assert.equal(pickup.object.children[0].userData.propBody,undefined,'Animation must not carry physics/raycast references');
  let previous=pickup.object.position.clone(),largestStep=0;
  const duration=heavy?.78:.62;
  for(let elapsed=1/fps;elapsed<duration;elapsed+=1/fps){
   pickup.update(10+elapsed,target);assert(pickup.active);
   assert(new THREE.Vector3().setFromMatrixScale(pickup.object.matrix).distanceTo(art.scale)<1e-8,'The rigid item retains its desk size throughout the pickup');
   const position=pickup.object.position;largestStep=Math.max(largestStep,position.distanceTo(previous));
   assert(position.y>=1.5,'Pickup lift stays clear of the desktop');
   assert(position.toArray().every(Number.isFinite));previous.copy(position);
  }
  pickup.update(10+duration-.00001,target);const final=new THREE.Matrix4();pickup.copyPose(final);
  assert(final.elements.every((value,i)=>Math.abs(value-target.elements[i])<1e-7),'Handoff approaches the exact held pose without a final snap');
  assert(largestStep<.62,'The lift must remain continuous at lower frame rates');
  pickup.update(11,target);assert(!pickup.active);assert.equal(scene.children.length,1,'Completion removes the temporary visual');
 }
 pickup.begin(art,scene,0,false);pickup.update(.2,target);const interrupted=new THREE.Matrix4();assert(pickup.copyPose(interrupted),'Right-click drop can use the current animated pose');
 pickup.cancel();assert(!pickup.active);assert.equal(disposals,0,'Cancelling cannot dispose shared weapon resources');
 pickup.begin(art,scene,0,true);pickup.begin(art,scene,.1,false);assert.equal(scene.children.length,2,'Rapid switching keeps at most one temporary model');pickup.cancel();
 for(const [worldFov,aspect] of [[62,1.5],[78,.48],[78,1.33]]) {
  const camera=new THREE.PerspectiveCamera(worldFov,aspect,.06,450);
  camera.position.set(.1,2.85,2.6);camera.rotation.set(-.2,.14,.02);
  const weaponScene=new THREE.Scene(),weaponCamera=new THREE.PerspectiveCamera(worldFov,aspect,.03,10),held=new THREE.Group(),model=new THREE.Group();
  weaponScene.add(weaponCamera);weaponCamera.add(held);held.add(model);
  model.scale.copy(art.scale);
  held.position.set(0,-.14,-.72);held.rotation.set(.1,.25,-.1);
  const context={camera,weaponCamera,weaponScene,weapon:'pistol',toolModels:new Map([['pistol',model]])};
  const destination=BreakoutEngine.prototype.heldToolWorldPose.call(context,new THREE.Matrix4());
  pickup.begin(art,scene,0,false);
  for(let time=0;time<.62;time+=1/60) {
   pickup.update(time,destination);
   assert(pickup.object.matrix.determinant()>.01,'The weapon must retain its handedness during pickup');
  }
  pickup.update(.62-1e-7,destination);
  const actual=new THREE.Matrix4();pickup.copyPose(actual);
  assert(actual.elements.every((value,i)=>Math.abs(value-destination.elements[i])<1e-10),'The final pose meets the first-person model at the same size and orientation');
  for(const x of [-.1,.1])for(const y of [-.15,.15])for(const z of [-.29,.29]) {
   const vertex=new THREE.Vector3(x,y,z);
   const expected=vertex.clone().applyMatrix4(model.matrixWorld).project(weaponCamera);
   const projected=vertex.applyMatrix4(actual).project(camera);
   assert(Math.hypot(expected.x-projected.x,expected.y-projected.y)<1e-9,`Every barrel corner must match the FPS projection at ${worldFov} degrees, aspect ${aspect}`);
  }
  pickup.cancel();
 }
 geometry.dispose();material.dispose();
 console.log('Weapon pickup passed: exact source/held handoff and desktop/phone/tablet lens projection, desk clearance, 30/60/120fps continuity, circular physics metadata isolation, interrupted drop pose, rapid switching and shared-resource cleanup.');
} finally {await fs.rm(temporary,{recursive:true,force:true});}
