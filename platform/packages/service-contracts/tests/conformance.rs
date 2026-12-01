use gefi_service_contracts::*;
use serde_json::Value;
#[test]
fn shared_fixtures() {
    let fixtures: Vec<Value> =
        serde_json::from_str(include_str!("../../../contracts/v1/fixtures.json")).unwrap();
    for f in &fixtures {
        let name = f["schema"].as_str().unwrap();
        let ok = validate(name, &f["value"]).is_ok();
        assert_eq!(ok, f["valid"].as_bool().unwrap(), "{}", f["name"]);
        if ok {
            let roundtrip: Value =
                serde_json::from_str(&serde_json::to_string(&f["value"]).unwrap()).unwrap();
            validate(name, &roundtrip).unwrap();
            assert_eq!(roundtrip, f["value"]);
            if name == "ClientVerifyRequest" {
                let typed: ClientVerifyRequest = serde_json::from_value(roundtrip.clone()).unwrap();
                assert_eq!(serde_json::to_value(typed).unwrap(), roundtrip);
            }
            if name == "AggregationVerifyRequest" {
                let typed: AggregationVerifyRequest =
                    serde_json::from_value(roundtrip.clone()).unwrap();
                validate(name, &serde_json::to_value(typed).unwrap()).unwrap();
            }
            if name == "VerifyResult" {
                let typed: VerifyResult = serde_json::from_value(roundtrip.clone()).unwrap();
                assert_eq!(serde_json::to_value(typed).unwrap(), roundtrip);
            }
        }
    }
    println!("rust: {} shared fixtures passed", fixtures.len());
}
#[test]
fn golden() {
    let golden: Value =
        serde_json::from_str(include_str!("../../../contracts/v1/golden.json")).unwrap();
    for v in golden["statements"].as_array().unwrap() {
        assert_eq!(
            hex::encode(canonical_statement_bytes(&v["statement"]).unwrap()),
            v["bytesHex"].as_str().unwrap()
        );
        let digest = canonical_statement_digest(&v["statement"]).unwrap();
        assert_eq!(digest, v["sha256"].as_str().unwrap());
        println!("rust canonical sha256={digest}");
    }
    for v in golden["rounding"].as_array().unwrap() {
        assert_eq!(
            round_even_i64(
                v["numerator"].as_str().unwrap(),
                v["denominator"].as_str().unwrap()
            )
            .unwrap(),
            v["result"].as_str().unwrap()
        );
    }
    for v in golden["roundingRejected"].as_array().unwrap() {
        assert!(round_even_i64(
            v["numerator"].as_str().unwrap(),
            v["denominator"].as_str().unwrap()
        )
        .is_err());
    }
    for v in golden["quantization"].as_array().unwrap() {
        assert_eq!(
            quantize_fzknum(
                v["numerator"].as_str().unwrap(),
                v["denominator"].as_str().unwrap()
            )
            .unwrap(),
            v["result"].as_str().unwrap()
        );
    }
    for v in golden["quantizationRejected"].as_array().unwrap() {
        assert!(quantize_fzknum(
            v["numerator"].as_str().unwrap(),
            v["denominator"].as_str().unwrap()
        )
        .is_err());
    }
}
