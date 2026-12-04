"""One isolated role for an explicitly PUBLIC artifact transport experiment."""
import argparse
import base64
import hashlib
import json
import os
from pathlib import Path
import resource
import re
import secrets
import signal
import socket
import ssl
import sys
import time

MAX_MESSAGE=16384
ROLES={*(f"participant-{i}" for i in range(1,4)),*(f"recipient-{i}" for i in range(1,4))}

def validate_config(config):
    """Validate the fixed trusted public profile before TLS/listener startup."""
    enrollment=config.get("enrollment")
    if (not isinstance(enrollment,dict) or len(enrollment)!=6
        or any(not isinstance(k,str) or not re.fullmatch(r"[0-9a-f]{64}",k) for k in enrollment)
        or any(not isinstance(v,str) for v in enrollment.values())
        or set(enrollment.values())!=ROLES):
        raise ValueError("invalid_fixed_role_enrollment")
    revoked=config.get("revoked")
    if (not isinstance(revoked,list) or any(not isinstance(v,str) or v not in ROLES for v in revoked)
        or len(revoked)!=len(set(revoked))):
        raise ValueError("invalid_revocation_inputs")
    context=config.get("context")
    expected={"profile":"public-artifact-transport-component-v1",
              "artifactDigest":config["expectedArtifactDigest"],"rosterDigest":digest(enrollment),
              "policyDigest":digest({"participants":3,"recipients":3,"threshold":2,"allowRelease":config["allowRelease"]}),
              "relation":"transported_bytes_only_unverified_relation"}
    if (not isinstance(context,dict) or set(context)!=set(expected)|{"roundId"}
        or any(context.get(k)!=v for k,v in expected.items())
        or not isinstance(context.get("roundId"),str)
        or not re.fullmatch(r"[A-Za-z0-9_-]{1,128}",context["roundId"])
        or config.get("contextDigest")!=digest(context)):
        raise ValueError("invalid_trusted_context_binding")

def encoded(value):return (json.dumps(value,sort_keys=True,separators=(",",":"),allow_nan=False)+"\n").encode()
def sha(data):return hashlib.sha256(data).hexdigest()
def digest(value):return sha(encoded(value))
def unique_object(pairs):
    value={}
    for key,item in pairs:
        if key in value:raise ValueError("duplicate_trusted_configuration_key")
        value[key]=item
    return value
def receive(stream):
    data=bytearray()
    while not data.endswith(b"\n"):
        chunk=stream.recv(1)
        if not chunk:raise ValueError("truncated_message")
        data.extend(chunk)
        if len(data)>MAX_MESSAGE:raise ValueError("oversized_message")
    value=json.loads(data)
    if not isinstance(value,dict):raise ValueError("invalid_message")
    return value,len(data)

def tls(config,server=False):
    ctx=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER if server else ssl.PROTOCOL_TLS_CLIENT)
    ctx.minimum_version=ssl.TLSVersion.TLSv1_3
    ctx.maximum_version=ssl.TLSVersion.TLSv1_3
    ctx.verify_mode=ssl.CERT_REQUIRED
    ctx.load_verify_locations(config["ca"])
    ctx.load_cert_chain(config["cert"],config["key"])
    return ctx

def observations(start):
    r=resource.getrusage(resource.RUSAGE_SELF)
    return {"pid":os.getpid(),"wall_seconds":time.perf_counter()-start,"user_cpu_seconds":r.ru_utime,"system_cpu_seconds":r.ru_stime,"maximum_resident_set_bytes":r.ru_maxrss if sys.platform=="darwin" else 1024*r.ru_maxrss}

class Coordinator:
    def __init__(self,config):
        expected = config.get("expectedArtifactDigest")
        if not isinstance(expected, str) or not re.fullmatch(r"[0-9a-f]{64}", expected):
            raise ValueError("trusted_public_artifact_binding_required")
        if type(config.get("allowRelease")) is not bool:
            raise ValueError("explicit_boolean_release_authorization_required")
        validate_config(config)
        self.config=config;self.epoch=secrets.token_hex(16);self.artifacts={};self.ready=set();self.release=None
        self.tx=self.rx=0;self.events=[];self.stop=False
    def handle(self,peer,message):
        identity=self.config["enrollment"].get(peer)
        if not identity or identity in self.config.get("revoked",[]):return {"status":"failed","code":"unenrolled_or_revoked_peer"}
        if message.get("identity")!=identity:return {"status":"failed","code":"role_impersonation"}
        if message.get("contextDigest")!=self.config["contextDigest"]:return {"status":"failed","code":"context_mismatch"}
        if message.get("epoch")!=self.epoch:return {"status":"failed","code":"epoch_mismatch"}
        common={"identity","contextDigest","epoch","op"};op=message.get("op")
        if op=="contribute" and identity.startswith("participant-"):
            if set(message)!=common|{"artifact"}:return {"status":"failed","code":"invalid_message"}
            try:
                data=base64.b64decode(message["artifact"],validate=True)
                if len(data)!=128 or base64.b64encode(data).decode()!=message["artifact"]:raise ValueError()
            except (ValueError,TypeError):return {"status":"failed","code":"invalid_artifact"}
            prior=self.artifacts.get(identity)
            if prior is not None and prior!=data:return {"status":"failed","code":"immutable_delivery_conflict"}
            if sha(data) != self.config["expectedArtifactDigest"]:
                return {"status":"failed","code":"unapproved_artifact"}
            if self.release is not None and prior is None:return {"status":"failed","code":"release_already_observed"}
            self.artifacts[identity]=data
            return {"status":"passed","code":"identical_delivery" if prior is not None else "public_artifact_staged","artifactDigest":sha(data)}
        if op=="ready" and identity.startswith("recipient-"):
            if set(message)!=common:return {"status":"failed","code":"invalid_message"}
            self.ready.add(identity);return {"status":"passed","code":"recipient_ready"}
        if op=="release" and identity.startswith("recipient-"):
            if set(message)!=common|{"releaseId"} or message["releaseId"]!="public-transport-delivery-v1":return {"status":"failed","code":"release_identity_mismatch"}
            if not self.config["allowRelease"]:return {"status":"failed","code":"release_not_authorized"}
            if identity not in self.ready or len(self.ready)<2:return {"status":"failed","code":"insufficient_recipients"}
            if len(self.artifacts)!=3:return {"status":"failed","code":"insufficient_participants"}
            values=list(self.artifacts.values())
            if any(sha(value) != self.config["expectedArtifactDigest"] for value in values):
                return {"status":"failed","code":"artifact_binding_mismatch"}
            if len({sha(v) for v in values})!=1:return {"status":"failed","code":"public_artifact_disagreement"}
            retry=self.release is not None
            self.release=self.release or {"status":"passed","code":"public_transport_delivery","artifact":base64.b64encode(values[0]).decode(),"artifactDigest":sha(values[0]),"releaseId":message["releaseId"]}
            return {**self.release,"retry":retry}
        return {"status":"failed","code":"role_operation_denied"}
    def serve(self,ready_path,report_path):
        start=time.perf_counter();context=tls(self.config,True)
        listener=socket.socket();listener.bind(("127.0.0.1",0));listener.listen(8);listener.settimeout(.2)
        Path(ready_path).write_text(json.dumps({"port":listener.getsockname()[1],"epoch":self.epoch,"pid":os.getpid()}))
        signal.signal(signal.SIGTERM,lambda *_:setattr(self,"stop",True))
        def telemetry():
            Path(report_path).write_text(json.dumps({**observations(start),"application_bytes_sent":self.tx,"application_bytes_received":self.rx,"events":self.events,"participants_staged":len(self.artifacts),"recipients_ready":len(self.ready),"public_delivery_observed":self.release is not None,"durable_acceptance":"unavailable"},indent=2))
        while not self.stop:
            try:connection,_=listener.accept()
            except socket.timeout:continue
            try:
                connection.settimeout(2)
                with context.wrap_socket(connection,server_side=True) as stream:
                    message,size=receive(stream);self.rx+=size
                    peer=sha(stream.getpeercert(binary_form=True))
                    response=self.handle(peer,message);data=encoded(response);stream.sendall(data);self.tx+=len(data)
                    self.events.append({"peerCertificateSha256":peer,"tls":stream.version(),"code":response["code"],"status":response["status"]})
            except (ssl.SSLError,OSError,ValueError,TypeError) as error:
                self.events.append({"status":"failed","code":"transport_or_message_rejected","errorType":type(error).__name__,
                                    "certificateVerifyCode":getattr(error,"verify_code",None),
                                    "certificateVerifyMessage":getattr(error,"verify_message",None)})
                connection.close()
            telemetry()  # Research observations only, never reload protocol state.
        listener.close()
        telemetry()

def client(config,message,output):
    start=time.perf_counter();context=tls(config)
    with socket.create_connection(("127.0.0.1",config["port"]),timeout=2) as raw:
        with context.wrap_socket(raw,server_hostname="localhost") as stream:
            if sha(stream.getpeercert(binary_form=True))!=config["serverFingerprint"]:raise ValueError("coordinator_not_enrolled")
            data=encoded(message);stream.sendall(data);response,size=receive(stream)
            report={**observations(start),"response":response,"tls":stream.version(),"application_bytes_sent":len(data),"application_bytes_received":size}
    Path(output).write_text(json.dumps(report,indent=2))

if __name__=="__main__":
    parser=argparse.ArgumentParser();parser.add_argument("role",choices=["coordinator","client"]);parser.add_argument("--config",required=True);parser.add_argument("--ready");parser.add_argument("--report",required=True);parser.add_argument("--message")
    args=parser.parse_args();config=json.loads(Path(args.config).read_text(),object_pairs_hook=unique_object)
    if args.role=="coordinator":Coordinator(config).serve(args.ready,args.report)
    else:client(config,json.loads(Path(args.message).read_text()),args.report)
