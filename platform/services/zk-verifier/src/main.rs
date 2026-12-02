//! Validated v1 adapter. Verification remains a deterministic simulation (#75).
use axum::{
    extract::rejection::JsonRejection,
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::post,
    Json, Router,
};
use gefi_service_contracts::{
    validate, AggregationVerifyRequest, ClientVerifyRequest, VerifyResult, VERSION,
};
use serde::de::DeserializeOwned;
use serde_json::{json, Value};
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
) -> Result<T, Response> {
    let Json(value) =
        payload.map_err(|_| error("invalid_payload", "expected a JSON request body"))?;
    if value.get("schemaVersion").is_some_and(|v| v != VERSION) {
        return Err(error("unsupported_version", "unsupported schemaVersion"));
    }
    validate(name, &value)
        .map_err(|_| error("invalid_payload", "payload violates service contract v1"))?;
    serde_json::from_value(value).map_err(|_| error("invalid_payload", "payload cannot be decoded"))
}
fn result(verified: bool, proof_uri: String, detail: &str) -> Response {
    let value = VerifyResult {
        schema_version: VERSION.into(),
        verified,
        prover: "deterministic_stub".into(),
        proof_uri,
        detail: detail.into(),
    };
    Json(value).into_response()
}
async fn verify_client(payload: Result<Json<Value>, JsonRejection>) -> Response {
    let req: ClientVerifyRequest = match request("ClientVerifyRequest", payload) {
        Ok(v) => v,
        Err(e) => return e,
    };
    let ok = req.proof_uri.contains(&req.public_inputs_hash[..8]);
    result(
        ok,
        req.proof_uri,
        if ok { "stub_match" } else { "stub_mismatch" },
    )
}
async fn verify_agg(payload: Result<Json<Value>, JsonRejection>) -> Response {
    let req: AggregationVerifyRequest = match request("AggregationVerifyRequest", payload) {
        Ok(v) => v,
        Err(e) => return e,
    };
    let ok = req.cohort_size >= req.min_cohort_size;
    result(
        ok,
        req.proof_uri,
        if ok {
            "stub_aggregate_ok"
        } else {
            "stub_cohort_too_small"
        },
    )
}
fn app() -> Router {
    Router::new()
        .route("/health", axum::routing::get(|| async { "ok" }))
        .route("/ready", axum::routing::get(|| async {
            Json(json!({"ok": true, "service": "gefi-zk-verifier", "mode": "demo",
                "proofVerification": "simulation", "productionReady": false}))
        }))
        .route("/v1/verify/client-update", post(verify_client))
        .route("/v1/verify/aggregation", post(verify_agg))
        .layer(CorsLayer::permissive())
}
#[tokio::main]
async fn main() {
    if std::env::var("GEFI_MODE").as_deref() != Ok("demo") {
        eprintln!("GEFI_MODE=demo is required: this verifier simulates proof checks; genuine production verification is not implemented (#75)");
        std::process::exit(1);
    }
    let addr = std::env::var("ZK_VERIFIER_BIND").unwrap_or_else(|_| "0.0.0.0:8092".into());
    let listener = tokio::net::TcpListener::bind(&addr).await.expect("bind");
    eprintln!("gefi-zk-verifier listening on {addr}");
    axum::serve(listener, app()).await.expect("serve");
}
#[cfg(test)]
mod tests {
    use super::*;
    use axum::{
        body::{to_bytes, Body},
        http::Request,
    };
    use tower::ServiceExt;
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
                assert_eq!(status, StatusCode::OK, "{}", f["name"]);
                validate("VerifyResult", &response).unwrap();
                assert_eq!(response["proofUri"], f["value"]["proofUri"]);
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
}
