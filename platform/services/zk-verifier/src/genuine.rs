//! Adapter for the agreed gefi.verifier.v2 contract. Native proof truth is not
//! authenticated contribution acceptance, privacy, or accepted application state.
use crate::native_process::{self, Cancellation, Control, Operation, Supervisor};
use async_trait::async_trait;
use axum::{
    extract::{rejection::JsonRejection, DefaultBodyLimit, State},
    http::{HeaderMap, StatusCode},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use base64::{engine::general_purpose::STANDARD, Engine};
use chrono::{DateTime, Utc};
use fzkml_core::{evaluate, proof::ResearchSession, Batch};
use gefi_service_contracts::{canonical_statement_bytes, canonical_statement_digest};
use rand::{rngs::SysRng, TryRng};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    sync::{
        atomic::{AtomicUsize, Ordering},
        Arc, Mutex, OnceLock,
    },
    time::Duration,
};
use subtle::ConstantTimeEq;
use tokio::sync::Semaphore;

pub const VERSION: &str = "gefi.verifier.v2";
pub const MAX_BODY: usize = 16 * 1024;
pub const PATH: &str = "/v2/verify/numeric-statement";
const V2: &str = include_str!("../../../contracts/v2/verifier.schema.json");
const V1: &str = include_str!("../../../contracts/v1/service.schema.json");
static SCHEMAS: OnceLock<HashMap<&'static str, jsonschema::Validator>> = OnceLock::new();

pub fn validate(name: &str, value: &Value) -> bool {
    SCHEMAS
        .get_or_init(|| {
            let root: Value = serde_json::from_str(V2).expect("shared schema JSON");
            let v1: Value = serde_json::from_str(V1).expect("shared schema JSON");
            [
                ("Request", "#/$defs/Request"),
                ("Result", "#/$defs/Result"),
                ("Error", "#/$defs/Error"),
                ("Key", "#/$defs/Request/properties/expected/properties/key"),
                ("Proof", "#/$defs/Request/properties/proof"),
            ]
            .into_iter()
            .map(|(name, pointer)| {
                let mut schema = root.clone();
                schema["$ref"] = json!(pointer);
                let validator = jsonschema::options()
                    .should_validate_formats(true)
                    .with_resource(
                        "https://gefi.io/contracts/v1/service.schema.json",
                        jsonschema::Resource::from_contents(v1.clone()).expect("v1 resource"),
                    )
                    // jsonschema 0.29 resolves this nested draft-07 $ref
                    // against its synthetic root URI. Register only the same
                    // bundled v1 resource; no network retrieval is enabled.
                    .with_resource(
                        "json-schema:///v1/service.schema.json",
                        jsonschema::Resource::from_contents(v1.clone()).expect("v1 resource"),
                    )
                    .build(&schema)
                    .expect("agreed v2 schema");
                (name, validator)
            })
            .collect()
        })
        .get(name)
        .is_some_and(|schema| schema.is_valid(value))
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Fault {
    Validation,
    Unauthorized,
    Context,
    Artifact,
    Statement,
    Key,
    Backend,
    KeyUnavailable,
    Unsupported,
    Deadline,
    Internal,
}
impl Fault {
    pub fn code(self) -> &'static str {
        match self {
            Self::Validation => "validation_failed",
            Self::Unauthorized => "unauthorized",
            Self::Context => "context_mismatch",
            Self::Artifact => "artifact_mismatch",
            Self::Statement => "statement_mismatch",
            Self::Key => "key_mismatch",
            Self::Backend => "backend_unavailable",
            Self::KeyUnavailable => "key_context_unavailable",
            Self::Unsupported => "unsupported_relation",
            Self::Deadline => "deadline_exceeded",
            Self::Internal => "internal_error",
        }
    }
    fn blocked(self) -> bool {
        matches!(
            self,
            Self::Backend
                | Self::KeyUnavailable
                | Self::Unsupported
                | Self::Deadline
                | Self::Internal
        )
    }
    fn response(self, request_id: Option<&str>) -> Response {
        let value = json!({"schemaVersion":VERSION,"requestId":request_id,"status":if self.blocked(){"blocked"}else{"failed"},"verified":false,"code":self.code()});
        debug_assert!(validate("Error", &value));
        let status = if self.blocked() {
            StatusCode::SERVICE_UNAVAILABLE
        } else if self == Self::Unauthorized {
            StatusCode::UNAUTHORIZED
        } else {
            StatusCode::UNPROCESSABLE_ENTITY
        };
        (status, Json(value)).into_response()
    }
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TrustedAdmission {
    pub request_id: String,
    pub expected: Value,
    pub admission_expires_at: String,
    pub active_key: Option<Value>,
}

/// Session 01 supplies authorization/current immutable records. A request body
/// cannot instantiate this authority. Resolve again after native work.
#[async_trait]
pub trait AdmissionResolver: Send + Sync {
    async fn resolve(&self, admission_id: &str) -> Result<TrustedAdmission, Fault>;
}
pub trait Clock: Send + Sync {
    fn now_ms(&self) -> i64;
}
pub struct SystemClock;
impl Clock for SystemClock {
    fn now_ms(&self) -> i64 {
        Utc::now().timestamp_millis()
    }
}
fn instant(value: &str) -> Result<i64, Fault> {
    DateTime::parse_from_rfc3339(value)
        .map(|v| v.timestamp_millis())
        .map_err(|_| Fault::Deadline)
}
fn sha(bytes: &[u8]) -> String {
    hex::encode(Sha256::digest(bytes))
}

/// All expected-context field names and admitted IDs are ASCII under the shared
/// v2 schema. serde_json's sorted object map therefore matches the owner's domain
/// canonical JSON. Numeric statements still use ONLY the v1 canonical function.
fn normalized_expected(value: &Value) -> Value {
    let mut normalized = value.clone();
    if normalized
        .pointer("/proofArtifact/byteLength")
        .and_then(Value::as_f64)
        == Some(128.0)
    {
        normalized["proofArtifact"]["byteLength"] = json!(128);
    }
    normalized
}
pub fn context_digest(expected: &Value) -> String {
    let mut data = b"gefi/verifier-context/v2\0".to_vec();
    data.extend(serde_json::to_vec(&normalized_expected(expected)).expect("JSON value"));
    sha(&data)
}
fn same(left: &Value, right: &Value) -> bool {
    normalized_expected(left) == normalized_expected(right)
}

pub struct NativeContext {
    session: Mutex<ResearchSession>,
    key: Value,
    pub calls: AtomicUsize,
}
impl NativeContext {
    pub fn setup() -> Result<Self, Fault> {
        let session = ResearchSession::setup().map_err(|_| Fault::Backend)?;
        let mut nonce = [0u8; 16];
        SysRng
            .try_fill_bytes(&mut nonce)
            .map_err(|_| Fault::Backend)?;
        let key = json!({"keyContextId":format!("fzknum_context_{}",hex::encode(nonce)),"verifyingKeyDigest":session.key_id,"provingParametersDigest":session.parameters_id});
        Ok(Self {
            session: Mutex::new(session),
            key,
            calls: AtomicUsize::new(0),
        })
    }
    pub fn key(&self) -> Value {
        self.key.clone()
    }
    /// Trusted provider operation; no caller can import a verifying/proving key.
    pub fn prove(&self, statement: &Value) -> Result<Value, Fault> {
        let encoded = canonical_statement_bytes(statement).map_err(|_| Fault::Statement)?;
        let batch = Batch::decode(&encoded[..84]).map_err(|_| Fault::Statement)?;
        let output = statement["output"]
            .as_str()
            .ok_or(Fault::Statement)?
            .parse::<i64>()
            .map_err(|_| Fault::Statement)?;
        if evaluate(&batch).map_err(|_| Fault::Statement)?.output != output {
            return Err(Fault::Statement);
        }
        let proof = self
            .session
            .lock()
            .map_err(|_| Fault::Backend)?
            .prove(&encoded[..84])
            .map_err(|_| Fault::Backend)?;
        if proof.output != output || proof.proof.len() != 128 {
            return Err(Fault::Internal);
        }
        let value = json!({"encoding":"base64","bytes":STANDARD.encode(proof.proof)});
        if !validate("Proof", &value) {
            return Err(Fault::Internal);
        }
        Ok(value)
    }
    pub(crate) fn verify(&self, statement: &Value, proof: &[u8]) -> Result<bool, Fault> {
        let encoded = canonical_statement_bytes(statement).map_err(|_| Fault::Statement)?;
        let output = statement["output"]
            .as_str()
            .ok_or(Fault::Statement)?
            .parse::<i64>()
            .map_err(|_| Fault::Statement)?;
        self.calls.fetch_add(1, Ordering::Relaxed);
        // Malformed canonical points are failed proof evidence, not unavailable.
        match self
            .session
            .lock()
            .map_err(|_| Fault::Backend)?
            .verify(&encoded[..84], output, proof)
        {
            Ok(verified) => Ok(verified),
            Err(error) if matches!(error.0, "invalid-proof-encoding" | "proof-or-output-range") => {
                Ok(false)
            }
            Err(_) => Err(Fault::Internal),
        }
    }
}

/// The HTTP/owner contract is unchanged. Local research and Linux-enforced
/// execution report different runtime descriptors; they are never substituted.
#[async_trait]
pub trait NativeExecutor: Send + Sync {
    fn key(&self) -> Result<Value, Fault>;
    fn descriptor(&self) -> Value;
    async fn prove(
        self: Arc<Self>,
        statement: Value,
        lease: std::time::Instant,
        control: Control,
        permit: tokio::sync::OwnedSemaphorePermit,
    ) -> Result<Value, Fault>;
    async fn verify(
        self: Arc<Self>,
        statement: Value,
        proof: Vec<u8>,
        lease: std::time::Instant,
        control: Control,
        permit: tokio::sync::OwnedSemaphorePermit,
    ) -> Result<bool, Fault>;
}
#[async_trait]
impl NativeExecutor for NativeContext {
    fn key(&self) -> Result<Value, Fault> {
        Ok(NativeContext::key(self))
    }
    fn descriptor(&self) -> Value {
        json!({"profile":"in-process-research","osResourceEnforcement":false})
    }
    async fn prove(
        self: Arc<Self>,
        statement: Value,
        _: std::time::Instant,
        _: Control,
        permit: tokio::sync::OwnedSemaphorePermit,
    ) -> Result<Value, Fault> {
        tokio::task::spawn_blocking(move || {
            let _permit = permit;
            NativeContext::prove(&self, &statement)
        })
        .await
        .map_err(|_| Fault::Internal)?
    }
    async fn verify(
        self: Arc<Self>,
        statement: Value,
        proof: Vec<u8>,
        _: std::time::Instant,
        _: Control,
        permit: tokio::sync::OwnedSemaphorePermit,
    ) -> Result<bool, Fault> {
        tokio::task::spawn_blocking(move || {
            let _permit = permit;
            NativeContext::verify(&self, &statement, &proof)
        })
        .await
        .map_err(|_| Fault::Internal)?
    }
}
#[async_trait]
impl NativeExecutor for Supervisor {
    fn key(&self) -> Result<Value, Fault> {
        Supervisor::key(self)
    }
    fn descriptor(&self) -> Value {
        Supervisor::descriptor(self)
    }
    async fn prove(
        self: Arc<Self>,
        statement: Value,
        lease: std::time::Instant,
        control: Control,
        permit: tokio::sync::OwnedSemaphorePermit,
    ) -> Result<Value, Fault> {
        let proof = self
            .execute(Operation::Prove { statement }, lease, control, Some(permit))
            .await?;
        if !validate("Proof", &proof) {
            return Err(Fault::Internal);
        }
        Ok(proof)
    }
    async fn verify(
        self: Arc<Self>,
        statement: Value,
        proof: Vec<u8>,
        lease: std::time::Instant,
        control: Control,
        permit: tokio::sync::OwnedSemaphorePermit,
    ) -> Result<bool, Fault> {
        let result = self
            .execute(
                Operation::Verify {
                    statement,
                    proof: json!({"encoding":"base64","bytes":STANDARD.encode(proof)}),
                },
                lease,
                control,
                Some(permit),
            )
            .await?;
        result["verified"].as_bool().ok_or(Fault::Internal)
    }
}

pub struct Service {
    pub native: Option<Arc<dyn NativeExecutor>>,
    pub resolver: Option<Arc<dyn AdmissionResolver>>,
    token: Option<String>,
    source: String,
    environment: String,
    pub clock: Arc<dyn Clock>,
    pub native_slots: Arc<Semaphore>,
    requests: Arc<Semaphore>,
    renewal: Renewal,
}
/// Period of the broker re-authorization while native work runs. Production
/// always uses this wall-clock interval; only tests substitute a driven source.
pub const RENEWAL_INTERVAL: Duration = Duration::from_millis(100);
/// Where lease renewals during native work come from (#1221). The order of
/// broker calls is unchanged: admit before native work, on each renewal tick,
/// and once more after native work.
pub(crate) enum Renewal {
    Interval(Duration),
    /// Test-only: one renewal per message, so a test decides how many renewals
    /// happen instead of measuring how long native work took on the runner.
    #[cfg(test)]
    Driven(tokio::sync::Mutex<tokio::sync::mpsc::UnboundedReceiver<()>>),
}
enum Ticks<'a> {
    Interval(tokio::time::Interval),
    #[cfg(test)]
    Driven(tokio::sync::MutexGuard<'a, tokio::sync::mpsc::UnboundedReceiver<()>>),
    #[cfg(not(test))]
    _Unused(std::marker::PhantomData<&'a ()>),
}
impl Renewal {
    async fn ticks(&self) -> Ticks<'_> {
        match self {
            Renewal::Interval(period) => {
                let mut renewal = tokio::time::interval(*period);
                renewal.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
                renewal.tick().await;
                Ticks::Interval(renewal)
            }
            #[cfg(test)]
            Renewal::Driven(receiver) => Ticks::Driven(receiver.lock().await),
        }
    }
}
impl Ticks<'_> {
    async fn next(&mut self) {
        match self {
            Ticks::Interval(renewal) => {
                renewal.tick().await;
            }
            #[cfg(test)]
            Ticks::Driven(receiver) => {
                if receiver.recv().await.is_none() {
                    std::future::pending::<()>().await
                }
            }
            #[cfg(not(test))]
            Ticks::_Unused(_) => std::future::pending::<()>().await,
        }
    }
}
impl Service {
    pub fn unavailable() -> Arc<Self> {
        Arc::new(Self {
            native: None,
            resolver: None,
            token: None,
            source: String::new(),
            environment: String::new(),
            clock: Arc::new(SystemClock),
            native_slots: Arc::new(Semaphore::new(1)),
            requests: Arc::new(Semaphore::new(8)),
            renewal: Renewal::Interval(RENEWAL_INTERVAL),
        })
    }
    pub fn configured(
        native: Arc<dyn NativeExecutor>,
        resolver: Arc<dyn AdmissionResolver>,
        token: String,
        source: String,
        clock: Arc<dyn Clock>,
    ) -> Result<Arc<Self>, Fault> {
        if token.len() != 64
            || !token
                .bytes()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
            || source.len() != 40
            || !source
                .bytes()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        {
            return Err(Fault::Internal);
        }
        let environment=sha(serde_json::to_string(&json!({"arch":std::env::consts::ARCH,"os":std::env::consts::OS,"packageVersion":env!("CARGO_PKG_VERSION"),"upstreamRevision":"1a8192fb1552ae4e124ef305841e81f540079d43","numericContractDigest":fzkml_core::contract_digest(),"runtime":native.descriptor()})).expect("runtime descriptor").as_bytes());
        Ok(Arc::new(Self {
            native: Some(native),
            resolver: Some(resolver),
            token: Some(token),
            source,
            environment,
            clock,
            native_slots: Arc::new(Semaphore::new(1)),
            requests: Arc::new(Semaphore::new(8)),
            renewal: Renewal::Interval(RENEWAL_INTERVAL),
        }))
    }
    fn authorized(&self, headers: &HeaderMap) -> Result<(), Fault> {
        let token = self.token.as_ref().ok_or(Fault::Backend)?;
        let presented = headers
            .get("authorization")
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.strip_prefix("Bearer "))
            .ok_or(Fault::Unauthorized)?;
        if !bool::from(presented.as_bytes().ct_eq(token.as_bytes())) {
            return Err(Fault::Unauthorized);
        }
        Ok(())
    }
    async fn admit(&self, request: &Value) -> Result<TrustedAdmission, Fault> {
        let id = request["expected"]["admissionContextId"]
            .as_str()
            .ok_or(Fault::Validation)?;
        let trusted = self
            .resolver
            .as_ref()
            .ok_or(Fault::Backend)?
            .resolve(id)
            .await?;
        let now = self.clock.now_ms();
        let deadline = instant(request["deadlineAt"].as_str().ok_or(Fault::Deadline)?)?;
        let expires = instant(&trusted.admission_expires_at)?;
        if expires <= now
            || deadline <= now
            || deadline > expires
            || deadline > now.saturating_add(300_000)
        {
            return Err(Fault::Deadline);
        }
        if request["requestId"].as_str() != Some(&trusted.request_id)
            || !same(&request["expected"], &trusted.expected)
        {
            return Err(Fault::Context);
        }
        let key = trusted.active_key.as_ref().ok_or(Fault::KeyUnavailable)?;
        let own = self.native.as_ref().ok_or(Fault::Backend)?.key()?;
        if own["keyContextId"] != key["keyContextId"] {
            return Err(Fault::KeyUnavailable);
        }
        if !validate("Key", key) || !same(key, &request["expected"]["key"]) || !same(&own, key) {
            return Err(Fault::Key);
        }
        Ok(trusted)
    }
    async fn execute(self: &Arc<Self>, request: &Value) -> Result<Value, Fault> {
        self.admit(request).await?;
        let proof = STANDARD
            .decode(
                request["proof"]["bytes"]
                    .as_str()
                    .ok_or(Fault::Validation)?,
            )
            .map_err(|_| Fault::Artifact)?;
        if proof.len() != 128
            || STANDARD.encode(&proof) != request["proof"]["bytes"].as_str().unwrap_or("")
            || sha(&proof)
                != request["expected"]["proofArtifact"]["sha256"]
                    .as_str()
                    .unwrap_or("")
        {
            return Err(Fault::Artifact);
        }
        let statement = &request["statement"];
        if canonical_statement_digest(statement).map_err(|_| Fault::Statement)?
            != request["expected"]["statementDigest"]
                .as_str()
                .unwrap_or("")
        {
            return Err(Fault::Statement);
        }
        let permit = self
            .native_slots
            .clone()
            .try_acquire_owned()
            .map_err(|_| Fault::Backend)?;
        let native = self.native.clone().ok_or(Fault::Backend)?;
        let statement = statement.clone();
        let remaining = instant(request["deadlineAt"].as_str().ok_or(Fault::Deadline)?)?
            .saturating_sub(self.clock.now_ms());
        if remaining <= 0 {
            return Err(Fault::Deadline);
        }
        let budget = Duration::from_millis((remaining as u64).min(30_000));
        let lease = std::time::Instant::now() + budget;
        let control = Control::default();
        let _cancel = control.guard();
        let work = native.verify(statement, proof, lease, control.clone(), permit);
        tokio::pin!(work);
        let deadline = tokio::time::sleep(budget);
        tokio::pin!(deadline);
        let mut renewal = self.renewal.ticks().await;
        let verified = loop {
            tokio::select! {
                biased;
                _=&mut deadline=>{control.cancel(Cancellation::Deadline);return Err(Fault::Deadline);},
                result=&mut work=>break result?,
                _=renewal.next()=>{
                    if let Err(error)=self.admit(request).await {
                        control.cancel(if error==Fault::Deadline {Cancellation::Deadline}else{Cancellation::LeaseLost});return Err(error);
                    }
                }
            }
        };
        // Fresh broker authorization/expiry/key check prevents a late native
        // result from outliving admission or a revoked/replaced key context.
        self.admit(request).await?;
        let value = json!({"schemaVersion":VERSION,"requestId":request["requestId"],"backend":"fzkml_groth16",
            "proofDigest":request["expected"]["proofArtifact"]["sha256"],"proofByteLength":128,
            "statementDigest":request["expected"]["statementDigest"],"expectedContextDigest":context_digest(&request["expected"]),
            "key":request["expected"]["key"],"verificationScope":"numeric_statement_only","applicationBinding":"not_proven",
            "verifierSourceRevision":self.source,"verifierEnvironmentDigest":self.environment,
            "status":if verified{"passed"}else{"failed"},"verified":verified,"reason":if verified{"verified_numeric_statement"}else{"proof_rejected"}});
        if !validate("Result", &value) {
            return Err(Fault::Internal);
        }
        Ok(value)
    }
}

async fn bounded(
    State(service): State<Arc<Service>>,
    request: axum::extract::Request,
    next: Next,
) -> Response {
    let Ok(_slot) = service.requests.clone().try_acquire_owned() else {
        return Fault::Backend.response(None);
    };
    match tokio::time::timeout(Duration::from_secs(30), next.run(request)).await {
        Ok(response) => response,
        Err(_) => Fault::Deadline.response(None),
    }
}
async fn verify(
    State(service): State<Arc<Service>>,
    headers: HeaderMap,
    payload: Result<Json<Value>, JsonRejection>,
) -> Response {
    let Json(request) = match payload {
        Ok(value) => value,
        Err(_) => return Fault::Validation.response(None),
    };
    if !validate("Request", &request) {
        let fault = if request
            .get("relation")
            .and_then(Value::as_str)
            .is_some_and(|v| v != "fzknum-1.0.0")
        {
            Fault::Unsupported
        } else {
            Fault::Validation
        };
        return fault.response(None);
    }
    let id = request["requestId"].as_str();
    if let Err(error) = service.authorized(&headers) {
        return error.response(id);
    }
    match service.execute(&request).await {
        Ok(value) => (StatusCode::OK, Json(value)).into_response(),
        Err(error) => error.response(id),
    }
}
async fn key(State(service): State<Arc<Service>>, headers: HeaderMap) -> Response {
    if let Err(error) = service.authorized(&headers) {
        return error.response(None);
    }
    match &service.native {
        Some(native) => match native.key() {
            Ok(key) => Json(key).into_response(),
            Err(error) => error.response(None),
        },
        None => Fault::Backend.response(None),
    }
}
async fn prove(
    State(service): State<Arc<Service>>,
    headers: HeaderMap,
    payload: Result<Json<Value>, JsonRejection>,
) -> Response {
    if let Err(error) = service.authorized(&headers) {
        return error.response(None);
    }
    let Json(statement) = match payload {
        Ok(v) => v,
        Err(_) => return Fault::Validation.response(None),
    };
    if canonical_statement_bytes(&statement).is_err() {
        return Fault::Statement.response(None);
    }
    let Ok(permit) = service.native_slots.clone().try_acquire_owned() else {
        return Fault::Backend.response(None);
    };
    let Some(native) = service.native.clone() else {
        return Fault::Backend.response(None);
    };
    let control = Control::default();
    let _cancel = control.guard();
    match native
        .prove(
            statement,
            std::time::Instant::now() + Duration::from_secs(30),
            control,
            permit,
        )
        .await
    {
        Ok(proof) => Json(proof).into_response(),
        Err(error) => error.response(None),
    }
}
pub fn router(service: Arc<Service>) -> Router {
    Router::new()
        .route(PATH, post(verify))
        .route("/v2/key-context", get(key))
        .route("/v2/prove/numeric-statement", post(prove))
        .layer(DefaultBodyLimit::max(MAX_BODY))
        .layer(middleware::from_fn_with_state(service.clone(), bounded))
        .with_state(service)
}

/// Session 01's broker is the independent immutable admission authority. The
/// verifier never forwards the caller credential or follows broker redirects.
pub struct HttpAdmissionBroker {
    base: reqwest::Url,
    credential: String,
    client: reqwest::Client,
}
impl HttpAdmissionBroker {
    pub fn new(base: &str, credential: String) -> Result<Self, Fault> {
        let base = reqwest::Url::parse(base).map_err(|_| Fault::Internal)?;
        let loopback = matches!(
            base.host_str(),
            Some("localhost" | "127.0.0.1" | "[::1]" | "::1")
        );
        if (base.scheme() != "https" && !(base.scheme() == "http" && loopback))
            || !base.username().is_empty()
            || base.password().is_some()
            || base.query().is_some()
            || base.fragment().is_some()
            || base.path() != "/"
        {
            return Err(Fault::Internal);
        }
        if credential.len() != 64
            || !credential
                .bytes()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        {
            return Err(Fault::Internal);
        }
        let client = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(2))
            .build()
            .map_err(|_| Fault::Internal)?;
        Ok(Self {
            base,
            credential,
            client,
        })
    }
}
#[async_trait]
impl AdmissionResolver for HttpAdmissionBroker {
    async fn resolve(&self, id: &str) -> Result<TrustedAdmission, Fault> {
        if id.is_empty()
            || id.len() > 128
            || !id
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"_-".contains(&b))
        {
            return Err(Fault::Unauthorized);
        }
        let url = self
            .base
            .join(&format!("internal/verifier/admissions/{id}"))
            .map_err(|_| Fault::Internal)?;
        let mut response = self
            .client
            .get(url)
            .bearer_auth(&self.credential)
            .send()
            .await
            .map_err(|_| Fault::Backend)?;
        if matches!(response.status().as_u16(), 401 | 403 | 404) {
            return Err(Fault::Unauthorized);
        }
        let status = response.status().as_u16();
        if status == 409 {
            return Err(Fault::Context);
        }
        if status != 200 && status != 503 {
            return Err(Fault::Backend);
        }
        if response
            .content_length()
            .is_some_and(|n| n > MAX_BODY as u64)
        {
            return Err(Fault::Internal);
        }
        let mut bytes = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(|_| Fault::Backend)? {
            if bytes.len() + chunk.len() > MAX_BODY {
                return Err(Fault::Internal);
            }
            bytes.extend_from_slice(&chunk);
        }
        if status == 503 {
            let value: Value = serde_json::from_slice(&bytes).map_err(|_| Fault::Backend)?;
            if !validate("Error", &value) {
                return Err(Fault::Backend);
            }
            return Err(match value["code"].as_str() {
                Some("deadline_exceeded") => Fault::Deadline,
                Some("key_context_unavailable") => Fault::KeyUnavailable,
                Some("unsupported_relation") => Fault::Unsupported,
                Some("internal_error") => Fault::Internal,
                _ => Fault::Backend,
            });
        }
        serde_json::from_slice(&bytes).map_err(|_| Fault::Internal)
    }
}
impl Service {
    /// V2 is unavailable by default. The first agreed transport profile is an
    /// explicitly selected, loopback-only research deployment, never production.
    pub fn from_env(bind: &str) -> Result<Arc<Self>, Fault> {
        let Ok(mode) = std::env::var("GEFI_GENUINE_VERIFIER_MODE") else {
            return Ok(Self::unavailable());
        };
        if !matches!(
            mode.as_str(),
            "research_loopback" | "research_linux_process"
        ) || !bind
            .parse::<std::net::SocketAddr>()
            .map_err(|_| Fault::Internal)?
            .ip()
            .is_loopback()
        {
            return Err(Fault::Internal);
        }
        let read = |name: &str| std::env::var(name).map_err(|_| Fault::Backend);
        let token = read("GEFI_VERIFIER_SERVICE_TOKEN")?;
        let broker_token = read("GEFI_VERIFIER_BROKER_TOKEN")?;
        if bool::from(token.as_bytes().ct_eq(broker_token.as_bytes())) {
            return Err(Fault::Internal);
        }
        let broker = HttpAdmissionBroker::new(&read("GEFI_VERIFIER_BROKER_URL")?, broker_token)?;
        let native: Arc<dyn NativeExecutor> = if mode == "research_linux_process" {
            // Unsupported OS/enforcement fails instead of silently using the
            // existing in-process research profile. Limits are trusted host
            // configuration, never request/participant flags.
            let mut limits = native_process::Limits::default();
            if let Ok(value) = std::env::var("GEFI_NATIVE_LIMITS_JSON") {
                limits = serde_json::from_str(&value).map_err(|_| Fault::Unsupported)?;
            }
            Arc::new(Supervisor::start(
                &std::env::current_exe().map_err(|_| Fault::Backend)?,
                limits,
            )?)
        } else {
            Arc::new(NativeContext::setup()?)
        };
        Self::configured(
            native,
            Arc::new(broker),
            token,
            read("GEFI_VERIFIER_SOURCE_REVISION")?,
            Arc::new(SystemClock),
        )
    }
}

#[cfg(test)]
mod tests;
