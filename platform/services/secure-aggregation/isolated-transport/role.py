"""One isolated role for an explicitly PUBLIC artifact transport experiment."""
import argparse
import base64
from datetime import datetime
import hashlib
import ipaddress
import json
import os
from pathlib import Path
import resource
import re
import secrets
import select
import signal
import socket
import ssl
import sys
from tempfile import TemporaryDirectory
import time
import urllib.error
import urllib.parse
import urllib.request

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

def publish_snapshot(path, value, *, indent=None):
    """Publish complete JSON to readers that poll while the coordinator runs."""
    target = Path(path)
    with TemporaryDirectory(prefix=f".{target.name}.", dir=target.parent) as staging:
        snapshot = Path(staging) / target.name
        snapshot.write_text(json.dumps(value, indent=indent), encoding="utf-8")
        snapshot.replace(target)

DISPATCH_KEYS={"apiUrl","apiCa","tokenFile","ledgerReleaseId","grants","minLeaseMs","timeoutSeconds"}
HOSTNAME=re.compile(r"(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*")
def listen_address(config):
    """Trusted bind address: an IP literal and port. The default keeps the one-host loopback profile."""
    listen=config.get("listen",{"host":"127.0.0.1","port":0})
    if not isinstance(listen,dict) or set(listen)!={"host","port"} or type(listen["port"]) is not int or not 0<=listen["port"]<=65535:
        raise ValueError("invalid_listen_address")
    try:host=str(ipaddress.ip_address(listen["host"]))
    except (TypeError,ValueError):raise ValueError("invalid_listen_address") from None
    return host,listen["port"]
def peer_endpoint(config):
    """Where a client connects and which certificate name it verifies. Defaults keep the loopback profile."""
    host=config.get("host","127.0.0.1");name=config.get("serverName","localhost")
    if not isinstance(host,str) or not (HOSTNAME.fullmatch(host) or _is_ip(host)) or not isinstance(name,str) or not (HOSTNAME.fullmatch(name) or _is_ip(name)):
        raise ValueError("invalid_peer_endpoint")
    port=config.get("port")
    if type(port) is not int or not 1<=port<=65535:raise ValueError("invalid_peer_endpoint")
    return host,port,name
def _is_ip(value):
    try:ipaddress.ip_address(value);return True
    except ValueError:return False
TEST_FAULTS={"after-open","after-send","send-raises","late-send"}
HEX64=re.compile(r"[0-9a-f]{64}")
UUID=re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
def canonical(value):
    """Session01 domain canonical JSON for an object of ASCII strings (sorted keys, no whitespace, no newline)."""
    return json.dumps(value,sort_keys=True,separators=(",",":"),ensure_ascii=True,allow_nan=False)

class DispatchRefused(Exception):
    def __init__(self,code,status=None):super().__init__(code);self.code=code;self.status=status

class Dispatch:
    """Caller for Session01's durable transport grant route (#419): one fenced attempt per physical send.

    The grant, attempt and outcome rows are the durable record; this process keeps only the attempt it holds.
    An outcome says what this process did locally. handed_off means sendall returned, not that the recipient
    processed the bytes; no recipient acknowledgement exists in this protocol.
    """
    def __init__(self,config,expected):
        d=config.get("dispatch")
        if not isinstance(d,dict) or not set(d)<= DISPATCH_KEYS or not {"apiUrl","tokenFile","ledgerReleaseId","grants"}<=set(d):
            raise ValueError("invalid_dispatch_configuration")
        url=urllib.parse.urlsplit(d["apiUrl"]) if isinstance(d["apiUrl"],str) else None
        if (not url or url.path not in ("","/") or url.query or url.fragment or url.username or url.password
            or not (url.scheme=="https" or (url.scheme=="http" and url.hostname=="127.0.0.1"))):
            raise ValueError("dispatch_api_must_be_https_or_loopback_http")
        token=Path(d["tokenFile"]).read_text().strip() if isinstance(d["tokenFile"],str) else ""
        if not HEX64.fullmatch(token):raise ValueError("invalid_dispatch_token")
        if not isinstance(d["ledgerReleaseId"],str) or not UUID.fullmatch(d["ledgerReleaseId"]):raise ValueError("invalid_ledger_release_id")
        grants=d["grants"]
        if (not isinstance(grants,dict) or not grants or any(k not in {"recipient-1","recipient-2","recipient-3"} for k in grants)
            or any(not isinstance(v,str) or not UUID.fullmatch(v) for v in grants.values()) or len(set(grants.values()))!=len(grants)):
            raise ValueError("invalid_dispatch_grants")
        self.min_lease=d.get("minLeaseMs",2000);self.timeout=d.get("timeoutSeconds",5)
        if type(self.min_lease) is not int or not 100<=self.min_lease<=30000 or type(self.timeout) not in (int,float) or not 0<self.timeout<=30:
            raise ValueError("invalid_dispatch_bounds")
        self.base=f"{url.scheme}://{url.netloc}";self.token=token;self.grants=dict(grants);self.release_id=d["ledgerReleaseId"]
        # HTTPS to the grant service verifies its certificate chain and hostname; apiCa pins a private CA bundle
        # instead of the system trust store.
        if "apiCa" in d and (url.scheme!="https" or not isinstance(d["apiCa"],str)):raise ValueError("api_ca_requires_https")
        self.api_tls=ssl.create_default_context(cafile=d["apiCa"]) if "apiCa" in d else ssl.create_default_context()
        self.api_tls.minimum_version=ssl.TLSVersion.TLSv1_2
        self.expected=expected
        fault=config.get("testFault")
        if fault is not None and (fault not in TEST_FAULTS or os.environ.get("GEFI_TRANSPORT_TEST_FAULTS")!="1"):
            raise ValueError("test_fault_requires_explicit_test_environment")
        self.fault=fault
    def binding(self,role,recipient_fingerprint):
        """The exact grant binding for this coordinator's actual pending delivery to one pinned recipient."""
        c=self.expected
        return {"profile":"public-artifact-transport-component-v1","transportRoundId":c["context"]["roundId"],
                "contextDigest":c["contextDigest"],"rosterDigest":c["context"]["rosterDigest"],"policyDigest":c["context"]["policyDigest"],
                "coordinatorFingerprint":c["coordinatorFingerprint"],"recipientRole":role,"recipientFingerprint":recipient_fingerprint,
                "relation":"transported_bytes_only_unverified_relation","transportReleaseId":"public-transport-delivery-v1",
                "artifactDigest":c["expectedArtifactDigest"],"ledgerReleaseId":self.release_id}
    def call(self,grant,body):
        request=urllib.request.Request(f"{self.base}/internal/v1/transport-grants/{grant}",data=json.dumps(body).encode(),method="POST",
                                       headers={"authorization":"Bearer "+self.token,"content-type":"application/json"})
        # No ambient proxy: the bearer token goes only to the configured grant service.
        opener=urllib.request.build_opener(urllib.request.ProxyHandler({}),urllib.request.HTTPHandler,urllib.request.HTTPSHandler(context=self.api_tls),_NoRedirect)
        try:
            with opener.open(request,timeout=self.timeout) as response:
                status=response.status;raw=response.read(65536)
        except urllib.error.HTTPError as error:
            status=error.code;raw=error.read(65536)
        except (OSError,ValueError) as error:
            raise DispatchRefused("dispatch_unavailable") from error
        try:value=json.loads(raw)
        except ValueError:value={}
        return status,value if isinstance(value,dict) else {}
    def open(self,role,recipient_fingerprint,epoch,artifact_digest):
        """Open a fenced attempt. Returns the held attempt, or raises DispatchRefused before any byte is sent."""
        grant=self.grants.get(role)
        if grant is None:raise DispatchRefused("dispatch_grant_not_configured")
        binding=self.binding(role,recipient_fingerprint);binding_hash=sha(canonical(binding).encode())
        nonce=secrets.token_hex(32)
        status,body=self.call(grant,{"command":"open_attempt","bindingHash":binding_hash,"contextDigest":binding["contextDigest"],
                                     "recipientFingerprint":recipient_fingerprint,"transportEpoch":epoch,"attemptNonce":nonce})
        if status!=201:raise DispatchRefused(str(body.get("error","dispatch_refused")) if status in (401,403,404,409,422) else "dispatch_unavailable",status)
        attempt={"grantId":grant,"attemptNumber":body.get("attemptNumber"),"nonce":nonce}
        try:
            until=datetime.fromisoformat(body["leaseUntil"]) if isinstance(body.get("leaseUntil"),str) else None
            lease=until.timestamp() if until is not None and until.tzinfo is not None else None
        except ValueError:lease=None
        number=attempt["attemptNumber"]
        if (type(number) is not int or not 1<=number<=5 or body.get("grantId")!=grant
            or body.get("releaseState") not in ("possible","disclosed") or body.get("bindingHash")!=binding_hash
            or body.get("recipientFingerprint")!=recipient_fingerprint or body.get("artifactDigest")!=artifact_digest
            or artifact_digest!=self.expected["expectedArtifactDigest"] or body.get("transportEpoch")!=epoch or body.get("replay") is not False):
            self.outcome(attempt,"not_sent","attempt_binding_unusable");raise DispatchRefused("attempt_binding_unusable",status)
        if lease is None or (lease-time.time())*1000<self.min_lease:
            self.outcome(attempt,"not_sent","lease_insufficient");raise DispatchRefused("lease_insufficient",status)
        return attempt
    def outcome(self,attempt,value,detail):
        """Record the local outcome once; the route is idempotent for an identical outcome, so one retry is safe."""
        body={"command":"record_outcome","attemptNumber":attempt["attemptNumber"],"attemptNonce":attempt["nonce"],"outcome":value,"detailCode":detail}
        for _ in range(2):
            try:
                status,result=self.call(attempt["grantId"],body)
                if status in (200,201):return {"recorded":value,"status":status}
                return {"recorded":None,"status":status,"error":result.get("error")}
            except DispatchRefused:continue
        return {"recorded":None,"status":None,"error":"dispatch_unavailable"}
    def delay(self,stage,seconds=2.5):
        """Test-only: stall between the recipient-departure check and sendall (recipient deadline passes meanwhile)."""
        if self.fault==stage:self.fault=None;time.sleep(seconds)  # first send only
    def hold(self,stage,marker):
        """Explicit test-only interruption point; the harness SIGKILLs the process while it is held here."""
        if self.fault==stage:
            publish_snapshot(marker, {"fault":stage,"pid":os.getpid()})
            while True:time.sleep(60)

class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):return None

class Coordinator:
    def __init__(self,config):
        expected = config.get("expectedArtifactDigest")
        if not isinstance(expected, str) or not re.fullmatch(r"[0-9a-f]{64}", expected):
            raise ValueError("trusted_public_artifact_binding_required")
        if type(config.get("allowRelease")) is not bool:
            raise ValueError("explicit_boolean_release_authorization_required")
        validate_config(config)
        self.address=listen_address(config)
        self.config=config;self.epoch=secrets.token_hex(16);self.artifacts={};self.ready=set();self.release=None
        self.dispatch=None;self.held=None
        if "dispatch" in config:
            own=sha(ssl.PEM_cert_to_DER_cert(Path(config["cert"]).read_text()))
            self.dispatch=Dispatch(config,{**config,"coordinatorFingerprint":own})
        elif "testFault" in config:raise ValueError("test_fault_requires_dispatch")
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
            if self.dispatch is not None:
                # Durable fenced attempt before any artifact byte leaves this process (#419).
                try:self.held=self.dispatch.open(identity,peer,self.epoch,sha(values[0]))
                except DispatchRefused as refused:
                    return {"status":"failed","code":"dispatch_refused","dispatchError":refused.code}
            retry=self.release is not None
            self.release=self.release or {"status":"passed","code":"public_transport_delivery","artifact":base64.b64encode(values[0]).decode(),"artifactDigest":sha(values[0]),"releaseId":message["releaseId"]}
            if self.held is not None:
                return {**self.release,"retry":retry,"dispatchAttempt":{"grantId":self.held["grantId"],"attemptNumber":self.held["attemptNumber"]}}
            return {**self.release,"retry":retry}
        return {"status":"failed","code":"role_operation_denied"}
    def serve(self,ready_path,report_path):
        start=time.perf_counter();context=tls(self.config,True)
        host,port=self.address
        listener=socket.socket(socket.AF_INET6 if ":" in host else socket.AF_INET)
        listener.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1);listener.bind((host,port));listener.listen(8);listener.settimeout(.2)
        publish_snapshot(ready_path, {"host":host,"port":listener.getsockname()[1],"epoch":self.epoch,"pid":os.getpid()})
        signal.signal(signal.SIGTERM,lambda *_:setattr(self,"stop",True))
        def telemetry():
            publish_snapshot(report_path, {**observations(start),"application_bytes_sent":self.tx,"application_bytes_received":self.rx,"events":self.events,"participants_staged":len(self.artifacts),"recipients_ready":len(self.ready),"public_delivery_observed":self.release is not None,"durable_acceptance":"unavailable"}, indent=2)
        while not self.stop:
            try:connection,address=listener.accept()
            except socket.timeout:continue
            try:
                connection.settimeout(2)
                with context.wrap_socket(connection,server_side=True) as stream:
                    message,size=receive(stream);self.rx+=size
                    peer=sha(stream.getpeercert(binary_form=True))
                    self.held=None
                    response=self.handle(peer,message);held,self.held=self.held,None
                    event={"peerCertificateSha256":peer,"peerAddress":address[0],"tls":stream.version(),"code":response["code"],"status":response["status"]}
                    if "dispatchError" in response:event["dispatchError"]=response["dispatchError"]
                    if held is None:
                        data=encoded(response);stream.sendall(data);self.tx+=len(data)
                    else:
                        event["dispatchAttempt"]={"grantId":held["grantId"],"attemptNumber":held["attemptNumber"]}
                        sending=False
                        try:
                            data=encoded(response)
                            self.events.append({**event,"stage":"attempt_opened"});telemetry()
                            self.dispatch.hold("after-open",ready_path+".fault")
                            if departed(stream):
                                # The recipient closed or wrote after its request (deadline expired): never send.
                                event["dispatchOutcome"]=self.dispatch.outcome(held,"not_sent","recipient_departed_before_send")
                                self.events.append(event);telemetry();continue
                            self.dispatch.delay("late-send")
                            sending=True
                            if self.dispatch.fault=="send-raises":raise OSError("injected_sendall_failure")  # test-only
                            stream.sendall(data);self.tx+=len(data)
                        except BaseException as error:
                            # Bytes may have left if sendall itself raised; otherwise nothing was sent.
                            event["dispatchOutcome"]=self.dispatch.outcome(held,"send_error" if sending else "not_sent",
                                                                           "sendall_raised" if sending else "aborted_before_send")
                            self.events.append(event);telemetry()
                            raise
                        self.events.append({**event,"stage":"sendall_returned"});telemetry()
                        self.dispatch.hold("after-send",ready_path+".fault")
                        # handed_off: local sendall returned. Recipient processing is not confirmed by this protocol.
                        event["dispatchOutcome"]=self.dispatch.outcome(held,"handed_off","sendall_returned")
                        event["recipientProcessing"]="unconfirmed"
                    self.events.append(event)
            except (ssl.SSLError,OSError,ValueError,TypeError) as error:
                self.events.append({"status":"failed","code":"transport_or_message_rejected","errorType":type(error).__name__,
                                    "certificateVerifyCode":getattr(error,"verify_code",None),
                                    "certificateVerifyMessage":getattr(error,"verify_message",None)})
                connection.close()
            telemetry()  # Research observations only, never reload protocol state.
        listener.close()
        telemetry()

def departed(stream):
    """True when the peer has closed or sent anything after its single request; the protocol expects silence."""
    if stream.pending():return True
    return bool(select.select([stream.fileno()],[],[],0)[0])

def client(config,message,output):
    """One request. With deadlineMs the recipient keeps its own record: request sent, bytes received (receipt) and,
    when expectedArtifactDigest is given, its local processing check. None of this reaches the coordinator."""
    start=time.perf_counter();context=tls(config);host,port,name=peer_endpoint(config)
    deadline=config.get("deadlineMs")
    if deadline is not None and (type(deadline) is not int or not 100<=deadline<=60000):raise ValueError("invalid_recipient_deadline")
    timeout=2 if deadline is None else deadline/1000
    report={"endpoint":{"host":host,"port":port,"serverName":name}}
    with socket.create_connection((host,port),timeout=timeout) as raw:
        report["localAddress"],report["peerAddress"]=raw.getsockname()[0],raw.getpeername()[0]
        with context.wrap_socket(raw,server_hostname=name) as stream:
            if sha(stream.getpeercert(binary_form=True))!=config["serverFingerprint"]:raise ValueError("coordinator_not_enrolled")
            data=encoded(message)
            if deadline is not None:stream.settimeout(max(.001,deadline/1000-(time.perf_counter()-start)))
            stream.sendall(data);report["requestSentMs"]=1000*(time.perf_counter()-start)
            try:response,size=receive(stream)
            except (socket.timeout,TimeoutError,ConnectionError,ssl.SSLError,ValueError) as error:
                if deadline is None:raise
                # No response line arrived: the deadline passed, or the coordinator's connection ended first.
                timed_out=isinstance(error,(socket.timeout,TimeoutError))
                report.update({**observations(start),"response":None,"receipt":"none_before_deadline" if timed_out else "none_connection_closed",
                               "deadlineMs":deadline,"closeError":None if timed_out else type(error).__name__,
                               "tls":stream.version(),"application_bytes_sent":len(data),"application_bytes_received":0})
                Path(output).write_text(json.dumps(report,indent=2));return
            report.update({**observations(start),"response":response,"tls":stream.version(),"application_bytes_sent":len(data),"application_bytes_received":size})
            if deadline is not None:
                # Receipt of the artifact bytes themselves, as opposed to a reply that carries none (a refusal).
                report["receipt"]="artifact_bytes_received" if isinstance(response.get("artifact"),str) else "reply_without_artifact"
                report["receivedMs"]=1000*(time.perf_counter()-start)
                expected=config.get("expectedArtifactDigest")
                if expected is not None and isinstance(response.get("artifact"),str):
                    artifact=base64.b64decode(response["artifact"],validate=True)
                    report["processing"]={"artifactSha256":sha(artifact),"bytes":len(artifact),"digestMatches":sha(artifact)==expected}
    Path(output).write_text(json.dumps(report,indent=2))

if __name__=="__main__":
    parser=argparse.ArgumentParser();parser.add_argument("role",choices=["coordinator","client"]);parser.add_argument("--config",required=True);parser.add_argument("--ready");parser.add_argument("--report",required=True);parser.add_argument("--message")
    args=parser.parse_args();config=json.loads(Path(args.config).read_text(),object_pairs_hook=unique_object)
    if args.role=="coordinator":Coordinator(config).serve(args.ready,args.report)
    else:client(config,json.loads(Path(args.message).read_text()),args.report)
