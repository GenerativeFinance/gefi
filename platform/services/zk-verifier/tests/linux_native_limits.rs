//! Required gate, not a portable skipped test. Enable resource-conformance and
//! run on Linux with the actual compiled worker. Missing enforcement/backend
//! makes the gate fail. Fault probes execute real kernel behavior and never
//! manufacture a successful proof.
#![cfg(feature = "resource-conformance")]

#[cfg(not(target_os = "linux"))]
#[test]
fn required_resource_gate_needs_linux() {
    panic!("required Linux resource enforcement unavailable; skips cannot satisfy this gate");
}

#[cfg(target_os = "linux")]
mod linux {
    use axum::{
        extract::{Path as RoutePath, State},
        http::{HeaderMap, StatusCode},
        response::IntoResponse,
        routing::get,
        Json, Router,
    };
    use base64::{engine::general_purpose::STANDARD, Engine};
    use chrono::{Duration as ChronoDuration, Utc};
    use gefi_service_contracts::canonical_statement_bytes;
    use gefi_zk_verifier::{
        genuine::{self, Fault, HttpAdmissionBroker, Service, SystemClock, TrustedAdmission},
        native_process::{Cancellation, Control, Limits, Operation, Supervisor},
    };
    use serde_json::{json, Value};
    use sha2::{Digest, Sha256};
    use std::{
        path::{Path, PathBuf},
        sync::{Arc, Mutex},
        time::{Duration, Instant},
    };

    fn worker() -> PathBuf {
        std::env::var_os("GEFI_RESOURCE_WORKER")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from(env!("CARGO_BIN_EXE_gefi-zk-verifier")))
    }
    fn template() -> Value {
        let fixtures: Vec<Value> =
            serde_json::from_str(include_str!("../../../contracts/v2/fixtures.json")).unwrap();
        fixtures
            .into_iter()
            .find(|v| v["name"] == "structural-request-no-proof-claim")
            .unwrap()["value"]
            .clone()
    }
    fn hash(bytes: &[u8]) -> String {
        hex::encode(Sha256::digest(bytes))
    }
    fn lease() -> Instant {
        Instant::now() + Duration::from_secs(5)
    }
    fn add(cases: &mut Vec<Value>, name: &str, observed: Value) {
        println!("LINUX_NATIVE_CASE {name} {}", observed);
        cases.push(json!({"name":name,"expectedOutcomeSatisfied":true,"observation":observed}));
        if let Some(out) = std::env::var_os("GEFI_NATIVE_RESOURCE_EVIDENCE_DIR") {
            let out = PathBuf::from(out);
            std::fs::create_dir_all(&out).unwrap();
            std::fs::write(out.join("progress.json"),serde_json::to_vec_pretty(&json!({
                "sourceRevision":source(),"checkpointOnly":true,"requiredGateSatisfied":false,"completedCases":cases})).unwrap()).unwrap();
        }
    }
    async fn wait_activity(native: &Supervisor, field: &str) -> Value {
        let end = Instant::now() + Duration::from_secs(3);
        loop {
            let value = native.activity();
            if !value[field].is_null() && value[field] != false {
                return value;
            }
            assert!(
                Instant::now() < end,
                "worker never reached expected activity {field}: {value}"
            );
            tokio::time::sleep(Duration::from_millis(2)).await;
        }
    }
    async fn wait_rotation(native: &Supervisor, old: &Value) -> Value {
        let end = Instant::now() + Duration::from_secs(12);
        loop {
            if let Ok(key) = native.key() {
                if &key != old && !native.is_busy() {
                    return key;
                }
            }
            assert!(Instant::now() < end, "worker did not recover/rekey");
            tokio::time::sleep(Duration::from_millis(2)).await;
        }
    }
    fn last_job(native: &Supervisor) -> Value {
        native
            .observations()
            .into_iter()
            .rev()
            .find(|v| v.get("jobId").is_some())
            .expect("actual job observation")
    }
    fn frame_bytes(value: Value) -> u64 {
        4 + serde_json::to_vec(&value).unwrap().len() as u64
    }
    fn assert_job_ipc(native: &Supervisor, operation: Operation, result: &Value, verified: Value) {
        let event = last_job(native);
        let id = event["jobId"].clone();
        assert_eq!(
            event["ipcMeasurement"]["supervisorToWorkerBytes"],
            frame_bytes(json!({"id":id,"operation":operation}))
        );
        let output = frame_bytes(json!({"kind":"native_started","id":id}))
            + frame_bytes(json!({"kind":"native_finished","id":id,"nativeVerified":verified}))
            + frame_bytes(json!({"kind":"result","id":id,"value":result}));
        assert_eq!(event["ipcMeasurement"]["workerToSupervisorBytes"], output);
        assert_eq!(
            event["ipcMeasurement"]["delivery"],
            "worker_consumption_not_established_by_write"
        );
        let ready = native
            .observations()
            .into_iter()
            .rev()
            .find(|v| v["event"] == "worker_ready" && v["pid"] == event["pid"])
            .expect("separate setup observation");
        assert_eq!(ready["ipcMeasurement"]["supervisorToWorkerBytes"], 0);
        assert_eq!(
            ready["ipcMeasurement"]["workerToSupervisorBytes"],
            frame_bytes(json!({
            "kind":"ready","pid":ready["pid"],"pgid":ready["pid"],
            "limits":ready["limits"],"key":ready["key"]}))
        );
    }
    async fn genuine(native: &Supervisor, statement: &Value) -> Value {
        let proof = native
            .execute(
                Operation::Prove {
                    statement: statement.clone(),
                },
                lease(),
                Control::default(),
                None,
            )
            .await
            .expect("genuine prover required");
        assert!(genuine::validate("Proof", &proof));
        assert_job_ipc(
            native,
            Operation::Prove {
                statement: statement.clone(),
            },
            &proof,
            Value::Null,
        );
        let result = native
            .execute(
                Operation::Verify {
                    statement: statement.clone(),
                    proof: proof.clone(),
                },
                lease(),
                Control::default(),
                None,
            )
            .await
            .expect("genuine verifier required");
        assert_eq!(result, json!({"verified":true}));
        assert_job_ipc(
            native,
            Operation::Verify {
                statement: statement.clone(),
                proof: proof.clone(),
            },
            &result,
            json!(true),
        );
        proof
    }
    async fn recovery(
        native: &Supervisor,
        statement: &Value,
        cases: &mut Vec<Value>,
        name: &str,
        old: &Value,
    ) {
        let key = wait_rotation(native, old).await;
        let proof = genuine(native, statement).await;
        add(
            cases,
            name,
            json!({"freshKey":key,"keyContextChanged":key!=*old,
            "freshProofSha256":hash(&STANDARD.decode(proof["bytes"].as_str().unwrap()).unwrap()),"genuineVerified":true}),
        );
    }

    const SERVICE_TOKEN: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const BROKER_TOKEN: &str = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    struct HttpFixture {
        native: Arc<Supervisor>,
        sequence: std::sync::atomic::AtomicU64,
        authority: Arc<Mutex<TrustedAdmission>>,
        url: String,
        client: reqwest::Client,
        servers: Vec<tokio::task::JoinHandle<()>>,
    }
    impl Drop for HttpFixture {
        fn drop(&mut self) {
            for task in &self.servers {
                task.abort();
            }
        }
    }
    async fn admission(
        State(record): State<Arc<Mutex<TrustedAdmission>>>,
        RoutePath(id): RoutePath<String>,
        headers: HeaderMap,
    ) -> axum::response::Response {
        if headers.get("authorization").and_then(|v| v.to_str().ok())
            != Some(&format!("Bearer {BROKER_TOKEN}"))
        {
            return StatusCode::UNAUTHORIZED.into_response();
        }
        let record = record.lock().unwrap().clone();
        if record.expected["admissionContextId"] != id {
            return StatusCode::NOT_FOUND.into_response();
        }
        Json(record).into_response()
    }
    impl HttpFixture {
        async fn new() -> Self {
            let native = Arc::new(
                Supervisor::start_with_held_verify_response(
                    &worker(),
                    Limits {
                        job_wall_ms: 4000,
                        ..Limits::default()
                    },
                )
                .expect("enforcement required"),
            );
            let request = template();
            let authority = Arc::new(Mutex::new(TrustedAdmission {
                request_id: request["requestId"].as_str().unwrap().into(),
                expected: request["expected"].clone(),
                admission_expires_at: (Utc::now() + ChronoDuration::minutes(3))
                    .to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
                active_key: Some(native.key().unwrap()),
            }));
            let broker_listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
            let broker_url = format!("http://{}/", broker_listener.local_addr().unwrap());
            let app = Router::new()
                .route("/internal/verifier/admissions/:id", get(admission))
                .with_state(authority.clone());
            let broker =
                tokio::spawn(async move { axum::serve(broker_listener, app).await.unwrap() });
            let service = Service::configured(
                native.clone(),
                Arc::new(HttpAdmissionBroker::new(&broker_url, BROKER_TOKEN.into()).unwrap()),
                SERVICE_TOKEN.into(),
                source(),
                Arc::new(SystemClock),
            )
            .unwrap();
            let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
            let url = format!("http://{}", listener.local_addr().unwrap());
            let app = genuine::router(service);
            let server = tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
            Self {
                native,
                sequence: std::sync::atomic::AtomicU64::new(0),
                authority,
                url,
                client: reqwest::Client::new(),
                servers: vec![broker, server],
            }
        }
        async fn prepare(&self, deadline_ms: i64) -> Value {
            let mut request = template();
            let response = self
                .client
                .post(format!("{}/v2/prove/numeric-statement", self.url))
                .bearer_auth(SERVICE_TOKEN)
                .header("content-type", "application/json")
                .body(request["statement"].to_string())
                .send()
                .await
                .unwrap();
            let proof: Value = serde_json::from_slice(&response.bytes().await.unwrap()).unwrap();
            assert!(genuine::validate("Proof", &proof));
            request["proof"] = proof;
            request["expected"]["proofArtifact"]["sha256"] = json!(hash(
                &STANDARD
                    .decode(request["proof"]["bytes"].as_str().unwrap())
                    .unwrap()
            ));
            request["expected"]["key"] = self.native.key().unwrap();
            let serial = self
                .sequence
                .fetch_add(1, std::sync::atomic::Ordering::SeqCst);
            let suffix = format!(
                "{}-{serial}",
                request["expected"]["key"]["keyContextId"].as_str().unwrap()
            );
            request["requestId"] = json!(format!("resource-request-{suffix}"));
            request["expected"]["admissionContextId"] =
                json!(format!("resource-admission-{suffix}"));
            request["deadlineAt"] = json!((Utc::now() + ChronoDuration::milliseconds(deadline_ms))
                .to_rfc3339_opts(chrono::SecondsFormat::Millis, true));
            let mut record = self.authority.lock().unwrap();
            record.request_id = request["requestId"].as_str().unwrap().into();
            record.expected = request["expected"].clone();
            record.active_key = Some(self.native.key().unwrap());
            assert!(genuine::validate("Request",&request),"HTTP fixture must satisfy the accepted contract before native activity is expected");
            request
        }
        fn verify_task(&self, request: &Value) -> tokio::task::JoinHandle<(u16, Value)> {
            let client = self.client.clone();
            let url = format!("{}{}", self.url, genuine::PATH);
            let request = request.clone();
            tokio::spawn(async move {
                let response = client
                    .post(url)
                    .bearer_auth(SERVICE_TOKEN)
                    .header("content-type", "application/json")
                    .body(request.to_string())
                    .send()
                    .await
                    .unwrap();
                let code = response.status().as_u16();
                let value = serde_json::from_slice(&response.bytes().await.unwrap()).unwrap();
                (code, value)
            })
        }
        async fn recovered_http(
            &self,
            cases: &mut Vec<Value>,
            name: &str,
            old: &Value,
            previous: &Value,
        ) {
            let new = wait_rotation(&self.native, old).await;
            assert_ne!(&new, old);
            let before = self
                .native
                .observations()
                .iter()
                .filter(|v| v.get("jobId").is_some())
                .count();
            let mut retry = previous.clone();
            retry["deadlineAt"] = json!((Utc::now() + ChronoDuration::seconds(3))
                .to_rfc3339_opts(chrono::SecondsFormat::Millis, true));
            let (code, rejection) = self.verify_task(&retry).await.unwrap();
            assert_eq!(code, 503, "{rejection}");
            assert_eq!(rejection["code"], "key_context_unavailable");
            let after = self
                .native
                .observations()
                .iter()
                .filter(|v| v.get("jobId").is_some())
                .count();
            assert_eq!(before, after);
            add(
                cases,
                &format!("old_admission_rejected_before_{name}"),
                json!({"status":code,"error":rejection,"nativeDispatched":false}),
            );
            let request = self.prepare(3000).await;
            assert_ne!(request["requestId"], previous["requestId"]);
            assert_ne!(
                request["expected"]["admissionContextId"],
                previous["expected"]["admissionContextId"]
            );
            let (status, result) = self.verify_task(&request).await.unwrap();
            assert_eq!(status, 200, "{result}");
            assert_eq!(result["verified"], true);
            assert_eq!(result["verificationScope"], "numeric_statement_only");
            assert_eq!(result["applicationBinding"], "not_proven");
            add(
                cases,
                name,
                json!({"status":status,"result":result,"newKey":new}),
            );
        }
    }
    fn source() -> String {
        String::from_utf8(
            std::process::Command::new("git")
                .args(["rev-parse", "HEAD"])
                .output()
                .unwrap()
                .stdout,
        )
        .unwrap()
        .trim()
        .into()
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn required_linux_native_resource_gate() {
        let started = Instant::now();
        let mut cases = Vec::new();
        assert!(
            worker().is_file(),
            "native worker unavailable: required gate cannot skip"
        );
        assert!(Supervisor::start(
            Path::new("/definitely-missing-native-worker"),
            Limits::default()
        )
        .is_err());
        add(
            &mut cases,
            "missing_worker_fails_required_startup",
            json!({"unavailable":true,"fallback":false}),
        );
        let statement = template()["statement"].clone();
        let production_path = PathBuf::from(
            std::env::var_os("GEFI_PRODUCTION_WORKER")
                .expect("separately compiled production worker required"),
        );
        assert!(production_path.is_file(), "production backend unavailable");
        let production = Supervisor::start(&production_path, Limits::default())
            .expect("actual production-build worker required");
        genuine(&production, &statement).await;
        add(
            &mut cases,
            "production_build_genuine_positive",
            production.descriptor(),
        );
        let old_production_key = production.key().unwrap();
        assert!(production
            .execute(
                Operation::Probe {
                    name: "sleep".into()
                },
                lease(),
                Control::default(),
                None
            )
            .await
            .is_err());
        let production_failure = last_job(&production);
        assert_eq!(production_failure["nativeStarted"], false);
        assert_eq!(production_failure["exit"]["reaped"], true);
        add(
            &mut cases,
            "production_build_rejects_conformance_operations",
            production_failure,
        );
        recovery(
            &production,
            &statement,
            &mut cases,
            "production_build_genuine_recovery",
            &old_production_key,
        )
        .await;
        production.shutdown();
        let native = Arc::new(
            Supervisor::start(&worker(), Limits::default())
                .expect("Linux enforcement/native backend required"),
        );
        let proof = genuine(&native, &statement).await;
        if let Some(out) = std::env::var_os("GEFI_NATIVE_RESOURCE_EVIDENCE_DIR") {
            let out = PathBuf::from(out);
            std::fs::create_dir_all(&out).unwrap();
            std::fs::write(
                out.join("proof.bin"),
                STANDARD.decode(proof["bytes"].as_str().unwrap()).unwrap(),
            )
            .unwrap();
            std::fs::write(
                out.join("statement.bin"),
                canonical_statement_bytes(&statement).unwrap(),
            )
            .unwrap();
        }
        add(
            &mut cases,
            "genuine_native_positive_under_enforced_limits",
            json!({"key":native.key().unwrap(),"descriptor":native.descriptor(),"proof":proof}),
        );
        let mut altered = STANDARD.decode(proof["bytes"].as_str().unwrap()).unwrap();
        altered[0] ^= 1;
        let result = native
            .execute(
                Operation::Verify {
                    statement: statement.clone(),
                    proof: json!({"encoding":"base64","bytes":STANDARD.encode(altered)}),
                },
                lease(),
                Control::default(),
                None,
            )
            .await
            .unwrap();
        assert_eq!(result, json!({"verified":false}));
        add(&mut cases, "mutated_proof_native_rejection", result);

        for (name, probe, milliseconds, expected_error, exit_code) in [
            (
                "actual_deadline_kills_worker",
                "sleep",
                40,
                Fault::Deadline,
                None,
            ),
            (
                "address_space_exhaustion_enomem",
                "memory",
                3000,
                Fault::Backend,
                Some(73),
            ),
            (
                "oversized_child_response_fails_closed",
                "oversized_frame",
                3000,
                Fault::Internal,
                None,
            ),
            (
                "wrong_response_identity_fails_closed",
                "wrong_response_id",
                3000,
                Fault::Internal,
                None,
            ),
        ] {
            let old = native.key().unwrap();
            let result = native
                .execute(
                    Operation::Probe { name: probe.into() },
                    Instant::now() + Duration::from_millis(milliseconds),
                    Control::default(),
                    None,
                )
                .await;
            assert_eq!(result, Err(expected_error));
            let event = last_job(&native);
            assert_eq!(event["exit"]["reaped"], true);
            assert_eq!(event["nativeStarted"], false);
            if probe == "oversized_frame" {
                // The invalid length prefix is consumed, its declared payload
                // is not. Count actual bytes even though the job fails.
                let id = event["jobId"].clone();
                assert_eq!(
                    event["ipcMeasurement"]["workerToSupervisorBytes"],
                    frame_bytes(json!({"kind":"probe_started","id":id})) + 4
                );
                assert_eq!(
                    event["ipcMeasurement"]["supervisorToWorkerBytes"],
                    frame_bytes(
                        json!({"id":id,"operation":Operation::Probe { name: probe.into() }})
                    )
                );
            }
            if let Some(code) = exit_code {
                assert_eq!(event["exit"]["exitCode"], code);
            } else {
                assert_eq!(event["exit"]["signal"], libc::SIGKILL);
            }
            add(&mut cases, name, event);
            recovery(
                &native,
                &statement,
                &mut cases,
                &format!("genuine_recovery_after_{probe}"),
                &old,
            )
            .await;
        }
        for name in ["cpu", "cpu_ignore_soft"] {
            let cpu = Supervisor::start(
                &worker(),
                Limits {
                    lifetime_cpu_seconds: 1,
                    ..Limits::default()
                },
            )
            .unwrap();
            let old = cpu.key().unwrap();
            let result = cpu
                .execute(
                    Operation::Probe { name: name.into() },
                    Instant::now() + Duration::from_secs(5),
                    Control::default(),
                    None,
                )
                .await;
            assert_eq!(result, Err(Fault::Backend));
            let event = last_job(&cpu);
            assert_eq!(event["exit"]["reaped"], true);
            let signal = event["exit"]["signal"].as_i64().unwrap();
            assert!(signal == libc::SIGXCPU as i64 || signal == libc::SIGKILL as i64);
            if name == "cpu_ignore_soft" {
                assert_eq!(signal, libc::SIGKILL as i64);
            }
            assert!(
                event["exit"]["userCpuSeconds"].as_f64().unwrap()
                    + event["exit"]["systemCpuSeconds"].as_f64().unwrap()
                    >= 0.8
            );
            add(&mut cases, &format!("enforced_{name}_limit"), event);
            recovery(
                &cpu,
                &statement,
                &mut cases,
                &format!("genuine_recovery_after_{name}"),
                &old,
            )
            .await;
            cpu.shutdown();
        }
        for (name, reason, probe) in [
            ("caller_task_cancellation", Cancellation::Caller, "sleep"),
            ("lease_loss_cancellation", Cancellation::LeaseLost, "sleep"),
            (
                "descendant_group_cleanup",
                Cancellation::Caller,
                "descendant",
            ),
        ] {
            let old = native.key().unwrap();
            let controller = Control::default();
            let task_control = controller.clone();
            let worker_native = native.clone();
            let task = tokio::spawn(async move {
                worker_native
                    .execute(
                        Operation::Probe { name: probe.into() },
                        lease(),
                        task_control,
                        None,
                    )
                    .await
            });
            let activity = wait_activity(
                &native,
                if probe == "descendant" {
                    "descendantPid"
                } else {
                    "event"
                },
            )
            .await;
            let rejected = native
                .execute(
                    Operation::Prove {
                        statement: statement.clone(),
                    },
                    lease(),
                    Control::default(),
                    None,
                )
                .await;
            assert_eq!(rejected, Err(Fault::Backend));
            add(
                &mut cases,
                &format!("zero_queue_admission_during_{name}"),
                json!({"rejected":true,"activePid":activity["pid"],"queuedJobs":0}),
            );
            if reason == Cancellation::Caller && probe == "sleep" {
                task.abort();
                let _ = task.await;
            } else {
                controller.cancel(reason);
                assert_eq!(task.await.unwrap(), Err(Fault::Backend));
            }
            wait_rotation(&native, &old).await;
            let event = last_job(&native);
            assert_eq!(event["exit"]["reaped"], true);
            assert_eq!(event["cancellation"], json!(reason));
            if probe == "descendant" {
                let pid = activity["descendantPid"].as_i64().unwrap();
                assert!(event["exit"]["descendantsReaped"]
                    .as_array()
                    .unwrap()
                    .contains(&json!(pid)));
                assert!(
                    !Path::new(&format!("/proc/{pid}")).exists(),
                    "descendant remains or is zombie"
                );
            }
            add(&mut cases, name, event);
            recovery(
                &native,
                &statement,
                &mut cases,
                &format!("genuine_recovery_after_{name}"),
                &old,
            )
            .await;
        }
        let all_observations = native.observations();
        native.shutdown();
        assert!(native.key().is_err());
        add(
            &mut cases,
            "explicit_shutdown_reaps_resident_worker",
            json!({"keyUnavailable":true}),
        );

        for mode in ["lease", "deadline", "client_cancel"] {
            let fixture = HttpFixture::new().await;
            let old = fixture.native.key().unwrap();
            let request = fixture
                .prepare(if mode == "deadline" { 400 } else { 3000 })
                .await;
            let task = fixture.verify_task(&request);
            wait_activity(&fixture.native, "nativeFinished").await;
            if mode == "lease" {
                fixture.authority.lock().unwrap().active_key = None;
            }
            if mode == "client_cancel" {
                task.abort();
                let _ = task.await;
            } else {
                let (status, result) = task.await.unwrap();
                assert_eq!(status, 503, "{result}");
                assert_eq!(
                    result["code"],
                    if mode == "lease" {
                        "key_context_unavailable"
                    } else {
                        "deadline_exceeded"
                    }
                );
                assert!(genuine::validate("Error", &result));
            }
            wait_rotation(&fixture.native, &old).await;
            let event = last_job(&fixture.native);
            assert_eq!(event["nativeStarted"], true);
            assert_eq!(event["nativeFinished"], true);
            assert_eq!(event["lastEvent"]["nativeVerified"], true);
            assert_eq!(event["exit"]["reaped"], true);
            let expected = match mode {
                "lease" => Cancellation::LeaseLost,
                "deadline" => Cancellation::Deadline,
                _ => Cancellation::Caller,
            };
            assert_eq!(event["cancellation"], json!(expected));
            add(
                &mut cases,
                &format!("actual_http_{mode}_after_native_verification"),
                event,
            );
            fixture
                .recovered_http(
                    &mut cases,
                    &format!("actual_http_genuine_recovery_after_{mode}"),
                    &old,
                    &request,
                )
                .await;
            fixture.native.shutdown();
        }
        parent_death(&mut cases).await;
        let out = std::env::var_os("GEFI_NATIVE_RESOURCE_EVIDENCE_DIR").map(PathBuf::from);
        if let Some(out) = out {
            std::fs::create_dir_all(&out).unwrap();
            let bytes = STANDARD.decode(proof["bytes"].as_str().unwrap()).unwrap();
            std::fs::write(out.join("proof.bin"), &bytes).unwrap();
            std::fs::write(
                out.join("statement.bin"),
                canonical_statement_bytes(&statement).unwrap(),
            )
            .unwrap();
            let tool = |name: &str| {
                String::from_utf8(
                    std::process::Command::new(name)
                        .arg("--version")
                        .output()
                        .unwrap()
                        .stdout,
                )
                .unwrap()
                .trim()
                .to_string()
            };
            let report = json!({"sourceRevision":source(),"upstreamRevision":"1a8192fb1552ae4e124ef305841e81f540079d43",
                "relation":"fzknum-1.0.0","verificationScope":"numeric_statement_only","applicationBinding":"not_proven",
                "runtime":{"kernel":std::fs::read_to_string("/proc/sys/kernel/osrelease").unwrap().trim(),"arch":std::env::consts::ARCH,
                    "rustc":tool("rustc"),"cargo":tool("cargo"),"wallSeconds":started.elapsed().as_secs_f64()},
                "workerSha256":native.descriptor()["workerBinarySha256"],"profile":native.descriptor(),"cases":cases,
                "observations":all_observations,"skipped":0,"actualProofSha256":hash(&bytes),
                "limitations":["Public numeric relation only; no private Packet/key codec or production acceptance.",
                    "Trusted native worker; RLIMIT_AS is per-process virtual memory, not aggregate RSS or filesystem/network sandbox.",
                    "CPU soft/hard limits are cumulative per resident worker/key context. Worker replacement rotates keys.",
                    "Resource probes execute explicit real kernel fault schedules, not claims of natural FZKML OOM.",
                    "HTTP broker is an independent authenticated synthetic fixture, not PostgreSQL acceptance."]});
            std::fs::write(
                out.join("report.json"),
                serde_json::to_vec_pretty(&report).unwrap(),
            )
            .unwrap();
        }
        println!(
            "LINUX_NATIVE_RESOURCE_GATE passed cases={} skipped=0",
            cases.len()
        );
    }

    struct ServiceChild(std::process::Child);
    impl Drop for ServiceChild {
        fn drop(&mut self) {
            let _ = self.0.kill();
            let _ = self.0.wait();
        }
    }
    async fn parent_death(cases: &mut Vec<Value>) {
        // Exercise the real production executable, env-selected process profile
        // and full root router, rather than an HTTP-only helper or fake parent.
        let mut request = template();
        let authority = Arc::new(Mutex::new(TrustedAdmission {
            request_id: request["requestId"].as_str().unwrap().into(),
            expected: request["expected"].clone(),
            active_key: None,
            admission_expires_at: (Utc::now() + ChronoDuration::minutes(3))
                .to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
        }));
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let broker_url = format!("http://{}/", listener.local_addr().unwrap());
        let app = Router::new()
            .route("/internal/verifier/admissions/:id", get(admission))
            .with_state(authority.clone());
        let broker = tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        let reserved = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let address = reserved.local_addr().unwrap();
        drop(reserved);
        let production = PathBuf::from(std::env::var_os("GEFI_PRODUCTION_WORKER").unwrap());
        let mut parent = ServiceChild(
            std::process::Command::new(production)
                .env_clear()
                .env("GEFI_GENUINE_VERIFIER_MODE", "research_linux_process")
                .env("ZK_VERIFIER_BIND", address.to_string())
                .env("GEFI_VERIFIER_SERVICE_TOKEN", SERVICE_TOKEN)
                .env("GEFI_VERIFIER_BROKER_TOKEN", BROKER_TOKEN)
                .env("GEFI_VERIFIER_BROKER_URL", broker_url)
                .env("GEFI_VERIFIER_SOURCE_REVISION", source())
                .stdin(std::process::Stdio::null())
                .stdout(std::process::Stdio::null())
                .spawn()
                .unwrap(),
        );
        let client = reqwest::Client::new();
        let base = format!("http://{address}");
        let end = Instant::now() + Duration::from_secs(12);
        loop {
            if let Ok(response) = client.get(format!("{base}/health")).send().await {
                if response.status().is_success() {
                    break;
                }
            }
            assert!(
                parent.0.try_wait().unwrap().is_none(),
                "production service failed startup"
            );
            assert!(Instant::now() < end, "production service never became live");
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        let response = client
            .get(format!("{base}/v2/key-context"))
            .bearer_auth(SERVICE_TOKEN)
            .send()
            .await
            .unwrap();
        assert_eq!(response.status().as_u16(), 200);
        let key: Value = serde_json::from_slice(&response.bytes().await.unwrap()).unwrap();
        assert!(genuine::validate("Key", &key));
        let response = client
            .post(format!("{base}/v2/prove/numeric-statement"))
            .bearer_auth(SERVICE_TOKEN)
            .header("content-type", "application/json")
            .body(request["statement"].to_string())
            .send()
            .await
            .unwrap();
        assert_eq!(response.status().as_u16(), 200);
        let proof: Value = serde_json::from_slice(&response.bytes().await.unwrap()).unwrap();
        assert!(genuine::validate("Proof", &proof));
        request["proof"] = proof;
        request["expected"]["key"] = key.clone();
        request["expected"]["proofArtifact"]["sha256"] = json!(hash(
            &STANDARD
                .decode(request["proof"]["bytes"].as_str().unwrap())
                .unwrap()
        ));
        request["deadlineAt"] = json!((Utc::now() + ChronoDuration::seconds(3))
            .to_rfc3339_opts(chrono::SecondsFormat::Millis, true));
        assert!(genuine::validate("Request", &request));
        {
            let mut record = authority.lock().unwrap();
            record.expected = request["expected"].clone();
            record.active_key = Some(key);
        }
        let response = client
            .post(format!("{base}{}", genuine::PATH))
            .bearer_auth(SERVICE_TOKEN)
            .header("content-type", "application/json")
            .body(request.to_string())
            .send()
            .await
            .unwrap();
        assert_eq!(response.status().as_u16(), 200);
        let result: Value = serde_json::from_slice(&response.bytes().await.unwrap()).unwrap();
        assert!(genuine::validate("Result", &result));
        assert_eq!(result["verified"], true);
        assert_eq!(result["verifierSourceRevision"], source());
        assert_eq!(result["verificationScope"], "numeric_statement_only");
        assert_eq!(result["applicationBinding"], "not_proven");
        let v1=client.post(format!("{base}/v1/verify/client-update")).header("content-type","application/json")
            .body(json!({"schemaVersion":gefi_service_contracts::VERSION,"publicInputsHash":"a".repeat(64),"proofUri":"r2://public-fixture/proof"}).to_string()).send().await.unwrap();
        assert_eq!(v1.status().as_u16(), 503);
        let mut children = std::collections::BTreeSet::new();
        for entry in std::fs::read_dir(format!("/proc/{}/task", parent.0.id()))
            .unwrap()
            .flatten()
        {
            let text = std::fs::read_to_string(entry.path().join("children")).unwrap_or_default();
            for pid in text.split_whitespace() {
                children.insert(pid.parse::<libc::pid_t>().unwrap());
            }
        }
        assert_eq!(
            children.len(),
            1,
            "production service must own exactly one native worker"
        );
        let pid = *children.first().unwrap();
        let limits = std::fs::read_to_string(format!("/proc/{pid}/limits")).unwrap();
        add(
            cases,
            "actual_production_service_http_numeric_positive",
            json!({"servicePid":parent.0.id(),"workerPid":pid,
            "configuredMode":"research_linux_process","result":result,"v1Status":503,"actualProcLimits":limits}),
        );
        // Keep the worker's input pipe open independently. Otherwise parent
        // death can deliver stdin EOF before PDEATHSIG and the worker may exit
        // cleanly, which proves cleanup but does not isolate the signal check.
        let input_pipe = std::fs::read_link(format!("/proc/{pid}/fd/0")).unwrap();
        let writer = std::fs::read_dir(format!("/proc/{}/fd", parent.0.id()))
            .unwrap()
            .flatten()
            .find(|entry| std::fs::read_link(entry.path()).ok().as_ref() == Some(&input_pipe))
            .expect("the production service owns the worker input writer");
        let _held_worker_input = std::fs::OpenOptions::new()
            .write(true)
            .open(writer.path())
            .unwrap();
        parent.0.kill().unwrap();
        let status = parent.0.wait().unwrap();
        assert!(!status.success());
        let end = Instant::now() + Duration::from_secs(3);
        let mut status = 0;
        loop {
            let found = unsafe { libc::waitpid(pid, &mut status, libc::WNOHANG) };
            if found == pid {
                break;
            }
            if Instant::now() >= end {
                unsafe {
                    libc::kill(-pid, libc::SIGKILL);
                    libc::waitpid(pid, &mut status, 0);
                }
                panic!("parent-death enforcement failed");
            }
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
        assert!(libc::WIFSIGNALED(status));
        assert_eq!(libc::WTERMSIG(status), libc::SIGKILL);
        broker.abort();
        add(
            cases,
            "actual_parent_sigkill_terminates_and_reaps_worker",
            json!({"pid":pid,"signal":libc::SIGKILL,"reaped":true,"actualProductionService":true,"stdinEofPrevented":true}),
        );
    }
}
