//! Actual native supervisor: observation sequences assigned at production stay
//! stable across 64-entry ring eviction, worker SIGKILL/respawn and shutdown.
//! Writes the raw snapshots to GEFI_OBSERVATION_EVIDENCE_DIR when set, for the
//! measurements.py normalization and #417 ingestion check.
#![cfg(target_os = "linux")]

use gefi_zk_verifier::native_process::{Control, Limits, Operation, Supervisor};
use serde_json::{json, Value};
use std::{
    collections::BTreeMap,
    path::PathBuf,
    time::{Duration, Instant},
};

fn worker() -> PathBuf {
    std::env::var_os("GEFI_RESOURCE_WORKER")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(env!("CARGO_BIN_EXE_gefi-zk-verifier")))
}
fn statement() -> Value {
    let fixtures: Vec<Value> =
        serde_json::from_str(include_str!("../../../contracts/v2/fixtures.json")).unwrap();
    fixtures
        .into_iter()
        .find(|v| v["name"] == "structural-request-no-proof-claim")
        .unwrap()["value"]["statement"]
        .clone()
}
fn seq(record: &Value) -> u64 {
    record["observationSequence"]
        .as_u64()
        .expect("producer sequence on every record")
}
fn check_snapshot(snapshot: &[Value]) {
    for pair in snapshot.windows(2) {
        assert_eq!(
            seq(&pair[1]),
            seq(&pair[0]) + 1,
            "retained records are contiguous"
        );
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn sequences_survive_eviction_worker_kill_and_shutdown() {
    // Declared bound for this schedule: 71+ genuine native operations in one resident context.
    let limits = Limits {
        lifetime_cpu_seconds: 60,
        ..Limits::default()
    };
    let native = Supervisor::start(&worker(), limits).expect("actual native worker required");
    let statement = statement();
    let prove = || {
        native.execute(
            Operation::Prove {
                statement: statement.clone(),
            },
            Instant::now() + Duration::from_secs(10),
            Control::default(),
            None,
        )
    };
    let proof = prove().await.expect("genuine proof");
    let verify = || {
        native.execute(
            Operation::Verify {
                statement: statement.clone(),
                proof: proof.clone(),
            },
            Instant::now() + Duration::from_secs(10),
            Control::default(),
            None,
        )
    };
    let early = native.observations();
    assert_eq!(early[0]["event"], "worker_ready");
    assert_eq!(seq(&early[0]), 0);
    let first_pid = early[0]["pid"].as_u64().unwrap();
    // Enough real operations to evict the initial worker_ready record.
    for _ in 0..70 {
        assert_eq!(
            verify().await.expect("genuine verification"),
            json!({"verified":true})
        );
    }
    let evicted = native.observations();
    check_snapshot(&evicted);
    let window = native.observation_window();
    assert_eq!(evicted.len(), 64);
    assert!(window["evicted"].as_u64().unwrap() >= 8);
    assert!(
        evicted.iter().all(|r| r["event"] != "worker_ready"),
        "first worker_ready evicted"
    );
    // SIGKILL the resident native worker between operations; the next operation
    // observes the dead worker, records its reaped exit and a fresh worker_ready.
    unsafe {
        libc::kill(first_pid as libc::pid_t, libc::SIGKILL);
    }
    tokio::time::sleep(Duration::from_millis(50)).await;
    let failed = verify().await;
    assert!(failed.is_err(), "operation on a killed worker fails");
    // The replacement worker has a fresh key context: the old proof does not verify under it, a new one does.
    assert_eq!(
        verify().await.expect("replacement worker answers"),
        json!({"verified":false})
    );
    prove()
        .await
        .expect("replacement worker proves under its own key");
    native.shutdown();
    let terminated = native.observations();
    check_snapshot(&terminated);
    let last = terminated.last().unwrap();
    assert_eq!(last["event"], "supervisor_shutdown");
    assert_eq!(last["exit"]["reaped"], true);
    let killed = terminated
        .iter()
        .find(|r| r["pid"].as_u64() == Some(first_pid) && !r["exit"].is_null())
        .expect("killed worker exit observed");
    assert_eq!(killed["exit"]["signal"], 9);
    assert!(terminated
        .iter()
        .any(|r| r["event"] == "worker_ready" && r["pid"].as_u64() != Some(first_pid)));
    // Every sequence seen in more than one snapshot names the same record.
    let mut by_sequence: BTreeMap<u64, &Value> = BTreeMap::new();
    for record in early.iter().chain(evicted.iter()).chain(terminated.iter()) {
        if let Some(prior) = by_sequence.insert(seq(record), record) {
            assert_eq!(prior, record, "sequence {} changed content", seq(record));
        }
    }
    if let Some(dir) = std::env::var_os("GEFI_OBSERVATION_EVIDENCE_DIR") {
        let out = PathBuf::from(dir).join("native-observation-snapshots.json");
        std::fs::write(
            out,
            serde_json::to_vec_pretty(&json!({"workerBinary":worker(),"snapshots":{"afterFirstProof":early,"afterEviction":evicted,"afterShutdown":terminated},
                "window":native.observation_window(),"firstWorkerPid":first_pid})).unwrap(),
        )
        .unwrap();
    }
}
