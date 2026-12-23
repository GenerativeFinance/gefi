//! Legacy boundary only. No numerical secure-aggregation backend is configured.
use axum::{
    extract::{rejection::JsonRejection, DefaultBodyLimit},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::post,
    Json, Router,
};
use serde::{Deserialize, Serialize};
use tower_http::cors::CorsLayer;

const MAX_COHORT: usize = 64;
const MAX_UPDATE_BYTES: usize = 4096;
const MAX_BODY_BYTES: usize = 64 * 1024;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct AggregateRequest {
    round_id: String,
    model_version_hash: String,
    masked_updates_hex: Vec<String>,
    min_cohort_size: usize,
}

// Retain the legacy aggregate envelope; there is no accepted contribution here.
#[derive(Serialize)]
struct AggregateResponse {
    ok: bool,
    error: Option<String>,
    aggregate_commitment: Option<String>,
    cohort_size: usize,
}

fn failure(status: StatusCode, code: &str) -> Response {
    (
        status,
        Json(AggregateResponse {
            ok: false,
            error: Some(code.into()),
            aggregate_commitment: None,
            cohort_size: 0,
        }),
    )
        .into_response()
}

fn validate_input(req: &AggregateRequest) -> Result<(), &'static str> {
    if req.round_id.is_empty()
        || req.round_id.len() > 128
        || !req
            .round_id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"-_.:".contains(&b))
    {
        return Err("invalid_round_id");
    }
    if req.model_version_hash.len() != 64
        || !req
            .model_version_hash
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
    {
        return Err("invalid_model_version_hash");
    }
    if req.min_cohort_size == 0
        || req.min_cohort_size > MAX_COHORT
        || req.masked_updates_hex.is_empty()
        || req.masked_updates_hex.len() > MAX_COHORT
    {
        return Err("invalid_cohort_bounds");
    }
    let mut dimension = None;
    for encoded in &req.masked_updates_hex {
        if encoded.is_empty() || encoded.len() % 2 != 0 || encoded.len() > MAX_UPDATE_BYTES * 2 {
            return Err("invalid_update_size");
        }
        // Reject every invalid item; never discard one and count its array slot.
        let bytes = hex::decode(encoded).map_err(|_| "invalid_update_encoding")?;
        if dimension.is_some_and(|expected| expected != bytes.len()) {
            return Err("dimension_mismatch");
        }
        dimension = Some(bytes.len());
    }
    if req.masked_updates_hex.len() < req.min_cohort_size {
        return Err("cohort_too_small");
    }
    // Bytes have no approved numerical encoding, participant credentials or proof.
    // Structural validation must not authorize/count them or compute XOR/hash output.
    Ok(())
}

async fn mask_update() -> Response {
    // No JSON extractor: do not deserialize/process raw updates or participant seeds.
    failure(StatusCode::GONE, "participant_local_masking_required")
}
async fn aggregate(payload: Result<Json<AggregateRequest>, JsonRejection>) -> Response {
    let Json(req) = match payload {
        Ok(req) => req,
        Err(rejection) if rejection.status() == StatusCode::PAYLOAD_TOO_LARGE => {
            return failure(StatusCode::PAYLOAD_TOO_LARGE, "payload_too_large");
        }
        Err(_) => return failure(StatusCode::UNPROCESSABLE_ENTITY, "invalid_payload"),
    };
    match validate_input(&req) {
        Err(code) => failure(StatusCode::UNPROCESSABLE_ENTITY, code),
        Ok(()) => failure(
            StatusCode::SERVICE_UNAVAILABLE,
            "authorized_numerical_aggregation_unavailable",
        ),
    }
}
fn app() -> Router {
    Router::new()
        .route("/health", axum::routing::get(|| async { "ok" }))
        .route("/v1/secagg/mask", post(mask_update))
        .route("/v1/secagg/aggregate", post(aggregate))
        .layer(DefaultBodyLimit::max(MAX_BODY_BYTES))
        .layer(CorsLayer::permissive())
}
#[tokio::main]
async fn main() {
    let addr = std::env::var("SECAGG_BIND").unwrap_or_else(|_| "0.0.0.0:8091".into());
    let listener = tokio::net::TcpListener::bind(&addr).await.expect("bind");
    eprintln!("gefi-secagg listening on {addr}");
    axum::serve(listener, app()).await.expect("serve");
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{
        body::{to_bytes, Body},
        http::Request,
    };
    use serde_json::{json, Value};
    use tower::ServiceExt;

    fn valid() -> Value {
        json!({"round_id":"round-1", "model_version_hash":"a".repeat(64),
        "masked_updates_hex":["0102","0304","0506"],"min_cohort_size":3})
    }
    async fn send(path: &str, text: String) -> (StatusCode, Value) {
        let response = app()
            .oneshot(
                Request::post(path)
                    .header("content-type", "application/json")
                    .body(Body::from(text))
                    .unwrap(),
            )
            .await
            .unwrap();
        let status = response.status();
        let body: Value =
            serde_json::from_slice(&to_bytes(response.into_body(), 4096).await.unwrap()).unwrap();
        assert_eq!(body["ok"], false);
        assert_eq!(body["cohort_size"], 0);
        assert_eq!(body["aggregate_commitment"], Value::Null);
        (status, body)
    }
    #[tokio::test]
    async fn no_central_masking_even_for_malformed_or_secret_shaped_input() {
        for text in [
            "{",
            r#"{"seed_hex":"secret","update_bytes_hex":"sensitive"}"#,
        ] {
            let (status, body) = send("/v1/secagg/mask", text.into()).await;
            assert_eq!(status, StatusCode::GONE);
            assert_eq!(body["error"], "participant_local_masking_required");
        }
    }
    #[tokio::test]
    async fn malformed_inputs_never_count_or_panic() {
        let mut cases = vec![];
        for vector in [
            json!(["0102", "zzzz", "0506"]),
            json!(["0102", ""]),
            json!(["0102", "01"]),
            json!(["0"]),
            json!([]),
            json!(["aa".repeat(MAX_UPDATE_BYTES + 1)]),
            json!(vec!["aa"; MAX_COHORT + 1]),
            json!([1]),
            json!([null]),
        ] {
            let mut value = valid();
            value["masked_updates_hex"] = vector;
            cases.push(value);
        }
        for count in [
            json!(0),
            json!(MAX_COHORT + 1),
            json!(-1),
            json!(1.5),
            json!(null),
        ] {
            let mut value = valid();
            value["min_cohort_size"] = count;
            cases.push(value);
        }
        for (key, value) in [
            ("round_id", json!("")),
            ("model_version_hash", json!("wrong")),
            ("seed_hex", json!("aa")),
        ] {
            let mut request = valid();
            request[key] = value;
            cases.push(request);
        }
        for value in cases {
            assert_eq!(
                send("/v1/secagg/aggregate", value.to_string()).await.0,
                StatusCode::UNPROCESSABLE_ENTITY
            );
        }
        for text in ["{", "null", "NaN", "[]"] {
            assert_eq!(
                send("/v1/secagg/aggregate", text.into()).await.0,
                StatusCode::UNPROCESSABLE_ENTITY
            );
        }
    }
    #[tokio::test]
    async fn bounded_bytes_are_not_authorized_numeric_contributions() {
        let (status, body) = send("/v1/secagg/aggregate", valid().to_string()).await;
        assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
        assert_eq!(
            body["error"],
            "authorized_numerical_aggregation_unavailable"
        );
        let mut insufficient = valid();
        insufficient["min_cohort_size"] = json!(4);
        assert_eq!(
            send("/v1/secagg/aggregate", insufficient.to_string())
                .await
                .1["error"],
            "cohort_too_small"
        );
    }
    #[tokio::test]
    async fn body_cap_is_enforced_before_cohort_processing() {
        let mut request = valid();
        request["masked_updates_hex"] = json!(["aa".repeat(MAX_BODY_BYTES)]);
        let (status, body) = send("/v1/secagg/aggregate", request.to_string()).await;
        assert_eq!(status, StatusCode::PAYLOAD_TOO_LARGE);
        assert_eq!(body["error"], "payload_too_large");
    }
}
