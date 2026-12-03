//! Host-only composed fixture. The normal native executable remains separate.
#[cfg(target_os = "linux")]
mod linux {
    use gefi_zk_verifier::{
        job_worker::{limits_for_claim, WorkerClient},
        native_process::{Control, Operation, Supervisor},
    };
    use serde_json::{json, Value};
    use std::{
        io::{self, BufRead},
        path::Path,
        sync::Arc,
        time::{Duration, Instant},
    };
    fn emit(value: Value) {
        println!("{value}");
    }
    pub async fn run() -> Result<(), Box<dyn std::error::Error>> {
        let path = std::env::args()
            .nth(1)
            .ok_or("private host config required")?;
        let config: Value = serde_json::from_slice(&std::fs::read(path)?)?;
        let text = |name: &str| config[name].as_str().ok_or("invalid host config");
        let mut client = WorkerClient::new(
            text("origin")?,
            text("token")?.into(),
            text("tenant")?.into(),
            text("project")?.into(),
            text("job")?.into(),
            text("subject")?.into(),
        )?;
        let repeat_work = config["repeatWork"] == true;
        if repeat_work {
            client.enable_genuine_work_fixture();
        }
        let (identity, claim) = client.claim(text("attempt")?).await?;
        client
            .command(json!({"command":"advance","fence":identity.fence,"stage":"proving"}))
            .await?;
        let backend = Path::new(text("backend")?);
        let supervisor = Arc::new(
            Supervisor::start(backend, limits_for_claim(&claim)?)
                .map_err(|_| "required native supervisor unavailable")?,
        );
        let key = supervisor.key().map_err(|_| "native key unavailable")?;
        let statement = config["statement"].clone();
        let proof = supervisor
            .execute(
                Operation::Prove {
                    statement: statement.clone(),
                },
                Instant::now() + Duration::from_secs(5),
                Control::default(),
                None,
            )
            .await
            .map_err(|_| "genuine public preparation failed")?;
        emit(
            json!({"event":"prepared","execution":identity,"claim":claim,"key":key,"proof":proof,"observations":supervisor.observations()}),
        );
        let mut line = String::new();
        io::stdin().lock().read_line(&mut line)?;
        let input: Value = serde_json::from_str(&line)?;
        client
            .command(json!({"command":"advance","fence":identity.fence,"stage":"verifying"}))
            .await?;
        let observed = supervisor.clone();
        let binding = identity.clone();
        let monitor = tokio::spawn(async move {
            loop {
                let value = observed.activity();
                if (repeat_work
                    && value["nativeCallInProgress"] == true
                    && value["genuineProofsCompleted"]
                        .as_u64()
                        .is_some_and(|n| n >= 1))
                    || (!repeat_work && value["nativeFinished"] == true)
                {
                    emit(json!({"event":"native_observed","execution":binding,"activity":value}));
                    break;
                }
                tokio::time::sleep(Duration::from_millis(2)).await;
            }
        });
        let result = client
            .verify_admitted(
                supervisor.clone(),
                identity.clone(),
                input["receipt"].as_str().ok_or("receipt")?,
                input["digest"].as_str().ok_or("digest")?,
                input.get("approvedKey").cloned().unwrap_or(key),
                statement,
            )
            .await;
        monitor.abort();
        supervisor.shutdown();
        emit(
            json!({"event":"finished","execution":identity,"outcome":match result{Ok(value)=>value,Err(error)=>json!({"error":error.0,"observations":supervisor.observations()})}}),
        );
        Ok(())
    }
}
#[cfg(target_os = "linux")]
#[tokio::main]
async fn main() {
    if let Err(error) = linux::run().await {
        eprintln!("{error}");
        std::process::exit(1);
    }
}
#[cfg(not(target_os = "linux"))]
fn main() {
    eprintln!("required Linux supervisor unavailable");
    std::process::exit(2);
}
