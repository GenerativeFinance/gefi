//! Direct pinned upstream research API regression gate. No GeFi service protocol.
#![forbid(unsafe_code)]
use ed25519_dalek::{Signer, SigningKey};
use fzkml_core::aggregation::{
    Client, Context, Contribution, Credential, Parameters, Recipient, State, Witness,
};
use rand::rngs::OsRng;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{error::Error, fs, path::Path, time::Instant};

type Result<T> = std::result::Result<T, Box<dyn Error>>;
const PIN: &str = "1a8192fb1552ae4e124ef305841e81f540079d43";

fn require(condition: bool, message: &str) -> Result<()> {
    if !condition {
        return Err(message.into());
    }
    Ok(())
}
fn hex(bytes: &[u8]) -> String {
    const DIGITS: &[u8] = b"0123456789abcdef";
    let mut encoded = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        encoded.push(DIGITS[(byte >> 4) as usize] as char);
        encoded.push(DIGITS[(byte & 15) as usize] as char);
    }
    encoded
}
fn digest(bytes: &[u8]) -> String {
    hex(&Sha256::digest(bytes))
}

fn crypto_rejection(
    parameters: &Parameters,
    context: &Context,
    contribution: &Contribution,
) -> Result<Value> {
    match parameters.verify(context, contribution) {
        Ok(false) => {
            Ok(json!({"outcome":"rejected","boundary":"native_proof","reason":"verify_false"}))
        }
        Err(error) => {
            Ok(json!({"outcome":"rejected","boundary":"native_validation","reason":error.0}))
        }
        Ok(true) => Err("unexpected successful verification".into()),
    }
}

fn context_case(
    name: &str,
    parameters: &Parameters,
    changed: Context,
    original: &Contribution,
) -> Result<Value> {
    changed.validate()?;
    let error = parameters
        .verify(&changed, original)
        .expect_err("old context must fail");
    require(
        error.0 == "proof-context",
        "unexpected original-context rejection boundary",
    )?;
    let mut rebound = original.clone();
    // Simulate an attacker recomputing all exposed identifiers, never an expected
    // statement reconstructed from the attacker's artifact by the verifier.
    rebound.context = changed.id()?;
    rebound.child_state = rebound.child(&changed)?;
    rebound.weight = changed.weights[changed.index(rebound.credential.serial)?];
    require(
        !parameters.verify(&changed, &rebound)?,
        "recomputed metadata bypassed actual proof",
    )?;
    Ok(
        json!({"name":name,"outcome":"rejected","boundary":"native_proof",
        "unchangedEnvelopeReason":error.0,"recomputedContextAndChild":true,
        "nativeVerifyAfterRebind":false,"expectedContextId":hex(&changed.id()?)}),
    )
}

fn run(output: &Path) -> Result<Value> {
    require(!output.exists(), "output directory must be new")?;
    require(
        include_str!("../Cargo.lock").contains(PIN),
        "source pin absent from Cargo.lock",
    )?;
    let started = Instant::now();
    let issuer = SigningKey::generate(&mut OsRng);
    let authority = SigningKey::generate(&mut OsRng);
    let client_key = SigningKey::generate(&mut OsRng);
    let recipient_keys: Vec<_> = (0..3).map(|_| SigningKey::generate(&mut OsRng)).collect();
    let mut recipient = Recipient::new(1, recipient_keys[0].clone())?;
    let setup_start = Instant::now();
    let parameters = Parameters::setup()?;
    let setup_seconds = setup_start.elapsed().as_secs_f64();
    let context = Context {
        version: 1,
        session: [8; 32],
        round: 0,
        parent: State::new(8),
        clients: [[1; 32], [2; 32], [3; 32]],
        weights: [1, 2, 1],
        recipients: std::array::from_fn(|i| recipient_keys[i].verifying_key().to_bytes()),
        issuer: issuer.verifying_key().to_bytes(),
        authority: authority.verifying_key().to_bytes(),
        proof_key: parameters.key_id,
        dimensions: 1,
        encoding: "dense-rne-offset80-v1".into(),
        max_corrupt_recipients: 1,
        max_unavailable_recipients: 1,
        max_contributions_per_entity: 1,
    };
    context.validate()?;
    let credential = Credential::issue(
        &issuer,
        [1; 32],
        [11; 32],
        client_key.verifying_key().to_bytes(),
        0,
        1000,
    )?;
    let client = Client::new(client_key.clone(), credential)?;
    let prove_start = Instant::now();
    let (contribution, packets) = client.contribute(&context, &parameters, Witness::new(16, 16))?;
    let prove_seconds = prove_start.elapsed().as_secs_f64();
    let verify_start = Instant::now();
    require(
        parameters.verify(&context, &contribution)?,
        "genuine private proof rejected",
    )?;
    let verify_seconds = verify_start.elapsed().as_secs_f64();
    require(contribution.proof.len() == 128, "unexpected proof size")?;
    let ack = recipient.receive(&context, &parameters, &contribution, packets[0].clone())?;
    let mut cases = vec![
        json!({"name":"genuine_private_transition","outcome":"verified",
        "boundary":"native_proof_and_authenticated_recipient","proofBytes":128}),
    ];

    let mut variants = Vec::new();
    let mut changed = context.clone();
    changed.session = [9; 32];
    variants.push(("session", changed));
    let mut changed = context.clone();
    changed.round = 1;
    changed.parent.sequence = 1;
    variants.push(("round_and_required_parent_sequence", changed));
    let mut changed = context.clone();
    changed.parent.model = 7;
    variants.push(("parent_model", changed));
    let mut changed = context.clone();
    changed.parent.policy = [99; 32];
    variants.push(("policy", changed));
    let mut changed = context.clone();
    changed.parent.preprocessing = [99; 32];
    variants.push(("preprocessing", changed));
    let mut changed = context.clone();
    changed.parent.initialization = [99; 32];
    variants.push(("initialization", changed));
    let mut changed = context.clone();
    changed.clients[2] = [4; 32];
    variants.push(("ordered_roster_member", changed));
    let mut changed = context.clone();
    changed.weights[1] = 3;
    variants.push(("roster_weight", changed));
    let mut changed = context.clone();
    changed.recipients[2] = SigningKey::generate(&mut OsRng).verifying_key().to_bytes();
    variants.push(("recipient_key", changed));
    let mut changed = context.clone();
    changed.issuer = SigningKey::generate(&mut OsRng).verifying_key().to_bytes();
    variants.push(("issuer_key", changed));
    let mut changed = context.clone();
    changed.authority = SigningKey::generate(&mut OsRng).verifying_key().to_bytes();
    variants.push(("authority_key", changed));
    for (name, changed) in variants {
        cases.push(context_case(name, &parameters, changed, &contribution)?);
    }

    // Authorized-but-malicious client re-signs a policy-rebound envelope while
    // keeping the original proof. Recipient must reject at proof verification,
    // before it can examine the original (now wrong-context) private packet.
    let mut changed = context.clone();
    changed.parent.policy = [99; 32];
    let mut rebound = contribution.clone();
    rebound.context = changed.id()?;
    rebound.child_state = rebound.child(&changed)?;
    rebound.signature = client_key.sign(&rebound.body()?).to_bytes().to_vec();
    let error = recipient
        .receive(&changed, &parameters, &rebound, packets[0].clone())
        .expect_err("re-signed stale proof must fail");
    require(
        error.0 == "invalid-private-transition-proof",
        "re-signed envelope did not reach intended proof boundary",
    )?;
    cases.push(json!({"name":"resigned_policy_rebind","outcome":"rejected","boundary":"authenticated_recipient_native_proof","reason":error.0}));

    for (name, field) in [
        ("weight_metadata", 0),
        ("child_state_metadata", 1),
        ("client_signature", 2),
        ("credential_entity", 3),
    ] {
        let mut altered = contribution.clone();
        match field {
            0 => altered.weight += 1,
            1 => altered.child_state[0] ^= 1,
            2 => altered.signature[0] ^= 1,
            _ => altered.credential.entity[0] ^= 1,
        }
        // A numeric proof alone intentionally does not authenticate all envelope
        // fields. The production caller must not skip recipient validation.
        require(
            parameters.verify(&context, &altered)?,
            "envelope-only mutation unexpectedly changed numeric proof",
        )?;
        let error = recipient
            .receive(&context, &parameters, &altered, packets[0].clone())
            .expect_err("forged envelope must fail");
        let expected = if field <= 1 {
            "contribution-lineage-weight"
        } else {
            "authentication-failed"
        };
        require(
            error.0 == expected,
            "unexpected envelope rejection boundary",
        )?;
        cases.push(
            json!({"name":name,"outcome":"rejected","boundary":"authenticated_contribution",
            "numericProofAlone":true,"reason":error.0}),
        );
    }

    let mut unsupported = Vec::new();
    let mut changed = context.clone();
    changed.dimensions = 2;
    unsupported.push(("dimensions", changed));
    let mut changed = context.clone();
    changed.encoding = "low-rank-norm-only".into();
    unsupported.push(("encoding", changed));
    let mut changed = context.clone();
    changed.parent.optimizer = "adam".into();
    unsupported.push(("optimizer", changed));
    let mut changed = context.clone();
    changed.parent.momentum = Some(vec![1]);
    unsupported.push(("hidden_momentum", changed));
    let mut changed = context.clone();
    changed.parent.error_feedback = Some(vec![1]);
    unsupported.push(("hidden_residual", changed));
    let mut changed = context.clone();
    changed.clients.swap(0, 1);
    unsupported.push(("noncanonical_roster", changed));
    for (name, changed) in unsupported {
        let error = parameters
            .verify(&changed, &contribution)
            .expect_err("unsupported context must fail");
        cases.push(json!({"name":name,"outcome":"rejected","boundary":"context_capability","reason":error.0}));
    }

    for (name, bytes) in [
        ("zero_proof", vec![0; 128]),
        ("malformed_proof", vec![255; 128]),
        ("truncated_proof", vec![0; 127]),
        ("extra_proof_byte", vec![0; 129]),
        ("oversized_proof", vec![0; 1_000_000]),
    ] {
        let mut altered = contribution.clone();
        altered.proof = bytes;
        let mut result = crypto_rejection(&parameters, &context, &altered)?;
        result["name"] = json!(name);
        cases.push(result);
    }
    let mut altered = contribution.clone();
    altered.output = altered.data.clone();
    require(
        !parameters.verify(&context, &altered)?,
        "different valid output commitment verified",
    )?;
    cases.push(json!({"name":"output_commitment_substitution","outcome":"rejected","boundary":"native_proof","nativeVerify":false}));

    let second_setup_start = Instant::now();
    let mut foreign = Parameters::setup()?;
    let foreign_actual_key = foreign.key_id;
    require(
        foreign_actual_key != parameters.key_id,
        "random setup unexpectedly reused key",
    )?;
    // Fake key-ID metadata cannot turn a different actual verification key into
    // the trusted key. The prepared key remains private to upstream Parameters.
    foreign.key_id = parameters.key_id;
    require(
        !foreign.verify(&context, &contribution)?,
        "foreign key with forged metadata verified",
    )?;
    cases.push(json!({"name":"foreign_key_with_spoofed_key_id","outcome":"rejected","boundary":"native_proof",
        "nativeVerify":false,"actualForeignKeyId":hex(&foreign_actual_key)}));
    // A malicious enrolled client can also generate NEW proof evidence under
    // its rogue setup while lying about the expected key-ID metadata. The
    // verifier-owned actual key must still reject that freshly signed evidence.
    let (rogue_contribution, rogue_packets) =
        client.contribute(&context, &foreign, Witness::new(16, 16))?;
    require(
        foreign.verify(&context, &rogue_contribution)?,
        "rogue-key control proof failed",
    )?;
    require(
        !parameters.verify(&context, &rogue_contribution)?,
        "unapproved newly generated proof verified",
    )?;
    let error = recipient
        .receive(
            &context,
            &parameters,
            &rogue_contribution,
            rogue_packets[0].clone(),
        )
        .expect_err("new rogue-key contribution must fail");
    require(
        error.0 == "invalid-private-transition-proof",
        "rogue key did not reach native verification",
    )?;
    cases.push(json!({"name":"fresh_rogue_key_proof_with_approved_id_metadata","outcome":"rejected",
        "boundary":"authenticated_recipient_native_proof","rogueKeyControlVerify":true,
        "trustedKeyVerify":false,"reason":error.0,"rogueProofSha256":digest(&rogue_contribution.proof)}));
    let second_setup_seconds = second_setup_start.elapsed().as_secs_f64();

    let retry = recipient.receive(&context, &parameters, &contribution, packets[0].clone())?;
    require(
        retry.signature == ack.signature && retry.contribution == ack.contribution,
        "identical private delivery was not idempotent",
    )?;
    cases.push(json!({"name":"identical_recipient_redelivery","outcome":"idempotent","boundary":"in_memory_recipient_only"}));
    require(cases.len() == 32, "regression cases unexpectedly absent")?;
    let report = json!({"scope":"pinned protected private scalar relation; all roles one process",
        "upstreamRevision":PIN,"relationId":hex(&Parameters::relation_id()?),
        "contextId":hex(&context.id()?),"keyId":hex(&parameters.key_id),"parametersId":hex(&parameters.parameters_id),
        "proofSha256":digest(&contribution.proof),"proofBytes":contribution.proof.len(),
        "artifactSizes":{"trustedProofBytes":contribution.proof.len(),"rogueProofBytes":rogue_contribution.proof.len(),
            "contextJsonBytes":serde_json::to_vec(&context)?.len(),
            "trustedContributionJsonBytes":serde_json::to_vec(&contribution)?.len(),
            "rogueContributionJsonBytes":serde_json::to_vec(&rogue_contribution)?.len(),
            "privatePacketEncodedBytes":null,"verifyingKeyBytes":null,"provingParametersBytes":null,
            "networkBytes":null},
        "cases":cases,"caseCount":32,"status":"passed",
        "timingsSeconds":{"setup":setup_seconds,"prove":prove_seconds,"positiveVerify":verify_seconds,
            "foreignSetupAndVerify":second_setup_seconds,"total":started.elapsed().as_secs_f64()},
        "productionIntegration":"blocked","acceptedStatePublication":"not_run",
        "limits":["Fresh local randomized research keys; no exported key or ceremony",
            "No GeFi wire extension, ledger, tenant authorization, transport or network pilot",
            "Numeric proof verification alone is not authenticated contribution acceptance",
            "Packet witnesses/openings and private signing/setup keys are not serialized",
            "Round/parent sequence are a coupled mutation required by upstream context validation",
            "No DP, personhood, full-workload financial quality or independent security review claim"]});
    fs::create_dir(output)?;
    fs::write(output.join("proof.bin"), &contribution.proof)?;
    fs::write(output.join("rogue-proof.bin"), &rogue_contribution.proof)?;
    fs::write(
        output.join("report.json"),
        serde_json::to_vec_pretty(&report)?,
    )?;
    Ok(report)
}
fn main() {
    let result = (|| {
        let mut args = std::env::args_os().skip(1);
        let output = args
            .next()
            .ok_or("new output directory argument required")?;
        require(args.next().is_none(), "unexpected argument")?;
        run(Path::new(&output))
    })();
    match result {
        Ok(report) => println!("{}", report),
        Err(error) => {
            eprintln!("private-context-gate: {error}");
            std::process::exit(1);
        }
    }
}
