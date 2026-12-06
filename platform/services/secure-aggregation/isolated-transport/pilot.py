"""Research component: real isolated mTLS roles, public artifact bytes only."""
import argparse
import base64
import hashlib
import json
import os
from pathlib import Path
import platform
import ssl
import subprocess
import sys
import tempfile
import time
from role import encoded,sha,digest

HERE=Path(__file__).resolve().parent
LIMITATIONS=[
    "Transport component only. No native private Packet/key serialization contract exists at FZKML pin1a8192fb1552ae4e124ef305841e81f540079d43.",
    "The128bytes are transported as a declared PUBLIC artifact. This harness does not verify their relation, aggregate private contributions or handle private witnesses.",
    "Roles have distinct processes and certificate keys, but share one trusted host/filesystem; no host administrator, OS sandbox, remote deployment or collusion protection is established.",
    "Release authorization and retries apply only to volatile public transport delivery. Restart discards state and fails old epochs closed; durable admission, accepted state and exposure history require Session01's owner adapter.",
    "Communication counts actual JSON application bytes sent/received over TLS, excluding TLS records, certificates, TCP/IP headers and retransmissions.",
    "No production privacy, DP, financial quality or payment approval is established."
]

def certs(root,sans=None):
    """Ephemeral CA and role certificates. sans maps a role to its subjectAltName (default: the one-host loopback names)."""
    root.mkdir(mode=0o700)
    def run(args):subprocess.run(["openssl",*args],cwd=root,stdout=subprocess.DEVNULL,stderr=subprocess.PIPE,check=True,timeout=10)
    run(["req","-x509","-newkey","ec","-pkeyopt","ec_paramgen_curve:P-256","-nodes","-keyout","ca.key","-out","ca.pem","-subj","/CN=GeFi public research ephemeral CA","-days","1","-sha256",
         "-addext","basicConstraints=critical,CA:TRUE","-addext","keyUsage=critical,keyCertSign,cRLSign",
         "-addext","subjectKeyIdentifier=hash","-addext","authorityKeyIdentifier=keyid:always"])
    names=["coordinator",*(f"participant-{i}" for i in range(1,4)),*(f"recipient-{i}" for i in range(1,4)),"unenrolled"]
    for name in names:
        run(["req","-new","-newkey","ec","-pkeyopt","ec_paramgen_curve:P-256","-nodes","-keyout",name+".key","-out",name+".csr","-subj","/CN="+name])
        (root/(name+".ext")).write_text("basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nsubjectKeyIdentifier=hash\nauthorityKeyIdentifier=keyid:always\nextendedKeyUsage="+("serverAuth" if name=="coordinator" else "clientAuth")+"\nsubjectAltName="+(sans or {}).get(name,"DNS:localhost,IP:127.0.0.1")+"\n")
        run(["x509","-req","-in",name+".csr","-CA","ca.pem","-CAkey","ca.key","-CAcreateserial","-out",name+".pem","-days","1","-sha256","-extfile",name+".ext"])
        run(["verify","-x509_strict","-purpose","sslserver" if name=="coordinator" else "sslclient",
             "-CAfile","ca.pem",name+".pem"])
        os.chmod(root/(name+".key"),0o600)
    os.chmod(root/"ca.key",0o600)
    return {name:sha(ssl.PEM_cert_to_DER_cert((root/(name+".pem")).read_text())) for name in names}

class Run:
    def __init__(self,root,credentials,fingerprints,artifact,allow=True,revoked=()):
        self.root=root;root.mkdir();self.credentials=credentials;self.fingerprints=fingerprints;self.artifact=artifact;self.calls=[];self.counter=0
        enrollment={fingerprints[name]:name for name in fingerprints if name not in ("coordinator","unenrolled")}
        self.context={"profile":"public-artifact-transport-component-v1","roundId":"public-round-1","artifactDigest":sha(artifact),"rosterDigest":digest(enrollment),"policyDigest":digest({"participants":3,"recipients":3,"threshold":2,"allowRelease":allow}),"relation":"transported_bytes_only_unverified_relation"}
        config={**self.role_config("coordinator"),"enrollment":enrollment,"revoked":list(revoked),"allowRelease":allow,"expectedArtifactDigest":sha(artifact),"context":self.context,"contextDigest":digest(self.context)}
        self.config_path=root/"coordinator.json";self.config_path.write_text(json.dumps(config))
        self.process=subprocess.Popen([sys.executable,str(HERE/"role.py"),"coordinator","--config",str(self.config_path),"--ready",str(root/"ready.json"),"--report",str(root/"coordinator-report.json")],stdout=subprocess.DEVNULL,stderr=subprocess.PIPE)
        for _ in range(200):
            if (root/"ready.json").exists():break
            if self.process.poll() is not None:raise RuntimeError(self.process.stderr.read().decode())
            time.sleep(.01)
        else:raise TimeoutError("coordinator start")
        self.ready=json.loads((root/"ready.json").read_text())
    def role_config(self,identity):return {"ca":str(self.credentials/"ca.pem"),"cert":str(self.credentials/(identity+".pem")),"key":str(self.credentials/(identity+".key"))}
    def invoke(self,identity,op,*,claimed=None,context=None,epoch=None,artifact=None,release_id="public-transport-delivery-v1"):
        self.counter+=1;prefix=self.root/str(self.counter)
        config={**self.role_config(identity),"port":self.ready["port"],"serverFingerprint":self.fingerprints["coordinator"]}
        message={"identity":claimed or identity,"op":op,"contextDigest":digest(self.context if context is None else context),"epoch":epoch or self.ready["epoch"]}
        if op=="contribute":message["artifact"]=base64.b64encode(self.artifact if artifact is None else artifact).decode()
        if op=="release":message["releaseId"]=release_id
        config_path=prefix.with_suffix(".config.json");message_path=prefix.with_suffix(".message.json");output=prefix.with_suffix(".report.json")
        config_path.write_text(json.dumps(config));message_path.write_text(json.dumps(message))
        process=subprocess.run([sys.executable,str(HERE/"role.py"),"client","--config",str(config_path),"--message",str(message_path),"--report",str(output)],capture_output=True,text=True,timeout=10)
        if process.returncode:raise RuntimeError(process.stderr)
        report=json.loads(output.read_text());self.calls.append(report);return report["response"]
    def prepare(self,participants=3,recipients=2):
        for i in range(1,participants+1):
            if self.invoke(f"participant-{i}","contribute")["status"]!="passed":raise RuntimeError("participant staging failed")
        for i in range(1,recipients+1):
            if self.invoke(f"recipient-{i}","ready")["status"]!="passed":raise RuntimeError("recipient readiness failed")
    def finish(self,crash=False):
        if crash:self.process.kill()
        else:self.process.terminate()
        self.process.wait(timeout=5)
        if self.process.returncode!=(-9 if crash else 0):raise RuntimeError(self.process.stderr.read().decode())
        self.process.stderr.close()
        coordinator=json.loads((self.root/"coordinator-report.json").read_text())
        sent=sum(c["application_bytes_sent"] for c in self.calls);received=sum(c["application_bytes_received"] for c in self.calls)
        if sent!=coordinator["application_bytes_received"] or received!=coordinator["application_bytes_sent"]:raise RuntimeError("actual transport byte reconciliation failed")
        return {"context":self.context,"termination":{"exitCode":self.process.returncode,"mode":"SIGKILL_after_observed_public_delivery" if crash else "graceful","telemetry":"last pre-crash snapshot" if crash else "final process snapshot"},"coordinator":coordinator,"clients":self.calls,"communication":{"client_application_bytes_sent":sent,"client_application_bytes_received":received,"coordinator_application_bytes_sent":coordinator["application_bytes_sent"],"coordinator_application_bytes_received":coordinator["application_bytes_received"],"scope":"actual JSON bytes on mTLS channels; excludes TLS/TCP framing"}}

def run(artifact,out):
    if len(artifact)!=128:raise ValueError("component requires exactly128 PUBLIC artifact bytes")
    start=time.perf_counter();cases=[];runs=[]
    def check(name,response,code):
        expected_status="passed" if code in {"public_transport_delivery","identical_delivery","recipient_ready"} else "failed"
        if response["code"]!=code or response["status"]!=expected_status:raise RuntimeError(f"{name}: expected {code}/{expected_status}, got {response}")
        cases.append({"name":name,"status":response["status"],"code":code})
    with tempfile.TemporaryDirectory(prefix="gefi-isolated-public-") as tmp:
        root=Path(tmp);credentials=root/"keys";fingerprints=certs(credentials)
        current=None
        try:
            current=Run(root/"ordinary",credentials,fingerprints,artifact)
            current.prepare()
            delivered=current.invoke("recipient-1","release")
            check("actual_public_delivery",delivered,"public_transport_delivery")
            if base64.b64decode(delivered["artifact"],validate=True)!=artifact or delivered["artifactDigest"]!=sha(artifact):raise RuntimeError("actual delivered artifact differs")
            retry=current.invoke("recipient-1","release");check("identical_public_delivery_retry",retry,"public_transport_delivery")
            if not retry["retry"] or {k:v for k,v in retry.items() if k!="retry"}!={k:v for k,v in delivered.items() if k!="retry"}:raise RuntimeError("retry bytes or identity changed")
            check("identical_participant_delivery",current.invoke("participant-1","contribute"),"identical_delivery")
            check("changed_artifact_same_identity",current.invoke("participant-1","contribute",artifact=bytes([artifact[0]^1])+artifact[1:]),"immutable_delivery_conflict")
            check("role_impersonation",current.invoke("participant-2","contribute",claimed="participant-1"),"role_impersonation")
            check("unenrolled_ca_signed_peer",current.invoke("unenrolled","contribute",claimed="participant-1"),"unenrolled_or_revoked_peer")
            check("participant_cannot_release",current.invoke("participant-1","release"),"role_operation_denied")
            check("changed_release_identity",current.invoke("recipient-1","release",release_id="different"),"release_identity_mismatch")
            for field in ("roundId","rosterDigest","policyDigest","artifactDigest"):
                context={**current.context,field:"changed"};check("changed_"+field,current.invoke("participant-1","contribute",context=context),"context_mismatch")
            old_epoch=current.ready["epoch"];runs.append(current.finish(crash=True));current=None
            current=Run(root/"restarted",credentials,fingerprints,artifact)
            check("old_epoch_after_restart",current.invoke("participant-1","contribute",epoch=old_epoch),"epoch_mismatch")
            check("restart_cannot_recreate_delivery",current.invoke("recipient-1","release"),"insufficient_recipients")
            for i in (1,2):
                check(f"restart_recipient_{i}_reenrollment",current.invoke(f"recipient-{i}","ready"),"recipient_ready")
            check("restart_has_no_participant_state",current.invoke("recipient-1","release"),"insufficient_participants")
            runs.append(current.finish());current=None
            current=Run(root/"dropout",credentials,fingerprints,artifact);current.prepare(participants=2)
            check("participant_dropout",current.invoke("recipient-1","release"),"insufficient_participants")
            runs.append(current.finish());current=None
            current=Run(root/"recipients",credentials,fingerprints,artifact);current.prepare(recipients=1)
            check("insufficient_recipients",current.invoke("recipient-1","release"),"insufficient_recipients")
            runs.append(current.finish());current=None
            current=Run(root/"authorization",credentials,fingerprints,artifact,allow=False);current.prepare()
            check("failed_release_authorization",current.invoke("recipient-1","release"),"release_not_authorized")
            runs.append(current.finish());current=None
            current=Run(root/"substituted",credentials,fingerprints,artifact)
            substituted = bytes([artifact[0] ^ 1]) + artifact[1:]
            for i in (1, 2, 3):
                check(f"coordinated_substitution_participant_{i}",
                      current.invoke(f"participant-{i}", "contribute", artifact=substituted),
                      "unapproved_artifact")
            for i in (1, 2):
                if current.invoke(f"recipient-{i}", "ready")["status"] != "passed":
                    raise RuntimeError("recipient readiness failed")
            check("coordinated_substitution_cannot_release", current.invoke("recipient-1", "release"),
                  "insufficient_participants")
            current.prepare()
            recovered = current.invoke("recipient-1", "release")
            check("approved_delivery_after_substitution_rejection", recovered, "public_transport_delivery")
            if base64.b64decode(recovered["artifact"], validate=True) != artifact:
                raise RuntimeError("recovered delivery differs from trusted artifact")
            runs.append(current.finish());current=None
            current=Run(root/"revoked",credentials,fingerprints,artifact,revoked=["participant-1"])
            check("revoked_participant",current.invoke("participant-1","contribute"),"unenrolled_or_revoked_peer")
            runs.append(current.finish());current=None
        finally:
            if current and current.process.poll() is None:current.process.terminate();current.process.wait(timeout=5)
    report={"source_revision":subprocess.check_output(["git","rev-parse","HEAD"],cwd=HERE,text=True).strip(),"profile":"public-artifact-transport-component-v1","artifact_sha256":sha(artifact),"artifact_bytes":len(artifact),"private_aggregation":"blocked_native_packet_and_key_codec_unavailable","application_acceptance":"not_run","proof_verification_in_this_harness":"not_run","privacy":"not_run","runtime":{"python":platform.python_version(),"ssl":ssl.OPENSSL_VERSION,"certificate_tool":subprocess.check_output(["openssl","version"],text=True).strip(),"platform":platform.platform(),"wall_seconds":time.perf_counter()-start},"topology":{"coordinator_processes":len(runs),"client_invocations":sum(len(r["clients"]) for r in runs),"enrollment_fingerprints":fingerprints,"participant_slots":3,"recipient_slots":3,"recipient_threshold":2},"cases":cases,"runs":runs,"limitations":LIMITATIONS}
    out.parent.mkdir(parents=True,exist_ok=True);out.write_text(json.dumps(report,indent=2)+"\n");return report

if __name__=="__main__":
    parser=argparse.ArgumentParser();parser.add_argument("--component",action="store_true");parser.add_argument("--artifact",type=Path);parser.add_argument("--out",type=Path);args=parser.parse_args()
    if not args.component:
        print(json.dumps({"status":"blocked","reason":"native_private_packet_and_key_codec_unavailable","protected_pilot":"not_run"}));sys.exit(2)
    if not args.artifact or not args.out:parser.error("explicit --artifact and --out required for public transport component")
    r=run(args.artifact.read_bytes(),args.out);print(json.dumps({"out":str(args.out),"cases":len(r["cases"]),"private_aggregation":r["private_aggregation"]}))
