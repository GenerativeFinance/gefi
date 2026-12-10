import {createServer,request} from 'node:http';
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const allowed=/^\/api\/control\/v1\/(?:projects\/portfolio\/model-registry\/[A-Za-z0-9._:-]+|financial\/cash-runs\/[0-9a-f-]{36}(?:\/artifact)?)$/;
let hold=null;const observations=[];
const save=()=>writeFileSync('/private/tmp/s03-655-latency-observations.json',JSON.stringify({hold,observations},null,2));
const server=createServer(async(req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1:4296');
 if(req.method==='POST'&&url.pathname==='/_fixture/hold'){
  let data='';for await(const chunk of req)data+=chunk;
  const next=JSON.parse(data);assert.ok(allowed.test(next.path));assert.ok(Number.isInteger(next.ms)&&next.ms>=1000&&next.ms<=15000);
  hold=next;save();res.end('One real read response will be delayed');return;
 }
 const delayed=req.method==='GET'&&hold?.path===url.pathname?hold:null;
 if(delayed){hold=null;observations.push({state:'requested',path:url.pathname,at:new Date().toISOString()});save();}
 const upstream=request({host:'127.0.0.1',port:4198,path:req.url,method:req.method,headers:{...req.headers,host:'127.0.0.1:4198'}},response=>{
  if(!delayed){res.writeHead(response.statusCode,response.headers);response.pipe(res);return;}
  const chunks=[];response.on('data',c=>chunks.push(c));response.on('end',()=>{
   const body=Buffer.concat(chunks);setTimeout(()=>{
    observations.push({state:'released',path:url.pathname,status:response.statusCode,bytes:body.length,at:new Date().toISOString()});save();
    res.writeHead(response.statusCode,response.headers);res.end(body);
   },delayed.ms);
  });
 });upstream.on('error',e=>{res.writeHead(502);res.end(e.message);});req.pipe(upstream);
});
server.listen(4296,'127.0.0.1',()=>console.log('S03 read-latency proxy4296 -> existing fixture4198; no API, grants or data modified'));
process.on('SIGINT',()=>server.close());
