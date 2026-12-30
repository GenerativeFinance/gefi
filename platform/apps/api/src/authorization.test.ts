import { describe, expect, it } from "vitest";
import { AccessError, verifiedSubject, authorizeRoute, privateBindingVerifier, type Principal } from "./authorization";
const request = new Request("https://api.test/v1/models",{headers:{Authorization:"Bearer gho_fixture"}});
const valid = () => ({active:true,credential_type:"user",claims:{iss:"https://github.com",sub:"github|1",aud:"canonical:test",iat:Math.floor(Date.now()/1000)-1,exp:Math.floor(Date.now()/1000)+60}});
describe("trusted user identity envelope", () => {
  it("accepts only validated identity fields from a trusted adapter", async () => {
    expect(await verifiedSubject(request,{mode:"authenticated",identityEnvironment:"dev",audience:"canonical:test",verifyIdentity:async()=>({...valid(),roles:["owner"],tenant_id:"forged"})})).toBe("github|1");
  });
  for (const reason of ["expired","future","audience","issuer","participant","inactive","revoked","missing"]) {
    it(`fails closed for ${reason}`,async()=>{
      const value: any = valid();
      if(reason==="expired") value.claims.exp=1;
      if(reason==="future") value.claims.iat+=600;
      if(reason==="audience") value.claims.aud="other";
      if(reason==="issuer") value.claims.iss="https://attacker.test";
      if(reason==="participant") value.credential_type="participant";
      if(reason==="inactive"||reason==="revoked") value.active=false;
      if(reason==="missing") delete value.claims;
      await expect(verifiedSubject(request,{mode:"authenticated",identityEnvironment:"dev",audience:"canonical:test",verifyIdentity:async()=>value})).rejects.toMatchObject({status:401});
    });
  }
  it("distinguishes unavailable verification from invalid credentials",async()=>{
    await expect(verifiedSubject(request,{mode:"authenticated",identityEnvironment:"dev",audience:"canonical:test",verifyIdentity:async()=>{throw new Error("offline");}})).rejects.toMatchObject({status:503});
    await expect(verifiedSubject(new Request("https://api.test"),{mode:"authenticated",identityEnvironment:"dev",audience:"canonical:test",verifyIdentity:async()=>valid()})).rejects.toMatchObject({status:401});
  });
});
describe("route policy",()=>{
 const principal:Principal={userId:"user",organizationId:"org",subject:"github|1",email:"fixture@example.test",role:"viewer"};
 it("keeps user and participant audiences separate and defaults unknown routes to denial",()=>{
   expect(()=>authorizeRoute({...principal,role:"owner"},"POST","/v1/federation/rounds/round/updates")).toThrow("participant_credentials_required");
   expect(()=>authorizeRoute({...principal,role:"owner"},"POST","/v1/users/roles")).toThrow("permission_denied");
   expect(()=>authorizeRoute(principal,"POST","/v1/models")).toThrow(AccessError);
 });
 it("applies server-side role policy to reads and mutations",()=>{
   expect(()=>authorizeRoute(principal,"GET","/v1/audit")).not.toThrow();
   expect(()=>authorizeRoute({...principal,role:"analyst"},"POST","/v1/models")).not.toThrow();
   expect(()=>authorizeRoute({...principal,role:"analyst"},"POST","/v1/federation/rounds/round/aggregate")).toThrow("permission_denied");
 });
 it("lets analysts keep the model-use register, reviewers decide, members read and object, and no one reach a neighbouring path",()=>{
   const may=(role:string,method:string,path:string)=>{try{authorizeRoute({...principal,role} as Principal,method,`/v1/projects/p1/model-uses${path}`);return true;}catch{return false;}};
   const work=["","/thresholds","/releases/r/issue","/u/observations","/u/releases","/u/suspensions","/u/remediations"],decide=["/u/validations","/u/reinstatements"],open=["/u/presentations","/u/dissents"];
   for(const path of [...work,...decide,...open])expect(["analyst","reviewer","viewer","support"].map(role=>may(role,"POST",path)),path).toEqual([true,!work.includes(path),open.includes(path),false]);
   for(const path of ["","/u"])expect(["viewer","reviewer","support"].map(role=>may(role,"GET",path)),path).toEqual([true,true,false]);
   for(const [method,path] of [["DELETE","/u"],["PUT",""],["POST","/u"],["GET","/u/observations"],["POST","/u/validations/x"],["GET","s"]] as const)expect(may("owner",method,path),`${method} ${path}`).toBe(false);
  });
 it("lets analysts work on backtests, reviewers review them, readers read, and no one reach a neighbouring path",()=>{
   const may=(role:string,method:string,path:string)=>{try{authorizeRoute({...principal,role} as Principal,method,`/v1/projects/p1/backtests${path}`);return true;}catch{return false;}};
   const work=["/previews","/studies/s/versions","/studies/s/versions/1/runs"],review="/studies/s/versions/1/reviews";
   expect(work.map(path=>may("analyst","POST",path))).toEqual([true,true,true]);
   expect([...work,review].map(path=>may("viewer","POST",path))).toEqual([false,false,false,false]);
   expect([...work,review].map(path=>may("reviewer","POST",path))).toEqual([false,false,false,true]);
   for(const path of ["","/runs/k","/studies/s/versions/1"])expect([may("viewer","GET",path),may("support","GET",path)]).toEqual([true,false]);
   for(const [method,path] of [["DELETE",""],["PUT","/runs/k"],["POST","/runs/k"],["POST","/studies/s/versions/1"],["GET","/studies/s"],["GET","s"]] as const)expect(may("owner",method,path),`${method} ${path}`).toBe(false);
  });
 it("lets a reviewer replay a stored valuation run and start nothing else (#1265)",()=>{
   const runs="/v1/projects/p/model-registry/vc-valuation-1_0_0/runs",replays=`${runs}/run/replays`;
   const may=(role:string,method:string,path:string)=>{try{authorizeRoute({...principal,role},method,path);return true;}catch(error){expect(error).toMatchObject({status:403});return false;}};
   for(const role of ["owner","admin","analyst","developer","reviewer"]) expect(may(role,"POST",replays),role).toBe(true);
   for(const role of ["viewer","regulator","support"]) expect(may(role,"POST",replays),role).toBe(false);
   expect(may("reviewer","GET",`${replays}/replay`)).toBe(true);
   for(const path of [runs,`${replays}/replay`,`${replays}/`,"/v1/financial/cash-runs","/v1/financial/cash-runs/run/replays","/v1/projects/p/model-registry/v","/v1/projects/p/model-registry/v/activations","/v1/projects/p/evidence-reviews"]) expect(may("reviewer","POST",path),path).toBe(false);
 });
});

describe("private binding adapter",()=>{
 it("forwards only authorization to the private verifier and rejects redirects",async()=>{
  let captured:Request|undefined;
  const verify=privateBindingVerifier({fetch:async req=>{captured=req;return Response.json(valid());}});
  expect(await verifiedSubject(request,{mode:"authenticated",identityEnvironment:"dev",audience:"canonical:test",verifyIdentity:verify})).toBe("github|1");
  expect(captured?.url).toBe("https://gefi-auth/v1/verify"); expect(captured?.method).toBe("POST"); expect(captured?.redirect).toBe("manual");
  expect(captured?.body).toBeNull();
  const redirected=privateBindingVerifier({fetch:async()=>new Response(null,{status:302,headers:{location:"https://attacker.test"}})});
  await expect(redirected(request)).rejects.toMatchObject({status:503});
 });
});
