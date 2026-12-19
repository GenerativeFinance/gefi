use super::*;
use axum::{
    body::{to_bytes, Body},
    extract::Path,
    http::Request,
};
use tower::ServiceExt;

const SERVICE_TOKEN: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const BROKER_TOKEN: &str = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
fn fixtures() -> Vec<Value> {
    serde_json::from_str(include_str!("../../../../contracts/v2/fixtures.json")).unwrap()
}
fn template() -> Value {
    fixtures()
        .into_iter()
        .find(|f| f["name"] == "structural-request-no-proof-claim")
        .unwrap()["value"]
        .clone()
}
fn timestamp(offset: i64) -> String {
    (Utc::now() + chrono::Duration::seconds(offset))
        .to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
}

#[test]
fn agreed_structural_fixtures_and_canonical_vectors() {
    for fixture in fixtures() {
        assert_eq!(
            validate(fixture["schema"].as_str().unwrap(), &fixture["value"]),
            fixture["valid"].as_bool().unwrap(),
            "{}",
            fixture["name"]
        );
    }
    let request = template();
    assert_eq!(
        context_digest(&request["expected"]),
        "1278cec17a838af5e2a41244a605543e78306df00e2ea68984bd0d2e1f1cb6fd"
    );
    assert_eq!(
        canonical_statement_bytes(&request["statement"])
            .unwrap()
            .len(),
        92
    );
    assert_eq!(
        canonical_statement_digest(&request["statement"]).unwrap(),
        request["expected"]["statementDigest"].as_str().unwrap()
    );
    let mut decimal = request["expected"].clone();
    decimal["proofArtifact"]["byteLength"] = json!(128.0);
    assert_eq!(
        context_digest(&decimal),
        context_digest(&request["expected"])
    );
}
#[derive(Default)]
struct Authority {
    records: Mutex<HashMap<String, TrustedAdmission>>,
    calls: AtomicUsize,
    revoke_on: AtomicUsize,
    expire_on: AtomicUsize,
    mode: AtomicUsize,
    // Diagnostic only: when each counted broker call arrived, so a call-count
    // mismatch shows whether the extra call was a lease renewal during native work.
    arrivals: Mutex<Vec<std::time::Instant>>,
    // Where native work stood when each counted broker call arrived (#1221):
    // the barrier, not the runner's speed, decides which authorization this is.
    phases: Mutex<Vec<&'static str>>,
    stage: Arc<AtomicUsize>,
}
const BEFORE_NATIVE: usize = 0;
const DURING_NATIVE: usize = 1;
const AFTER_NATIVE: usize = 2;
fn phase(stage: usize) -> &'static str {
    match stage {
        BEFORE_NATIVE => "before_native",
        DURING_NATIVE => "during_native",
        _ => "after_native",
    }
}
/// How long a verification is held open before the real native verifier runs.
#[derive(Clone, Copy)]
enum Hold {
    Pass,
    Sleep(Duration),
    /// Until the test adds a permit to `HeldNative::release`.
    Barrier,
}
/// The real in-process verifier behind a test-controlled hold. It records when
/// native work starts and ends; the proof is still checked by `NativeContext`.
struct HeldNative {
    inner: Arc<NativeContext>,
    stage: Arc<AtomicUsize>,
    hold: Mutex<Hold>,
    release: Arc<Semaphore>,
    entries: AtomicUsize,
}
#[async_trait]
impl NativeExecutor for HeldNative {
    fn key(&self) -> Result<Value, Fault> {
        Ok(self.inner.key())
    }
    fn descriptor(&self) -> Value {
        NativeExecutor::descriptor(&*self.inner)
    }
    async fn prove(
        self: Arc<Self>,
        statement: Value,
        lease: std::time::Instant,
        control: Control,
        permit: tokio::sync::OwnedSemaphorePermit,
    ) -> Result<Value, Fault> {
        NativeExecutor::prove(self.inner.clone(), statement, lease, control, permit).await
    }
    async fn verify(
        self: Arc<Self>,
        statement: Value,
        proof: Vec<u8>,
        lease: std::time::Instant,
        control: Control,
        permit: tokio::sync::OwnedSemaphorePermit,
    ) -> Result<bool, Fault> {
        self.entries.fetch_add(1, Ordering::SeqCst);
        self.stage.store(DURING_NATIVE, Ordering::SeqCst);
        let hold = *self.hold.lock().unwrap();
        match hold {
            Hold::Pass => {}
            Hold::Sleep(period) => tokio::time::sleep(period).await,
            Hold::Barrier => self
                .release
                .acquire()
                .await
                .map_err(|_| Fault::Internal)?
                .forget(),
        }
        let verified =
            NativeExecutor::verify(self.inner.clone(), statement, proof, lease, control, permit)
                .await;
        self.stage.store(AFTER_NATIVE, Ordering::SeqCst);
        verified
    }
}
async fn broker(
    State(authority): State<Arc<Authority>>,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> Response {
    if headers.get("authorization").and_then(|v| v.to_str().ok())
        != Some(format!("Bearer {BROKER_TOKEN}").as_str())
    {
        return StatusCode::UNAUTHORIZED.into_response();
    }
    match authority.mode.load(Ordering::SeqCst) {
        1 => return StatusCode::SERVICE_UNAVAILABLE.into_response(),
        2 => return "x".repeat(MAX_BODY + 1).into_response(),
        3 => return StatusCode::CONFLICT.into_response(),
        4 => return Fault::Deadline.response(None),
        5 => {
            return (
                StatusCode::TEMPORARY_REDIRECT,
                [("location", "/internal/verifier/admissions/other")],
            )
                .into_response()
        }
        6 => tokio::time::sleep(Duration::from_secs(3)).await,
        _ => {}
    }
    let call = authority.calls.fetch_add(1, Ordering::SeqCst) + 1;
    authority
        .arrivals
        .lock()
        .unwrap()
        .push(std::time::Instant::now());
    authority
        .phases
        .lock()
        .unwrap()
        .push(phase(authority.stage.load(Ordering::SeqCst)));
    let Some(mut record) = authority.records.lock().unwrap().get(&id).cloned() else {
        return StatusCode::NOT_FOUND.into_response();
    };
    if authority.revoke_on.load(Ordering::SeqCst) == call {
        record.active_key = None;
    }
    if authority.expire_on.load(Ordering::SeqCst) == call {
        record.admission_expires_at = timestamp(-1);
    }
    Json(record).into_response()
}
struct Fixture {
    authority: Arc<Authority>,
    native: Arc<NativeContext>,
    held: Arc<HeldNative>,
    renewals: tokio::sync::mpsc::UnboundedSender<()>,
    broker_url: String,
    service: Arc<Service>,
    client: reqwest::Client,
    url: String,
    servers: Vec<tokio::task::JoinHandle<()>>,
}
impl Drop for Fixture {
    fn drop(&mut self) {
        for task in &self.servers {
            task.abort();
        }
    }
}
impl Fixture {
    async fn new() -> Self {
        let authority = Arc::new(Authority::default());
        let broker_listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let broker_url = format!("http://{}/", broker_listener.local_addr().unwrap());
        let broker_app = Router::new()
            .route("/internal/verifier/admissions/:id", get(broker))
            .with_state(authority.clone());
        let broker_task =
            tokio::spawn(async move { axum::serve(broker_listener, broker_app).await.unwrap() });
        let native = Arc::new(NativeContext::setup().unwrap());
        let held = Arc::new(HeldNative {
            inner: native.clone(),
            stage: authority.stage.clone(),
            hold: Mutex::new(Hold::Pass),
            release: Arc::new(Semaphore::new(0)),
            entries: AtomicUsize::new(0),
        });
        let resolver =
            Arc::new(HttpAdmissionBroker::new(&broker_url, BROKER_TOKEN.into()).unwrap());
        let broker_url_kept = broker_url.clone();
        let source = String::from_utf8(
            std::process::Command::new("git")
                .args(["rev-parse", "HEAD"])
                .output()
                .unwrap()
                .stdout,
        )
        .unwrap()
        .trim()
        .to_string();
        let mut service = Service::configured(
            held.clone(),
            resolver,
            SERVICE_TOKEN.into(),
            source,
            Arc::new(SystemClock),
        )
        .unwrap();
        // Production renews on a 100 ms wall-clock interval; these tests send
        // each renewal explicitly, so a slow runner cannot add one (#1221).
        let (renewals, driven) = tokio::sync::mpsc::unbounded_channel();
        Arc::get_mut(&mut service).unwrap().renewal =
            Renewal::Driven(tokio::sync::Mutex::new(driven));
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        let app = router(service.clone());
        let task = tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        Self {
            authority,
            native,
            held,
            renewals,
            broker_url: broker_url_kept,
            service,
            client: reqwest::Client::builder()
                .timeout(Duration::from_secs(60))
                .build()
                .unwrap(),
            url,
            servers: vec![broker_task, task],
        }
    }
    fn authorize(&self, request: &Value) {
        self.authority.calls.store(0, Ordering::SeqCst);
        self.authority.revoke_on.store(0, Ordering::SeqCst);
        self.authority.expire_on.store(0, Ordering::SeqCst);
        self.authority.arrivals.lock().unwrap().clear();
        self.authority.phases.lock().unwrap().clear();
        self.authority.stage.store(BEFORE_NATIVE, Ordering::SeqCst);
        *self.held.hold.lock().unwrap() = Hold::Pass;
        // A refused renewal leaves its release permit unused; drop it so the
        // next held verification waits for its own barrier.
        while let Ok(permit) = self.held.release.try_acquire() {
            permit.forget();
        }
        self.authority.records.lock().unwrap().insert(
            request["expected"]["admissionContextId"]
                .as_str()
                .unwrap()
                .into(),
            TrustedAdmission {
                request_id: request["requestId"].as_str().unwrap().into(),
                expected: request["expected"].clone(),
                admission_expires_at: timestamp(180),
                active_key: Some(self.native.key()),
            },
        );
    }
    /// Broker calls since `authorize`, with arrival offsets from the first call
    /// and where native work stood at each. `execute` admits before native
    /// work, once per renewal while native work runs, then once after it.
    /// Renewals here are only the ones the test sent, never wall-clock ticks.
    fn broker_diagnostic(&self) -> String {
        let arrivals = self.authority.arrivals.lock().unwrap();
        let offsets: Vec<u128> = arrivals
            .iter()
            .map(|at| at.duration_since(arrivals[0]).as_millis())
            .collect();
        format!(
            "broker_calls={} phases={:?} offsets_ms={offsets:?} native_entries={} native_calls={} renewal=driven production_renewal_interval_ms={}",
            self.authority.calls.load(Ordering::SeqCst),
            self.authority.phases.lock().unwrap(),
            self.held.entries.load(Ordering::SeqCst),
            self.native.calls.load(Ordering::SeqCst),
            RENEWAL_INTERVAL.as_millis()
        )
    }
    fn phases(&self) -> Vec<&'static str> {
        self.authority.phases.lock().unwrap().clone()
    }
    /// Starts a verification without waiting for its response.
    fn start(&self, request: &Value) -> tokio::task::JoinHandle<(u16, Value)> {
        let call = self
            .client
            .post(format!("{}{PATH}", self.url))
            .header("content-type", "application/json")
            .bearer_auth(SERVICE_TOKEN)
            .body(request.to_string());
        tokio::spawn(async move {
            let response = call.send().await.unwrap();
            let status = response.status().as_u16();
            (
                status,
                serde_json::from_slice(&response.bytes().await.unwrap()).unwrap(),
            )
        })
    }
    /// Barrier: waits until `condition` holds, failing with the diagnostic.
    async fn until(&self, what: &str, condition: impl Fn(&Self) -> bool) {
        if tokio::time::timeout(Duration::from_secs(30), async {
            while !condition(self) {
                tokio::time::sleep(Duration::from_millis(1)).await;
            }
        })
        .await
        .is_err()
        {
            panic!("timed out waiting for {what}: {}", self.broker_diagnostic());
        }
    }
    fn broker_calls(&self) -> usize {
        self.authority.calls.load(Ordering::SeqCst)
    }
    /// Holds native work open, sends `renewals` renewals one at a time (each
    /// waits for its broker call), then releases native work.
    async fn verify_with_renewals(&self, request: &Value, renewals: usize) -> (u16, Value) {
        *self.held.hold.lock().unwrap() = Hold::Barrier;
        let response = self.start(request);
        self.until("native work to start", |f| {
            f.authority.stage.load(Ordering::SeqCst) == DURING_NATIVE
        })
        .await;
        for renewal in 1..=renewals {
            self.renewals.send(()).unwrap();
            self.until(&format!("renewal {renewal}"), |f| {
                f.broker_calls() == 1 + renewal
            })
            .await;
        }
        self.held.release.add_permits(1);
        response.await.unwrap()
    }
    async fn send(&self, request: &Value, credential: bool) -> (u16, Value) {
        let mut call = self
            .client
            .post(format!("{}{PATH}", self.url))
            .header("content-type", "application/json")
            .body(request.to_string());
        if credential {
            call = call.bearer_auth(SERVICE_TOKEN);
        }
        let response = call.send().await.unwrap();
        let status = response.status().as_u16();
        (
            status,
            serde_json::from_slice(&response.bytes().await.unwrap()).unwrap(),
        )
    }
    async fn rejection(&self, name: &str, request: &Value, code: &str) {
        let before = self.native.calls.load(Ordering::SeqCst);
        let (status, result) = self.send(request, true).await;
        let native_calls = self.native.calls.load(Ordering::SeqCst) - before;
        assert!(status >= 400, "{name}: {result}");
        assert_eq!(result["code"], code, "{name}: {result}");
        assert!(validate("Error", &result), "{name}: {result}");
        println!("V2_CASE {name} status={status} code={code} native_calls={native_calls}");
    }
}
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn native_proof_and_independent_broker_over_real_http() {
    let fixture = Fixture::new().await;
    let key_response = fixture
        .client
        .get(format!("{}/v2/key-context", fixture.url))
        .bearer_auth(SERVICE_TOKEN)
        .send()
        .await
        .unwrap();
    assert_eq!(key_response.status().as_u16(), 200);
    let key: Value = serde_json::from_slice(&key_response.bytes().await.unwrap()).unwrap();
    assert_eq!(key, fixture.native.key());
    assert!(validate("Key", &key));
    let mut request = template();
    request["deadlineAt"] = json!(timestamp(120));
    request["expected"]["key"] = key;
    let proof_response = fixture
        .client
        .post(format!("{}/v2/prove/numeric-statement", fixture.url))
        .bearer_auth(SERVICE_TOKEN)
        .header("content-type", "application/json")
        .body(request["statement"].to_string())
        .send()
        .await
        .unwrap();
    let proof_status = proof_response.status();
    let proof: Value = serde_json::from_slice(&proof_response.bytes().await.unwrap()).unwrap();
    assert_eq!(proof_status.as_u16(), 200, "{proof}");
    assert!(validate("Proof", &proof));
    let bytes = STANDARD.decode(proof["bytes"].as_str().unwrap()).unwrap();
    assert_eq!(bytes.len(), 128);
    request["proof"] = proof;
    request["expected"]["proofArtifact"]["sha256"] = json!(sha(&bytes));
    fixture.authorize(&request);
    let (status, result) = fixture.send(&request, true).await;
    assert_eq!(status, 200, "{result}");
    assert_eq!(result["verified"], true);
    assert!(validate("Result", &result));
    assert_eq!(result["applicationBinding"], "not_proven");
    assert_eq!(result["verificationScope"], "numeric_statement_only");
    let diagnostic = fixture.broker_diagnostic();
    println!("V2_DIAG real_numeric_positive {diagnostic}");
    assert_eq!(
        fixture.authority.calls.load(Ordering::SeqCst),
        2,
        "{diagnostic}"
    );
    assert_eq!(
        fixture.phases(),
        ["before_native", "after_native"],
        "{diagnostic}"
    );
    println!("V2_CASE real_numeric_positive status=200 verified=true");
    // #1221: with no renewal sent, the count stays exactly two however long
    // native work takes (150 ms reproduced `left: 3 right: 2` on the wall clock).
    for held_ms in [150u64, 1000] {
        fixture.authorize(&request);
        *fixture.held.hold.lock().unwrap() = Hold::Sleep(Duration::from_millis(held_ms));
        let entries = fixture.held.entries.load(Ordering::SeqCst);
        let (status, held) = fixture.send(&request, true).await;
        let diagnostic = fixture.broker_diagnostic();
        println!("V2_DIAG real_numeric_positive_held_{held_ms}ms {diagnostic}");
        assert_eq!(status, 200, "{held}");
        assert_eq!(held, result, "{diagnostic}");
        assert_eq!(fixture.broker_calls(), 2, "{diagnostic}");
        assert_eq!(
            fixture.phases(),
            ["before_native", "after_native"],
            "{diagnostic}"
        );
        assert_eq!(
            fixture.held.entries.load(Ordering::SeqCst),
            entries + 1,
            "{diagnostic}"
        );
        println!("V2_CASE real_numeric_positive_held_{held_ms}ms status=200 verified=true broker_calls=2");
    }
    fixture.authorize(&request);
    let (_, retry) = fixture.send(&request, true).await;
    assert_eq!(retry, result);
    println!("V2_CASE identical_numeric_retry status=200 verified=true acceptance=not_claimed");
    for (field, value) in [
        ("tenantId", json!("tenant-other")),
        ("projectId", json!("project-other")),
        ("modelId", json!("model-other")),
        ("modelVersionId", json!("version-other")),
        ("roundId", json!("round-other")),
        ("rosterDigest", json!("1".repeat(64))),
        ("policyDigest", json!("2".repeat(64))),
        (
            "parent",
            json!({"kind":"continuation","attemptId":"other-parent","artifactDigest":"3".repeat(64)}),
        ),
    ] {
        let mut changed = request.clone();
        changed["expected"]["application"][field] = value;
        fixture
            .rejection(&format!("wrong_{field}"), &changed, "context_mismatch")
            .await;
    }
    let mut changed = request.clone();
    changed["requestId"] = json!("replayed-as-other-request");
    fixture
        .rejection("replay_other_request", &changed, "context_mismatch")
        .await;
    changed = request.clone();
    changed["expected"]["admissionContextId"] = json!("unknown");
    fixture
        .rejection("unknown_admission", &changed, "unauthorized")
        .await;
    changed = request.clone();
    changed["proof"]["bytes"] = json!(STANDARD.encode([0u8; 128]));
    fixture
        .rejection("changed_proof_bytes", &changed, "artifact_mismatch")
        .await;
    changed = request.clone();
    changed["statement"]["clients"][0]["x"] = json!("15");
    fixture
        .rejection("changed_input", &changed, "statement_mismatch")
        .await;
    changed = request.clone();
    changed["statement"]["output"] = json!("10");
    fixture
        .rejection("changed_output", &changed, "statement_mismatch")
        .await;
    for (name, pointer, replacement) in [
        ("changed_count", "/clients/0/count", json!(2)),
        ("changed_weight", "/weight", json!("9")),
    ] {
        let mut changed = request.clone();
        *changed["statement"].pointer_mut(pointer).unwrap() = replacement;
        let before = fixture.native.calls.load(Ordering::SeqCst);
        fixture
            .rejection(name, &changed, "statement_mismatch")
            .await;
        assert_eq!(fixture.native.calls.load(Ordering::SeqCst), before);
    }
    changed = request.clone();
    changed["statement"]["clients"]
        .as_array_mut()
        .unwrap()
        .swap(0, 1);
    let before = fixture.native.calls.load(Ordering::SeqCst);
    fixture
        .rejection("changed_client_order", &changed, "statement_mismatch")
        .await;
    assert_eq!(fixture.native.calls.load(Ordering::SeqCst), before);
    for name in [
        "admitted_zero_proof",
        "admitted_wrong_output",
        "admitted_wrong_count",
        "admitted_wrong_weight",
        "admitted_wrong_input",
        "admitted_wrong_client_order",
    ] {
        let mut invalid = request.clone();
        match name {
            "admitted_zero_proof" => {
                invalid["proof"]["bytes"] = json!(STANDARD.encode([0u8; 128]));
                invalid["expected"]["proofArtifact"]["sha256"] = json!(sha(&[0u8; 128]));
            }
            "admitted_wrong_output" => invalid["statement"]["output"] = json!("10"),
            "admitted_wrong_count" => invalid["statement"]["clients"][0]["count"] = json!(2),
            "admitted_wrong_weight" => invalid["statement"]["weight"] = json!("9"),
            "admitted_wrong_input" => invalid["statement"]["clients"][0]["x"] = json!("15"),
            "admitted_wrong_client_order" => invalid["statement"]["clients"]
                .as_array_mut()
                .unwrap()
                .swap(0, 1),
            _ => unreachable!(),
        }
        // The independently stored fixture admission permits these changed
        // statements so a shape/digest rejection cannot masquerade as native
        // cryptographic input binding. The old genuine proof must still fail.
        invalid["expected"]["statementDigest"] =
            json!(canonical_statement_digest(&invalid["statement"]).unwrap());
        fixture.authorize(&invalid);
        let before = fixture.native.calls.load(Ordering::SeqCst);
        let (status, rejected) = fixture.send(&invalid, true).await;
        assert_eq!(fixture.native.calls.load(Ordering::SeqCst), before + 1);
        assert_eq!(status, 200, "{name}: {rejected}");
        assert_eq!(rejected["reason"], "proof_rejected");
        assert_eq!(rejected["verified"], false);
        assert!(validate("Result", &rejected));
        println!("V2_CASE {name} status=200 verified=false boundary=native");
    }
    let foreign = NativeContext::setup().unwrap();
    let rogue = foreign.prove(&request["statement"]).unwrap();
    let rogue_bytes = STANDARD.decode(rogue["bytes"].as_str().unwrap()).unwrap();
    assert!(foreign.verify(&request["statement"], &rogue_bytes).unwrap());
    changed = request.clone();
    changed["proof"] = rogue;
    changed["expected"]["proofArtifact"]["sha256"] = json!(sha(&rogue_bytes));
    fixture.authorize(&changed);
    let (status, rejected) = fixture.send(&changed, true).await;
    assert_eq!(status, 200);
    assert_eq!(rejected["reason"], "proof_rejected");
    assert_eq!(rejected["verified"], false);
    println!(
        "V2_CASE rogue_key_proof_with_trusted_metadata status=200 verified=false boundary=native"
    );
    changed = request.clone();
    changed["expected"]["key"] = foreign.key();
    fixture.authorize(&changed);
    fixture
        .rejection("foreign_key_context", &changed, "key_mismatch")
        .await;
    fixture.authorize(&request);
    let admission_id = request["expected"]["admissionContextId"].as_str().unwrap();
    fixture
        .authority
        .records
        .lock()
        .unwrap()
        .get_mut(admission_id)
        .unwrap()
        .active_key = None;
    fixture
        .rejection("revoked_key", &request, "key_context_unavailable")
        .await;
    fixture.authorize(&request);
    fixture
        .authority
        .records
        .lock()
        .unwrap()
        .get_mut(admission_id)
        .unwrap()
        .active_key
        .as_mut()
        .unwrap()["keyContextId"] = json!("lost-context");
    fixture
        .rejection("lost_key_context", &request, "key_context_unavailable")
        .await;
    fixture.authorize(&request);
    fixture
        .authority
        .records
        .lock()
        .unwrap()
        .get_mut(admission_id)
        .unwrap()
        .active_key
        .as_mut()
        .unwrap()["verifyingKeyDigest"] = json!("a".repeat(64));
    fixture
        .rejection("wrong_active_key_digest", &request, "key_mismatch")
        .await;
    fixture.authorize(&request);
    fixture
        .authority
        .records
        .lock()
        .unwrap()
        .get_mut(admission_id)
        .unwrap()
        .admission_expires_at = timestamp(-1);
    fixture
        .rejection("expired_admission", &request, "deadline_exceeded")
        .await;
    fixture.authorize(&request);
    changed = request.clone();
    changed["deadlineAt"] = json!(timestamp(-1));
    fixture
        .rejection("expired_deadline", &changed, "deadline_exceeded")
        .await;
    changed = request.clone();
    changed["deadlineAt"] = json!(timestamp(400));
    fixture
        .rejection("overlong_deadline", &changed, "deadline_exceeded")
        .await;
    // #1221: each case names the authorization that must refuse. Call 2 is the
    // renewal only when a renewal is sent while native work is held, and the
    // post-work check only when none is; the recorded phase proves which.
    for (name, at_renewal, revoke, code) in [
        ("revoked_at_renewal", true, true, "key_context_unavailable"),
        ("expired_at_renewal", true, false, "deadline_exceeded"),
        (
            "revoked_after_native_work",
            false,
            true,
            "key_context_unavailable",
        ),
        (
            "expired_after_native_work",
            false,
            false,
            "deadline_exceeded",
        ),
    ] {
        fixture.authorize(&request);
        let trigger = if revoke {
            &fixture.authority.revoke_on
        } else {
            &fixture.authority.expire_on
        };
        trigger.store(2, Ordering::SeqCst);
        let entries = fixture.held.entries.load(Ordering::SeqCst);
        let native_calls = fixture.native.calls.load(Ordering::SeqCst);
        let (status, refused) = fixture
            .verify_with_renewals(&request, usize::from(at_renewal))
            .await;
        let diagnostic = fixture.broker_diagnostic();
        println!("V2_DIAG {name} {diagnostic}");
        assert!(status >= 400, "{name}: {refused} {diagnostic}");
        assert_eq!(refused["code"], code, "{name}: {refused} {diagnostic}");
        assert!(validate("Error", &refused), "{name}: {refused}");
        assert!(
            refused.get("verified") != Some(&json!(true)),
            "{name}: {refused}"
        );
        assert!(refused.get("proofDigest").is_none(), "{name}: {refused}");
        let refusing = if at_renewal {
            "during_native"
        } else {
            "after_native"
        };
        assert_eq!(
            fixture.phases(),
            ["before_native", refusing],
            "{name}: the {refusing} authorization must be the one that refuses; {diagnostic}"
        );
        assert_eq!(
            fixture.held.entries.load(Ordering::SeqCst),
            entries + 1,
            "{name}: {diagnostic}"
        );
        // Refused at renewal: native work is cancelled before the verifier runs.
        assert_eq!(
            fixture.native.calls.load(Ordering::SeqCst),
            native_calls + usize::from(!at_renewal),
            "{name}: {diagnostic}"
        );
        println!("V2_CASE {name} status={status} code={code} refused_by={refusing}");
    }
    fixture.authorize(&request);
    let permit = fixture
        .service
        .native_slots
        .clone()
        .acquire_owned()
        .await
        .unwrap();
    fixture
        .rejection(
            "native_capacity_exhaustion",
            &request,
            "backend_unavailable",
        )
        .await;
    drop(permit);
    let permits = fixture
        .service
        .requests
        .clone()
        .acquire_many_owned(8)
        .await
        .unwrap();
    fixture
        .rejection("http_capacity_exhaustion", &request, "backend_unavailable")
        .await;
    drop(permits);
    changed = request.clone();
    changed["relation"] = json!("private-packet");
    fixture
        .rejection(
            "unsupported_private_relation",
            &changed,
            "unsupported_relation",
        )
        .await;
    changed = request.clone();
    changed["verified"] = json!(true);
    fixture
        .rejection("caller_verified_flag", &changed, "validation_failed")
        .await;
    changed = request.clone();
    changed["proof"]["bytes"] = json!("A".repeat(20_000));
    fixture
        .rejection("oversized_body", &changed, "validation_failed")
        .await;
    changed = request.clone();
    changed["proof"]["bytes"] = json!("A");
    fixture
        .rejection("malformed_proof", &changed, "validation_failed")
        .await;
    let (status, unauthorized) = fixture.send(&request, false).await;
    assert_eq!(status, 401);
    assert_eq!(unauthorized["code"], "unauthorized");
    println!("V2_CASE missing_service_credential status=401");
    fixture.authority.mode.store(1, Ordering::SeqCst);
    fixture
        .rejection("broker_unavailable", &request, "backend_unavailable")
        .await;
    fixture.authority.mode.store(2, Ordering::SeqCst);
    fixture
        .rejection("oversized_broker_response", &request, "internal_error")
        .await;
    fixture.authority.mode.store(3, Ordering::SeqCst);
    fixture
        .rejection("broker_revoked_admission", &request, "context_mismatch")
        .await;
    fixture.authority.mode.store(4, Ordering::SeqCst);
    fixture
        .rejection("broker_expired_admission", &request, "deadline_exceeded")
        .await;
    fixture.authority.mode.store(5, Ordering::SeqCst);
    fixture
        .rejection(
            "broker_redirect_not_followed",
            &request,
            "backend_unavailable",
        )
        .await;
    fixture.authority.mode.store(6, Ordering::SeqCst);
    fixture
        .rejection(
            "broker_real_response_timeout",
            &request,
            "backend_unavailable",
        )
        .await;
    fixture.authority.mode.store(0, Ordering::SeqCst);
    fixture.authorize(&request);
    if let Ok(path) = std::env::var("GEFI_V2_EVIDENCE_DIR") {
        let path = std::path::PathBuf::from(path);
        std::fs::create_dir_all(&path).unwrap();
        for (name, value) in [
            ("request.json", request.clone()),
            ("result.json", result),
            (
                "trusted-admission.json",
                serde_json::to_value(
                    fixture
                        .authority
                        .records
                        .lock()
                        .unwrap()
                        .get(admission_id)
                        .unwrap(),
                )
                .unwrap(),
            ),
        ] {
            std::fs::write(path.join(name), serde_json::to_vec_pretty(&value).unwrap()).unwrap();
        }
        std::fs::write(path.join("proof.bin"), bytes).unwrap();
        std::fs::write(
            path.join("statement.bin"),
            canonical_statement_bytes(&request["statement"]).unwrap(),
        )
        .unwrap();
    }
}
/// Builds and proves the fixture request against this fixture's native key.
async fn proved_request(fixture: &Fixture) -> Value {
    let mut request = template();
    request["deadlineAt"] = json!(timestamp(120));
    request["expected"]["key"] = fixture.native.key();
    let proof = NativeContext::prove(&fixture.native, &request["statement"]).unwrap();
    let bytes = STANDARD.decode(proof["bytes"].as_str().unwrap()).unwrap();
    request["proof"] = proof;
    request["expected"]["proofArtifact"]["sha256"] = json!(sha(&bytes));
    request
}
/// #1221: renewals are counted exactly, in order, around one native execution.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn renewals_during_native_work_are_exact_and_ordered() {
    let fixture = Fixture::new().await;
    let request = proved_request(&fixture).await;
    for renewals in [0usize, 1, 3] {
        fixture.authorize(&request);
        let entries = fixture.held.entries.load(Ordering::SeqCst);
        let native_calls = fixture.native.calls.load(Ordering::SeqCst);
        let (status, result) = fixture.verify_with_renewals(&request, renewals).await;
        let diagnostic = fixture.broker_diagnostic();
        println!("V2_DIAG renewals_{renewals} {diagnostic}");
        assert_eq!(status, 200, "{result} {diagnostic}");
        assert_eq!(result["verified"], true, "{diagnostic}");
        let mut expected = vec!["before_native"];
        expected.extend(std::iter::repeat_n("during_native", renewals));
        expected.push("after_native");
        assert_eq!(fixture.phases(), expected, "{diagnostic}");
        assert_eq!(fixture.broker_calls(), renewals + 2, "{diagnostic}");
        assert_eq!(
            fixture.held.entries.load(Ordering::SeqCst),
            entries + 1,
            "{diagnostic}"
        );
        assert_eq!(
            fixture.native.calls.load(Ordering::SeqCst),
            native_calls + 1,
            "{diagnostic}"
        );
        println!(
            "V2_CASE renewals_{renewals} status=200 broker_calls={} native_executions=1",
            renewals + 2
        );
    }
}
/// The production source is the 100 ms wall-clock interval, and it does renew
/// while native work runs. Only "at least one" is asserted: the exact count of
/// a wall-clock source depends on the runner, which is what #1221 removes from
/// the other tests.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn production_renewal_source_is_the_100ms_interval() {
    assert_eq!(RENEWAL_INTERVAL, Duration::from_millis(100));
    assert!(matches!(
        Service::unavailable().renewal,
        Renewal::Interval(period) if period == RENEWAL_INTERVAL
    ));
    let native = Arc::new(NativeContext::setup().unwrap());
    let configured = Service::configured(
        native.clone(),
        Arc::new(HttpAdmissionBroker::new("http://127.0.0.1:9/", BROKER_TOKEN.into()).unwrap()),
        SERVICE_TOKEN.into(),
        "0".repeat(40),
        Arc::new(SystemClock),
    )
    .unwrap();
    assert!(matches!(
        configured.renewal,
        Renewal::Interval(period) if period == RENEWAL_INTERVAL
    ));
    let fixture = Fixture::new().await;
    let request = proved_request(&fixture).await;
    fixture.authorize(&request);
    let wall_clock = Service::configured(
        fixture.held.clone(),
        Arc::new(HttpAdmissionBroker::new(&fixture.broker_url, BROKER_TOKEN.into()).unwrap()),
        SERVICE_TOKEN.into(),
        "0".repeat(40),
        Arc::new(SystemClock),
    )
    .unwrap();
    *fixture.held.hold.lock().unwrap() = Hold::Sleep(Duration::from_millis(450));
    let verified = wall_clock.execute(&request).await.unwrap();
    let diagnostic = fixture.broker_diagnostic();
    // This case uses the wall-clock interval; `renewal=driven` in the shared
    // diagnostic describes the fixture service, not this one.
    println!("V2_DIAG production_interval source=interval_100ms {diagnostic}");
    assert_eq!(verified["verified"], true, "{diagnostic}");
    let phases = fixture.phases();
    assert_eq!(phases.first(), Some(&"before_native"), "{diagnostic}");
    assert_eq!(phases.last(), Some(&"after_native"), "{diagnostic}");
    assert!(
        phases.iter().filter(|p| **p == "during_native").count() >= 1,
        "the 100 ms interval must renew during 450 ms of native work: {diagnostic}"
    );
    println!("V2_CASE production_interval_renews status=200 renewal_interval_ms=100");
}
#[tokio::test]
async fn absent_backend_never_satisfies_genuine_gate() {
    let response = router(Service::unavailable())
        .oneshot(
            Request::post(PATH)
                .header("content-type", "application/json")
                .body(Body::from(template().to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::SERVICE_UNAVAILABLE);
    let value: Value =
        serde_json::from_slice(&to_bytes(response.into_body(), 4096).await.unwrap()).unwrap();
    assert!(validate("Error", &value));
    assert_eq!(value["code"], "backend_unavailable");
    assert_eq!(value["verified"], false);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn actual_prover_capacity_survives_client_cancellation() {
    let fixture = Fixture::new().await;
    let statement = template()["statement"].clone();
    let (ready_tx, ready_rx) = tokio::sync::oneshot::channel();
    let (release_tx, release_rx) = std::sync::mpsc::channel();
    let native = fixture.native.clone();
    // Controlled engine contention, not a simulated successful proof or an OOM
    // claim. The actual HTTP handler submits actual pinned native proving work.
    let holder = std::thread::spawn(move || {
        let _guard = native.session.lock().unwrap();
        ready_tx.send(()).unwrap();
        let _ = release_rx.recv();
    });
    ready_rx.await.unwrap();
    let client = fixture.client.clone();
    let url = format!("{}/v2/prove/numeric-statement", fixture.url);
    let body = statement.to_string();
    let job = tokio::spawn(async move {
        client
            .post(url)
            .bearer_auth(SERVICE_TOKEN)
            .header("content-type", "application/json")
            .body(body)
            .send()
            .await
    });
    tokio::time::timeout(Duration::from_secs(5), async {
        while fixture.service.native_slots.available_permits() != 0 {
            tokio::task::yield_now().await;
        }
    })
    .await
    .unwrap();
    for name in [
        "actual_prover_capacity_busy",
        "client_cancellation_keeps_native_capacity",
    ] {
        if name == "client_cancellation_keeps_native_capacity" {
            job.abort();
            tokio::task::yield_now().await;
        }
        let response = fixture
            .client
            .post(format!("{}/v2/prove/numeric-statement", fixture.url))
            .bearer_auth(SERVICE_TOKEN)
            .header("content-type", "application/json")
            .body(statement.to_string())
            .send()
            .await
            .unwrap();
        assert_eq!(response.status().as_u16(), 503);
        let error: Value = serde_json::from_slice(&response.bytes().await.unwrap()).unwrap();
        assert!(validate("Error", &error));
        assert_eq!(error["code"], "backend_unavailable");
        assert_eq!(fixture.service.native_slots.available_permits(), 0);
        println!("V2_CASE {name} status=503 code=backend_unavailable boundary=native_capacity");
    }
    release_tx.send(()).unwrap();
    holder.join().unwrap();
    tokio::time::timeout(Duration::from_secs(20), async {
        while fixture.service.native_slots.available_permits() != 1 {
            tokio::task::yield_now().await;
        }
    })
    .await
    .unwrap();
    let response = fixture
        .client
        .post(format!("{}/v2/prove/numeric-statement", fixture.url))
        .bearer_auth(SERVICE_TOKEN)
        .header("content-type", "application/json")
        .body(statement.to_string())
        .send()
        .await
        .unwrap();
    assert_eq!(response.status().as_u16(), 200);
    let proof: Value = serde_json::from_slice(&response.bytes().await.unwrap()).unwrap();
    assert!(validate("Proof", &proof));
    let mut request = template();
    request["deadlineAt"] = json!(timestamp(120));
    request["expected"]["key"] = fixture.native.key();
    request["expected"]["proofArtifact"]["sha256"] = json!(sha(&STANDARD
        .decode(proof["bytes"].as_str().unwrap())
        .unwrap()));
    request["proof"] = proof;
    fixture.authorize(&request);
    let (status, verified) = fixture.send(&request, true).await;
    assert_eq!(status, 200);
    assert_eq!(verified["verified"], true);
    assert_eq!(verified["applicationBinding"], "not_proven");
    println!("V2_CASE actual_prover_recovers_after_cancellation status=200 verified=true boundary=native");
}
