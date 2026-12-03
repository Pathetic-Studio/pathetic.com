import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import ts from 'typescript';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),tmp=await fs.mkdtemp(path.join(os.tmpdir(),'terrain-coverage-'));
try {
 await fs.symlink(path.join(root,'node_modules'),path.join(tmp,'node_modules'),'dir');
 for(const name of ['landscape','sky','meadow-grass','meadow-flowers','vegetation-influence','outdoor-material']) {
  const source=await fs.readFile(path.join(root,'components/jobs/breakout',name+'.ts'),'utf8');
  const output=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2020},reportDiagnostics:true});
  assert(!(output.diagnostics??[]).some(d=>d.category===ts.DiagnosticCategory.Error));
  await fs.writeFile(path.join(tmp,name+'.mjs'),output.outputText.replace(/from "\.\/([^".]+)"/g,'from "./$1.mjs"'));
 }
 const {createTerrainSurface,terrainHeight}=await import(path.join(tmp,'landscape.mjs'));
 const {createMeadowFlowers}=await import(path.join(tmp,'meadow-flowers.mjs'));
 const results=[];
 for(const compact of [false,true]) {
  const nx=compact?148:236,nz=compact?128:210,surface=createTerrainSurface(compact),g=surface.geometry,position=g.getAttribute('position');
  let largest=0;
  for(let row=0;row<=nz;row++)for(let col=0;col<=nx;col++) {
   const u=col/nx*2-1,v=row/nz,x=Math.sign(u)*Math.abs(u)**1.65*245,z=8-v**1.4*345,y=terrainHeight(x,z)-.025,i=row*(nx+1)+col;
   largest=Math.max(largest,Math.abs(position.getX(i)-x),Math.abs(position.getY(i)-y),Math.abs(position.getZ(i)-z));
  }
  assert(largest<.00004,'Original forward vertices must remain unchanged apart from float32 rounding');
  const mat=new THREE.MeshBasicMaterial(),mesh=new THREE.Mesh(g,mat),ray=new THREE.Raycaster();mesh.updateMatrixWorld(true);
  let probes=0,farthest=0,landingError=0,lowestQuery=0;
  for(const [x,z] of [[0,-10.5],[-55,-7],[55,-7],[-55,-65],[55,-65]])for(let degrees=-180;degrees<180;degrees+=30)for(const down of [.12,.4,.8]) {
   const yaw=degrees*Math.PI/180;ray.set(new THREE.Vector3(x,terrainHeight(x,z)+1.9,z),new THREE.Vector3(Math.sin(yaw),-down,-Math.cos(yaw)).normalize());
   const hit=ray.intersectObject(mesh,false)[0];assert(hit,`No ground at yaw ${degrees} from ${x},${z}`);assert(hit.distance<450,'Ground must cover the render distance');farthest=Math.max(farthest,hit.distance);probes++;
  }
  for(let degrees=100;degrees<=260;degrees+=10) for(const distance of [10,15,20,25,30,40,50]) {
   const yaw=degrees*Math.PI/180,x=Math.sin(yaw)*distance,z=-10.5-Math.cos(yaw)*distance;
   ray.set(new THREE.Vector3(x,100,z),new THREE.Vector3(0,-1,0));
   const hit=ray.intersectObject(mesh,false)[0];assert(hit,'Every rear landing point needs terrain');
   const error=terrainHeight(x,z)-.025-hit.point.y;landingError=Math.max(landingError,Math.abs(error));lowestQuery=Math.min(lowestQuery,error);
  }
  let plantingError=0;
  for(let i=0;i<60;i++) {
   const x=Math.sin(i*1.37)*310,z=Math.cos(i*2.13)*290-22;
   ray.set(new THREE.Vector3(x,180,z),new THREE.Vector3(0,-1,0));
   const hit=ray.intersectObject(mesh,false)[0];assert(hit);
   plantingError=Math.max(plantingError,Math.abs(surface.heightAt(x,z)-hit.point.y));
  }
  assert(plantingError<.0002,'Flower sampling must match rendered triangles');
  const scene=new THREE.Scene(),resources=[],{group: flowers, setDistantView}=createMeadowFlowers(scene,resources,compact,surface.heightAt);
  const count=flowers.children.reduce((n,m)=>n+m.count,0),triangles=flowers.children.reduce((n,m)=>n+m.count*m.geometry.index.count/3,0);
  assert.equal(flowers.children.length,6);assert.equal(count,compact?4800:8000);
  assert(triangles<(compact?140000:230000));
  const detail=flowers.children.map(m=>m.geometry);
  setDistantView(true);
  assert(flowers.children.reduce((n,m)=>n+m.count*m.geometry.index.count/3,0)<triangles*.6);
  setDistantView(false);
  assert(flowers.children.every((m,i)=>m.geometry===detail[i]),'Walking outside restores the detailed flowers at their original positions');
  results.push({compact,forwardVertexError:largest,groundTriangles:g.index.count/3,probes,farthestGroundHit:farthest,landingError,lowestQuery,plantingError,flowerCount:count,flowerTriangles:triangles,flowerDraws:flowers.children.length});
  g.dispose();mat.dispose();resources.forEach(r=>r.dispose());
 }
 console.log(JSON.stringify(results,null,2));
}finally{await fs.rm(tmp,{recursive:true,force:true})}
