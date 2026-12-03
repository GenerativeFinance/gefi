// Execute the existing reference functions; do not implement another sampler.
import {l2Clip, simulateGaussianNoise, addGaussianNoise, applyDpSgd, estimateEpsilon}
  from '../../../../infrastructure/cloudflare/packages/federation/src/dp.ts';
import {REFERENCE_ASSURANCE, REFERENCE_MECHANISMS}
  from '../../../../infrastructure/cloudflare/packages/federation/src/reference-assurance.ts';
const vectors = [
  {name:'zero', input:[0,0], bound:1},
  {name:'below_bound', input:[0.3,0.4], bound:1},
  {name:'above_bound', input:[3,4], bound:1},
  {name:'negative', input:[-3,4,-12], bound:2},
  {name:'minimum_accountant_bound', input:[3e-9,4e-9], bound:1e-9},
  {name:'maximum_accountant_bound', input:[1e100,-1e100], bound:1e9},
  {name:'maximum_dimension', input:Array(4096).fill(1), bound:1},
];
const clipping = vectors.map(v=>({...v, output:Array.from(l2Clip(new Float64Array(v.input),v.bound))}));
const zero=new Float64Array(4096), input=new Float64Array([3,4]), clipped=l2Clip(input,1);
const noise=(seed:number, sigma=1.1, bound=1, vector=zero)=>
  Array.from(simulateGaussianNoise({vector,noiseMultiplier:sigma,clipNorm:bound,seed}));
const errors: {name:string,error:string,status:number|null}[]=[];
const capture=(name:string,fn:()=>unknown)=>{
  try { fn(); errors.push({name,error:'DID_NOT_REJECT',status:null}); }
  catch(e:any){errors.push({name,error:e.code??e.message,status:e.status??null});}
};
capture('empty_vector',()=>l2Clip(new Float64Array(),1));
capture('nonfinite_vector',()=>l2Clip(new Float64Array([NaN]),1));
capture('oversized_vector',()=>l2Clip(new Float64Array(4097),1));
capture('zero_clip',()=>l2Clip(input,0));
capture('negative_sigma',()=>noise(7,-1));
capture('invalid_seed',()=>noise(-1));
capture('production_sampler',()=>addGaussianNoise({vector:input,noiseMultiplier:1.1,clipNorm:1,seed:7}));
capture('production_training',()=>applyDpSgd(input,1.1,1,7));
capture('legacy_accountant',()=>estimateEpsilon(1.1,1,1e-6,1));
console.log(JSON.stringify({node:process.versions.node,clipping,errors,
  assurance:REFERENCE_ASSURANCE,mechanisms:REFERENCE_MECHANISMS,
  perturbation:{seed:7,noiseMultiplier:1.1,clipNorm:1,
    samples:noise(7),repeat:noise(7),scaled:noise(7,2.2),zeroSigma:noise(7,0,1,input),
    clipped:Array.from(clipped),released:noise(7,1.1,1,clipped),knownSeedNoise:noise(7,1.1,1,new Float64Array(2))}}));
