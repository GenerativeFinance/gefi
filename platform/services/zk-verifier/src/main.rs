//! Validated v1 boundary. Unconfigured genuine verification fails closed (#75).
use axum::{
    extract::{rejection::JsonRejection, DefaultBodyLimit},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::post,
    Json, Router,
};
use gefi_service_contracts::{validate, AggregationVerifyRequest, ClientVerifyRequest, VERSION};
use gefi_zk_verifier::genuine;
use serde::de::DeserializeOwned;
use serde_json::{json, Value};
use std::sync::Arc;
use tower_http::cors::CorsLayer;

fn error(code: &str, message: &str) -> Response {
    (
        StatusCode::UNPROCESSABLE_ENTITY,
        Json(json!({"schemaVersion":VERSION,"error":{"code":code,"message":message}})),
    )
        .into_response()
}
fn request<T: DeserializeOwned>(
    name: &str,
    payload: Result<Json<Value>, JsonRejection>,
) -> Result<T, (&'static str, &'static str)> {
    let Json(value) = payload.map_err(|_| ("invalid_payload", "expected a JSON request body"))?;
    if value.get("schemaVersion").is_some_and(|v| v != VERSION) {
        return Err(("unsupported_version", "unsupported schemaVersion"));
    }
    validate(name, &value)
        .map_err(|_| ("invalid_payload", "payload violates service contract v1"))?;
    serde_json::from_value(value).map_err(|_| ("invalid_payload", "payload cannot be decoded"))
}
fn unavailable() -> Response {
    (
        StatusCode::SERVICE_UNAVAILABLE,
        Json(json!({"schemaVersion":VERSION,"error":{
            "code":"internal_error",
            "message":"genuine verifier backend and trusted expected context are unavailable"
        }})),
    )
        .into_response()
}
async fn verify_client(payload: Result<Json<Value>, JsonRejection>) -> Response {
    // Request validation is necessary but never constitutes proof verification.
    match request::<ClientVerifyRequest>("ClientVerifyRequest", payload) {
        Ok(_) => unavailable(),
        Err((code, message)) => error(code, message),
    }
}
async fn verify_agg(payload: Result<Json<Value>, JsonRejection>) -> Response {
    match request::<AggregationVerifyRequest>("AggregationVerifyRequest", payload) {
        Ok(_) => unavailable(),
        Err((code, message)) => error(code, message),
    }
}
#[cfg(test)]
fn app() -> Router {
    app_with_genuine(genuine::Service::unavailable())
}
fn app_with_genuine(service: Arc<genuine::Service>) -> Router {
    let proof_available = service.native.is_some();
    let mode = if proof_available {
        std::env::var("GEFI_GENUINE_VERIFIER_MODE").unwrap_or_else(|_| "research_loopback".into())
    } else {
        "demo".into()
    };
    Router::new()
        .route("/health", axum::routing::get(|| async { "ok" }))
        .route(
            "/ready",
            axum::routing::get(move || {
                let mode = mode.clone();
                async move {
                    Json(json!({"ok": true, "service": "gefi-zk-verifier",
                "mode":mode,
                "proofVerification":if proof_available{"numeric_statement_only"}else{"unavailable"},
                "applicationBinding":"not_proven","productionReady": false}))
                }
            }),
        )
        .route("/v1/verify/client-update", post(verify_client))
        .route("/v1/verify/aggregation", post(verify_agg))
        .merge(genuine::router(service))
        .layer(DefaultBodyLimit::max(16 * 1024))
        .layer(CorsLayer::permissive())
}
fn main() {
    if std::env::args().nth(1).as_deref() == Some("--native-worker") {
        #[cfg(target_os = "linux")]
        {
            let hold = std::env::args().nth(2).as_deref() == Some("--hold-verify-response");
            if gefi_zk_verifier::native_process::run_worker(hold).is_err() {
                std::process::exit(74);
            }
            return;
        }
        #[cfg(not(target_os = "linux"))]
        {
            eprintln!("Linux resource enforcement unavailable");
            std::process::exit(78);
        }
    }
    if std::env::args().nth(1).as_deref() == Some("--health-check") {
        let bind = std::env::var("ZK_VERIFIER_BIND").unwrap_or_else(|_| DEFAULT_BIND.into());
        let port = bind.rsplit(':').next().and_then(|port| port.parse().ok());
        std::process::exit(if port.is_some_and(is_ready) { 0 } else { 1 });
    }
    tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()
        .expect("runtime")
        .block_on(serve());
}
const DEFAULT_BIND: &str = "0.0.0.0:8092";
/// Whether the verifier in this container answers `/ready` with 200. The image has no shell or HTTP client to ask with.
fn is_ready(port: u16) -> bool {
    use std::io::{Read, Write};
    let limit = std::time::Duration::from_secs(2);
    let ask = || -> std::io::Result<[u8; 12]> {
        let address = std::net::SocketAddr::from(([127, 0, 0, 1], port));
        let mut stream = std::net::TcpStream::connect_timeout(&address, limit)?;
        stream.set_read_timeout(Some(limit))?;
        stream.set_write_timeout(Some(limit))?;
        stream.write_all(b"GET /ready HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n")?;
        let mut status = [0; 12];
        stream.read_exact(&mut status)?;
        Ok(status)
    };
    ask().is_ok_and(|status| &status == b"HTTP/1.1 200")
}
async fn serve() {
    if std::env::var("GEFI_GENUINE_VERIFIER_MODE").is_err()
        && std::env::var("GEFI_MODE").as_deref() != Ok("demo")
    {
        eprintln!(
            "GEFI_MODE=demo is required: genuine production verification is not implemented (#75)"
        );
        std::process::exit(1);
    }
    let addr = std::env::var("ZK_VERIFIER_BIND").unwrap_or_else(|_| DEFAULT_BIND.into());
    let service = genuine::Service::from_env(&addr)
        .expect("invalid or unavailable genuine verifier configuration");
    let listener = tokio::net::TcpListener::bind(&addr).await.expect("bind");
    eprintln!("gefi-zk-verifier listening on {addr}");
    axum::serve(listener, app_with_genuine(service))
        .await
        .expect("serve");
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn health_check_accepts_only_a_200_answer() {
        use std::io::{Read, Write};
        for (answer, ready) in [
            ("HTTP/1.1 200 OK\r\n\r\n", true),
            ("HTTP/1.1 503 Service Unavailable\r\n\r\n", false),
            ("HTTP/1.1", false),
        ] {
            let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            let port = listener.local_addr().unwrap().port();
            let server = std::thread::spawn(move || {
                let (mut stream, _) = listener.accept().unwrap();
                let _ = stream.read(&mut [0; 256]).unwrap();
                stream.write_all(answer.as_bytes()).unwrap();
            });
            assert_eq!(is_ready(port), ready, "{answer}");
            server.join().unwrap();
            assert!(!is_ready(port), "closed port");
        }
    }
    use axum::{
        body::{to_bytes, Body},
        http::Request,
    };
    use tower::ServiceExt;
    #[tokio::test]
    async fn unconfigured_readiness_preserves_explicit_unavailable_scope() {
        let response = app()
            .oneshot(Request::get("/ready").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::OK);
        let value: Value =
            serde_json::from_slice(&to_bytes(response.into_body(), 4096).await.unwrap()).unwrap();
        assert_eq!(value["mode"], "demo");
        assert_eq!(value["proofVerification"], "unavailable");
        assert_eq!(value["productionReady"], false);
        assert_eq!(value["applicationBinding"], "not_proven");
    }
    async fn send(path: &str, body: &str) -> (StatusCode, Value) {
        let response = app()
            .oneshot(
                Request::post(path)
                    .header("content-type", "application/json")
                    .body(Body::from(body.to_owned()))
                    .unwrap(),
            )
            .await
            .unwrap();
        let status = response.status();
        let value =
            serde_json::from_slice(&to_bytes(response.into_body(), 4096).await.unwrap()).unwrap();
        (status, value)
    }
    #[tokio::test]
    async fn http_contract_fixtures() {
        let fixtures: Vec<Value> =
            serde_json::from_str(include_str!("../../../contracts/v1/fixtures.json")).unwrap();
        for f in fixtures {
            let path = match f["schema"].as_str().unwrap() {
                "ClientVerifyRequest" => "/v1/verify/client-update",
                "AggregationVerifyRequest" => "/v1/verify/aggregation",
                _ => continue,
            };
            let (status, response) = send(path, &f["value"].to_string()).await;
            if f["valid"] == true {
                assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE, "{}", f["name"]);
                validate("ServiceError", &response).unwrap();
                assert!(response.get("verified").is_none());
            } else {
                assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY, "{}", f["name"]);
                validate("ServiceError", &response).unwrap();
            }
        }
        for malformed in ["{", "null", "[]", "true"] {
            let (status, response) = send("/v1/verify/client-update", malformed).await;
            assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
            validate("ServiceError", &response).unwrap();
        }
    }
    #[tokio::test]
    async fn uri_hash_and_cohort_shapes_never_verify() {
        let digest = "a".repeat(64);
        let client = json!({"schemaVersion":VERSION,"publicInputsHash":digest,
            "proofUri":format!("file:///invented/{digest}/ezkl.proof")});
        let aggregation = json!({"schemaVersion":VERSION,"roundId":"round1",
            "aggregateCommitment":digest,"cohortSize":4294967295_u32,"minCohortSize":1,
            "modelVersionHash":digest,"proofUri":"r2://invented/ezkl.proof"});
        for (path, payload) in [
            ("/v1/verify/client-update", client.clone()),
            ("/v1/verify/aggregation", aggregation),
        ] {
            let (status, body) = send(path, &payload.to_string()).await;
            assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
            validate("ServiceError", &body).unwrap();
            assert!(body.get("verified").is_none());
        }
        let mut forged = client;
        forged["verified"] = json!(true);
        assert_eq!(
            send("/v1/verify/client-update", &forged.to_string())
                .await
                .0,
            StatusCode::UNPROCESSABLE_ENTITY
        );
    }

    #[tokio::test]
    async fn oversized_json_is_rejected_before_processing() {
        let data = format!("{{\"unused\":\"{}\"}}", "x".repeat(17000));
        let (status, body) = send("/v1/verify/client-update", &data).await;
        assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
        validate("ServiceError", &body).unwrap();
    }
}
