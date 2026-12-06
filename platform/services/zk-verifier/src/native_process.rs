//! Linux resource enforcement for a trusted, pinned native worker. This is not a
//! filesystem/network sandbox or a private Packet/key import/export interface.
use crate::genuine::Fault;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    path::Path,
    sync::{
        atomic::{AtomicU8, Ordering},
        Arc,
    },
    time::{Duration, Instant},
};
use tokio::sync::OwnedSemaphorePermit;

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Limits {
    /// Per-process virtual address space, not aggregate tree RSS.
    pub address_space_bytes: u64,
    /// Cumulative CPU seconds for this resident key context, including setup.
    pub lifetime_cpu_seconds: u64,
    pub setup_wall_ms: u64,
    pub job_wall_ms: u64,
}
impl Default for Limits {
    fn default() -> Self {
        Self {
            address_space_bytes: 512 * 1024 * 1024,
            lifetime_cpu_seconds: 10,
            setup_wall_ms: 10_000,
            job_wall_ms: 10_000,
        }
    }
}
impl Limits {
    pub fn validate(&self) -> Result<(), Fault> {
        if !(64 * 1024 * 1024..=2 * 1024 * 1024 * 1024).contains(&self.address_space_bytes)
            || !self.address_space_bytes.is_multiple_of(4096)
            || !(1..=60).contains(&self.lifetime_cpu_seconds)
            || !(100..=30_000).contains(&self.setup_wall_ms)
            || !(1..=30_000).contains(&self.job_wall_ms)
        {
            return Err(Fault::Unsupported);
        }
        Ok(())
    }
}

#[derive(Clone, Copy, Debug, Serialize, PartialEq, Eq)]
#[repr(u8)]
pub enum Cancellation {
    Caller = 1,
    Deadline = 2,
    LeaseLost = 3,
    Shutdown = 4,
    OwnerCanceled = 5,
}
#[derive(Clone, Default)]
pub struct Control(Arc<AtomicU8>);
impl Control {
    pub fn cancel(&self, reason: Cancellation) {
        let _ = self
            .0
            .compare_exchange(0, reason as u8, Ordering::SeqCst, Ordering::SeqCst);
    }
    pub fn reason(&self) -> Option<Cancellation> {
        match self.0.load(Ordering::SeqCst) {
            1 => Some(Cancellation::Caller),
            2 => Some(Cancellation::Deadline),
            3 => Some(Cancellation::LeaseLost),
            4 => Some(Cancellation::Shutdown),
            5 => Some(Cancellation::OwnerCanceled),
            _ => None,
        }
    }
    pub fn guard(&self) -> CancelOnDrop {
        CancelOnDrop(self.clone())
    }
}
pub struct CancelOnDrop(Control);
impl Drop for CancelOnDrop {
    fn drop(&mut self) {
        self.0.cancel(Cancellation::Caller);
    }
}

#[derive(Serialize, Deserialize, Debug)]
#[serde(tag = "op", rename_all = "snake_case", deny_unknown_fields)]
pub enum Operation {
    Prove {
        statement: Value,
    },
    Verify {
        statement: Value,
        proof: Value,
    },
    #[cfg(feature = "resource-conformance")]
    Probe {
        name: String,
    },
    #[cfg(feature = "resource-conformance")]
    RepeatGenuine {
        statement: Value,
        proof: Value,
        iterations: u16,
    },
}

#[cfg(target_os = "linux")]
mod linux;
#[cfg(any(target_os = "linux", all(test, unix)))]
mod pipe_measurements;
#[cfg(target_os = "linux")]
pub use linux::{run_worker, Supervisor};

#[cfg(not(target_os = "linux"))]
pub struct Supervisor;
#[cfg(not(target_os = "linux"))]
impl Supervisor {
    pub fn start(_: &Path, limits: Limits) -> Result<Self, Fault> {
        limits.validate()?;
        Err(Fault::Unsupported)
    }
    pub fn key(&self) -> Result<Value, Fault> {
        Err(Fault::Unsupported)
    }
    pub fn descriptor(&self) -> Value {
        serde_json::json!({"supported":false,"reason":"linux_resource_enforcement_unavailable"})
    }
    pub fn observations(&self) -> Vec<Value> {
        Vec::new()
    }
    pub fn observation_window(&self) -> Value {
        serde_json::json!({"supported":false})
    }
    pub fn shutdown(&self) {}
    pub async fn execute(
        &self,
        _: Operation,
        _: Instant,
        _: Control,
        _: Option<OwnedSemaphorePermit>,
    ) -> Result<Value, Fault> {
        Err(Fault::Unsupported)
    }
}

pub fn deadline(limits: &Limits, lease: Instant) -> Instant {
    std::cmp::min(
        lease,
        Instant::now() + Duration::from_millis(limits.job_wall_ms),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn invalid_limits_and_cancellation_do_not_coerce_or_escalate() {
        for limits in [
            Limits {
                address_space_bytes: 1,
                ..Limits::default()
            },
            Limits {
                lifetime_cpu_seconds: 0,
                ..Limits::default()
            },
            Limits {
                job_wall_ms: 30_001,
                ..Limits::default()
            },
        ] {
            assert_eq!(limits.validate(), Err(Fault::Unsupported));
        }
        let control = Control::default();
        control.cancel(Cancellation::LeaseLost);
        control.cancel(Cancellation::Caller);
        assert_eq!(control.reason(), Some(Cancellation::LeaseLost));
    }
    #[cfg(not(target_os = "linux"))]
    #[test]
    fn other_runtimes_never_substitute_an_unenforced_worker() {
        assert!(matches!(
            Supervisor::start(Path::new("/missing"), Limits::default()),
            Err(Fault::Unsupported)
        ));
    }
}
