//! Narrow client for Session01 PR335's authenticated worker commands. This does
//! not authorize a job, create a ledger, or accept worker-supplied stop flags.
use crate::native_process::{Cancellation, Control, Limits, Operation, Supervisor};
use base64::{engine::general_purpose::STANDARD, Engine};
use chrono::{DateTime, Utc};
use serde::Serialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    sync::Arc,
    time::{Duration, Instant},
};
use tokio::sync::Semaphore;

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
pub struct ExecutionIdentity {
    pub tenant_id: String,
    pub project_id: String,
    pub job_id: String,
    pub attempt_id: String,
    pub worker_subject: String,
    pub fence: u64,
}

#[derive(Debug)]
pub struct WorkerError(pub String);
impl std::fmt::Display for WorkerError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}
impl std::error::Error for WorkerError {}

pub struct WorkerClient {
    client: reqwest::Client,
    endpoint: reqwest::Url,
    token: String,
    tenant: String,
    project: String,
    job: String,
    subject: String,
    registered: std::sync::Mutex<Option<ExecutionIdentity>>,
    #[cfg(feature = "resource-conformance")]
    genuine_work_fixture: bool,
}
struct StopOnDrop(Arc<Supervisor>);
impl Drop for StopOnDrop {
    fn drop(&mut self) {
        self.0.shutdown();
    }
}
fn id(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 128
        && s.bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-')
}
/// Supported host profile: one dedicated resident key plus at most one recovery
/// context per attempt. Allocate a conservative static share of the approved CPU
/// ceiling, not a second mutable accounting ledger. Linux hard CPU granularity
/// and the supervisor's minimum address/setup bounds can make a job unsupported.
pub fn limits_for_claim(snapshot: &Value) -> Result<Limits, WorkerError> {
    let spec = &snapshot["spec"];
    let error = || WorkerError("unsupported_native_job_resource_profile".into());
    let cpu = spec["ceilings"]["cpuSeconds"]
        .as_f64()
        .filter(|n| n.is_finite() && *n > 0.)
        .ok_or_else(error)?;
    let attempts = spec["maxAttempts"]
        .as_u64()
        .filter(|n| (1..=10).contains(n))
        .ok_or_else(error)?;
    let hard = (cpu / (2. * attempts as f64)).floor().min(11.);
    if hard < 2. {
        return Err(error());
    }
    let memory = spec["ceilings"]["memoryBytes"].as_u64().ok_or_else(error)?;
    let wall = spec["ceilings"]["wallSeconds"]
        .as_f64()
        .filter(|n| n.is_finite() && *n > 0. && *n <= 86400.)
        .ok_or_else(error)?;
    let duration =
        chrono::Duration::from_std(Duration::try_from_secs_f64(wall).map_err(|_| error())?)
            .map_err(|_| error())?;
    let started = snapshot["startedAt"]
        .as_str()
        .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
        .ok_or_else(error)?;
    let remaining = (started.with_timezone(&Utc) + duration - Utc::now())
        .to_std()
        .map_err(|_| error())?;
    let milliseconds = remaining.as_millis().min(10000) as u64;
    let limits = Limits {
        address_space_bytes: memory.min(512 * 1024 * 1024) / 4096 * 4096,
        lifetime_cpu_seconds: hard as u64 - 1,
        setup_wall_ms: milliseconds,
        job_wall_ms: milliseconds,
    };
    limits.validate().map_err(|_| error())?;
    Ok(limits)
}
impl WorkerClient {
    /// All configuration comes from the trusted host, not a job/proof body.
    pub fn new(
        origin: &str,
        token: String,
        tenant: String,
        project: String,
        job: String,
        subject: String,
    ) -> Result<Self, WorkerError> {
        let mut endpoint =
            reqwest::Url::parse(origin).map_err(|_| WorkerError("invalid_worker_origin".into()))?;
        let loopback = endpoint
            .host_str()
            .is_some_and(|h| h == "127.0.0.1" || h == "localhost" || h == "[::1]");
        if !(endpoint.scheme() == "https" || (endpoint.scheme() == "http" && loopback))
            || !endpoint.username().is_empty()
            || endpoint.password().is_some()
            || endpoint.query().is_some()
            || endpoint.fragment().is_some()
            || endpoint.path() != "/"
            || ![&tenant, &project, &job].into_iter().all(|s| id(s))
            || token.len() != 64
            || !token
                .bytes()
                .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
            || !subject.strip_prefix("github|").is_some_and(|s| {
                !s.is_empty() && !s.starts_with('0') && s.bytes().all(|c| c.is_ascii_digit())
            })
        {
            return Err(WorkerError("invalid_worker_configuration".into()));
        }
        endpoint.set_path(&format!("/internal/v1/jobs/{project}/{job}"));
        let client = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(2))
            .build()
            .map_err(|_| WorkerError("worker_client_unavailable".into()))?;
        Ok(Self {
            client,
            endpoint,
            token,
            tenant,
            project,
            job,
            subject,
            registered: std::sync::Mutex::new(None),
            #[cfg(feature = "resource-conformance")]
            genuine_work_fixture: false,
        })
    }
    pub async fn command(&self, value: Value) -> Result<Value, WorkerError> {
        let bytes = self.send(value).await?;
        serde_json::from_slice(&bytes).map_err(|_| WorkerError("invalid_worker_response".into()))
    }
    async fn send(&self, value: Value) -> Result<Vec<u8>, WorkerError> {
        let mut response = self
            .client
            .post(self.endpoint.clone())
            .bearer_auth(&self.token)
            .header("content-type", "application/json")
            .body(
                serde_json::to_vec(&value)
                    .map_err(|_| WorkerError("invalid_worker_command".into()))?,
            )
            .send()
            .await
            .map_err(|_| WorkerError("worker_authority_unavailable".into()))?;
        let status = response.status();
        let mut bytes = Vec::new();
        while let Some(chunk) = response
            .chunk()
            .await
            .map_err(|_| WorkerError("worker_response_unavailable".into()))?
        {
            if bytes.len() + chunk.len() > 65536 {
                return Err(WorkerError("worker_response_too_large".into()));
            }
            bytes.extend_from_slice(&chunk);
        }
        if !status.is_success() {
            let code = serde_json::from_slice::<Value>(&bytes)
                .ok()
                .and_then(|v| v["error"].as_str().map(str::to_owned))
                .filter(|s| s.len() <= 80 && s.bytes().all(|b| b.is_ascii_lowercase() || b == b'_'))
                .unwrap_or_else(|| "worker_authority_rejected".into());
            return Err(WorkerError(code));
        }
        Ok(bytes)
    }
    pub async fn claim(&self, attempt: &str) -> Result<(ExecutionIdentity, Value), WorkerError> {
        if self.registered.lock().unwrap().is_some() {
            return Err(WorkerError("worker_client_already_claimed".into()));
        }
        if !id(attempt) {
            return Err(WorkerError("invalid_attempt".into()));
        }
        let snapshot = self
            .command(json!({"command":"claim","attemptId":attempt}))
            .await?;
        let fence = snapshot["fence"]
            .as_u64()
            .filter(|f| *f > 0)
            .ok_or_else(|| WorkerError("invalid_claim_fence".into()))?;
        let identity = ExecutionIdentity {
            tenant_id: self.tenant.clone(),
            project_id: self.project.clone(),
            job_id: self.job.clone(),
            attempt_id: attempt.into(),
            worker_subject: self.subject.clone(),
            fence,
        };
        self.check(&identity, &snapshot)?;
        *self.registered.lock().unwrap() = Some(identity.clone());
        Ok((identity, snapshot))
    }
    /// Host-only bounded schedule, absent from the normal client build.
    #[cfg(feature = "resource-conformance")]
    pub fn enable_genuine_work_fixture(&mut self) {
        self.genuine_work_fixture = true;
    }
    fn check(&self, identity: &ExecutionIdentity, snapshot: &Value) -> Result<(), WorkerError> {
        if self
            .registered
            .lock()
            .unwrap()
            .as_ref()
            .is_some_and(|registered| registered != identity)
        {
            return Err(WorkerError("worker_execution_binding_mismatch".into()));
        }
        if identity.tenant_id != self.tenant
            || identity.project_id != self.project
            || identity.job_id != self.job
            || identity.worker_subject != self.subject
            || snapshot["spec"]["id"] != self.job
            || snapshot["spec"]["scope"]["tenantId"] != self.tenant
            || snapshot["spec"]["scope"]["projectId"] != self.project
            || snapshot["fence"] != identity.fence
            || snapshot["leaseUntil"]
                .as_str()
                .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
                .is_none()
        {
            return Err(WorkerError("worker_execution_binding_mismatch".into()));
        }
        Ok(())
    }
    pub async fn heartbeat(&self, identity: &ExecutionIdentity) -> Result<Value, WorkerError> {
        self.require_registered(identity)?;
        let value = self
            .command(json!({"command":"heartbeat","fence":identity.fence}))
            .await?;
        self.check(identity, &value)?;
        Ok(value)
    }
    pub async fn artifact(
        &self,
        identity: &ExecutionIdentity,
        receipt: &str,
        digest: &str,
    ) -> Result<Vec<u8>, WorkerError> {
        self.require_registered(identity)?;
        if !id(receipt) {
            return Err(WorkerError("invalid_receipt".into()));
        }
        let bytes = self
            .send(json!({"command":"read_artifact","fence":identity.fence,"receiptId":receipt}))
            .await?;
        if bytes.len() != 128 || hex::encode(Sha256::digest(&bytes)) != digest {
            return Err(WorkerError("admitted_proof_bytes_mismatch".into()));
        }
        Ok(bytes)
    }
    fn require_registered(&self, identity: &ExecutionIdentity) -> Result<(), WorkerError> {
        if self.registered.lock().unwrap().as_ref() != Some(identity) {
            return Err(WorkerError("worker_execution_binding_mismatch".into()));
        }
        Ok(())
    }
    /// The caller supplies independently authorized statement/key policy. Receipt
    /// bytes come only through the authenticated active-attempt owner resolver.
    pub async fn verify_admitted(
        &self,
        supervisor: Arc<Supervisor>,
        identity: ExecutionIdentity,
        receipt: &str,
        digest: &str,
        approved_key: Value,
        statement: Value,
    ) -> Result<Value, WorkerError> {
        let _stop = StopOnDrop(supervisor.clone());
        let heartbeat = self.heartbeat(&identity).await?;
        let policy_limits = limits_for_claim(&heartbeat)?;
        let actual = supervisor.descriptor();
        let configured: Limits = serde_json::from_value(actual["limits"].clone())
            .map_err(|_| WorkerError("native_limits_unavailable".into()))?;
        if configured.address_space_bytes > policy_limits.address_space_bytes
            || configured.lifetime_cpu_seconds > policy_limits.lifetime_cpu_seconds
        {
            return Err(WorkerError("native_limits_exceed_approved_job".into()));
        }
        if supervisor
            .key()
            .map_err(|_| WorkerError("native_key_unavailable".into()))?
            != approved_key
        {
            return Err(WorkerError("old_key_context_rejected".into()));
        }
        let proof = self.artifact(&identity, receipt, digest).await?;
        let lease = heartbeat["leaseUntil"]
            .as_str()
            .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
            .ok_or_else(|| WorkerError("invalid_lease_deadline".into()))?;
        let remaining = (lease.with_timezone(&Utc) - Utc::now())
            .to_std()
            .map_err(|_| WorkerError("expired_worker_lease".into()))?;
        let mut lease_end = tokio::time::Instant::now() + remaining;
        let wall = heartbeat["spec"]["ceilings"]["wallSeconds"]
            .as_f64()
            .filter(|s| s.is_finite() && *s > 0. && *s <= 86400.)
            .ok_or_else(|| WorkerError("invalid_job_wall_bound".into()))?;
        let started = heartbeat["startedAt"]
            .as_str()
            .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
            .ok_or_else(|| WorkerError("invalid_job_start".into()))?;
        let wall_duration = chrono::Duration::from_std(
            Duration::try_from_secs_f64(wall)
                .map_err(|_| WorkerError("invalid_job_wall_bound".into()))?,
        )
        .map_err(|_| WorkerError("invalid_job_wall_bound".into()))?;
        let wall_remaining = (started.with_timezone(&Utc) + wall_duration - Utc::now())
            .to_std()
            .map_err(|_| WorkerError("job_wall_expired".into()))?;
        let control = Control::default();
        let _cancel = control.guard();
        let permit = Arc::new(Semaphore::new(1))
            .acquire_owned()
            .await
            .map_err(|_| WorkerError("native_capacity_unavailable".into()))?;
        let proof = json!({"encoding":"base64","bytes":STANDARD.encode(proof)});
        #[cfg(feature = "resource-conformance")]
        let operation = if self.genuine_work_fixture {
            Operation::RepeatGenuine {
                statement,
                proof,
                iterations: 512,
            }
        } else {
            Operation::Verify { statement, proof }
        };
        #[cfg(not(feature = "resource-conformance"))]
        let operation = Operation::Verify { statement, proof };
        let execution = supervisor.execute(
            operation,
            Instant::now() + wall_remaining,
            control.clone(),
            Some(permit),
        );
        tokio::pin!(execution);
        let mut authority_error = None;
        let result = loop {
            tokio::select! {
                result=&mut execution=>break result,
                _=tokio::time::sleep(Duration::from_millis(50)),if authority_error.is_none()=>{
                    match tokio::time::timeout_at(lease_end,self.heartbeat(&identity)).await {
                        Ok(Ok(snapshot))=>{
                            let renewed=snapshot["leaseUntil"].as_str().and_then(|s|DateTime::parse_from_rfc3339(s).ok()).and_then(|d|(d.with_timezone(&Utc)-Utc::now()).to_std().ok());
                            if let Some(duration)=renewed{lease_end=tokio::time::Instant::now()+duration;}else{authority_error=Some("expired_worker_lease".into());control.cancel(Cancellation::LeaseLost);}
                        }
                        Ok(Err(error))=>{control.cancel(if error.0=="cancellation_requested"{Cancellation::OwnerCanceled}else{Cancellation::LeaseLost});authority_error=Some(error.0);}
                        Err(_)=>{authority_error=Some("expired_worker_lease".into());control.cancel(Cancellation::LeaseLost);}
                    }
                }
            }
        };
        // No owner acknowledgement here: only the independently trusted host
        // observer can supply executionStopped after actual shutdown/reaping.
        supervisor.shutdown();
        if authority_error.is_none() {
            if let Err(error) = self.heartbeat(&identity).await {
                authority_error = Some(error.0);
            }
        }
        let observations = supervisor.observations();
        let stopped = observations
            .iter()
            .find(|v| v["event"] == "supervisor_shutdown")
            .is_some_and(|v| v["exit"]["cleanupComplete"] == true && v["exit"]["reaped"] == true)
            && observations
                .iter()
                .filter(|v| !v["exit"].is_null())
                .all(|v| v["exit"]["cleanupComplete"] == true && v["exit"]["reaped"] == true);
        let observed = result.ok();
        let admitted = if authority_error.is_none() {
            observed.clone()
        } else {
            None
        };
        Ok(
            json!({"execution":identity,"numericResult":admitted,"observedNumericResult":observed,"authorityFailure":authority_error,
            "executionStoppedObserved":stopped,"observations":observations,
            "measurements":{"perJobCpuSeconds":Value::Null,"costMicros":Value::Null},
            "verificationScope":"numeric_statement_only","applicationBinding":"not_proven"}),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn binding_drift_and_reclaim_reject_before_authority_io() {
        let client = WorkerClient::new(
            "https://example.invalid/",
            "a".repeat(64),
            "tenant".into(),
            "project".into(),
            "job".into(),
            "github|1072".into(),
        )
        .unwrap();
        let identity = ExecutionIdentity {
            tenant_id: "tenant".into(),
            project_id: "project".into(),
            job_id: "job".into(),
            attempt_id: "attempt-a".into(),
            worker_subject: "github|1072".into(),
            fence: 1,
        };
        assert_eq!(
            client.heartbeat(&identity).await.unwrap_err().0,
            "worker_execution_binding_mismatch"
        );
        *client.registered.lock().unwrap() = Some(identity.clone());
        let mut changed = identity;
        changed.attempt_id = "attempt-b".into();
        assert_eq!(
            client.heartbeat(&changed).await.unwrap_err().0,
            "worker_execution_binding_mismatch"
        );
        assert_eq!(
            client.claim("attempt-b").await.unwrap_err().0,
            "worker_client_already_claimed"
        );
    }
    #[test]
    fn approved_fractional_budgets_do_not_expand_to_default_limits() {
        let mut snapshot = json!({"spec":{"ceilings":{"cpuSeconds":60.5,"memoryBytes":134217729,"wallSeconds":0.8},"maxAttempts":4},"startedAt":Utc::now().to_rfc3339()});
        let limits = limits_for_claim(&snapshot).unwrap();
        assert!(limits.address_space_bytes <= 134217729);
        assert!((limits.lifetime_cpu_seconds + 1) * 2 * 4 <= 60);
        assert!(limits.job_wall_ms <= 800 && limits.setup_wall_ms <= 800);
        snapshot["spec"]["ceilings"]["cpuSeconds"] = json!(0.1);
        assert!(limits_for_claim(&snapshot).is_err());
        snapshot["spec"]["ceilings"]["cpuSeconds"] = json!(60);
        snapshot["spec"]["ceilings"]["memoryBytes"] = json!(1024);
        assert!(limits_for_claim(&snapshot).is_err());
    }
}
