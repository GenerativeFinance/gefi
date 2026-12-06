//! Supported profile: 64-bit Linux, trusted native executable, one resident
//! worker, zero queued jobs. RLIMIT_AS is virtual address space per process;
//! RLIMIT_CPU is cumulative for the resident key context, not reset per job.
use super::pipe_measurements::Counted;
use super::*;
use crate::genuine::{validate, NativeContext};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::json;
use sha2::{Digest, Sha256};
use std::{
    collections::VecDeque,
    fs::File,
    io::{self, Read, Write},
    os::{
        fd::{AsRawFd, RawFd},
        unix::process::CommandExt,
    },
    process::{Child, ChildStdin, ChildStdout, Command, Stdio},
    sync::{
        atomic::{AtomicBool, AtomicU64},
        mpsc::{self, Receiver, SyncSender},
        Mutex, RwLock,
    },
    thread::{self, JoinHandle},
};

const FRAME: usize = 16 * 1024;
const POLL_MS: i32 = 10;

struct Shared {
    stop: AtomicBool,
    busy: AtomicBool,
    key: RwLock<Option<Value>>,
    observations: Mutex<Ring>,
    activity: Mutex<Value>,
}
/// Bounded in-memory observation ring. Each record is stamped, under the ring
/// lock, with a monotonic `observationSequence` assigned at production time, so
/// a record keeps the same sequence (and evidence identity) whether it is read
/// before or after older records are evicted. Sequences are unique within one
/// Supervisor instance; eviction leaves a visible gap, never a renumbering.
pub(crate) const OBSERVATION_RING: usize = 64;
#[derive(Default)]
struct Ring {
    records: VecDeque<Value>,
    next: u64,
    evicted: u64,
}
impl Shared {
    fn record(&self, mut value: Value) {
        let mut ring = self.observations.lock().unwrap();
        if let Value::Object(fields) = &mut value {
            fields.insert("observationSequence".into(), json!(ring.next));
        }
        ring.next += 1;
        if ring.records.len() == OBSERVATION_RING {
            ring.records.pop_front();
            ring.evicted += 1;
        }
        ring.records.push_back(value);
    }
}
struct Busy(Arc<Shared>);
impl Drop for Busy {
    fn drop(&mut self) {
        self.0.busy.store(false, Ordering::SeqCst);
    }
}
struct Job {
    id: u64,
    op: Operation,
    deadline: Instant,
    control: Control,
    result: tokio::sync::oneshot::Sender<Result<Value, Fault>>,
    _busy: Busy,
    // The outer HTTP permit survives future cancellation until kill/reap and
    // replacement initialization finish on the supervisor thread.
    _native_permit: Option<OwnedSemaphorePermit>,
}

pub struct Supervisor {
    shared: Arc<Shared>,
    send: SyncSender<Job>,
    thread: Mutex<Option<JoinHandle<()>>>,
    limits: Limits,
    binary_sha256: String,
    sequence: AtomicU64,
}
impl Supervisor {
    pub fn start(executable: &Path, limits: Limits) -> Result<Self, Fault> {
        Self::start_inner(executable, limits, false)
    }
    #[cfg(feature = "resource-conformance")]
    pub fn start_with_held_verify_response(
        executable: &Path,
        limits: Limits,
    ) -> Result<Self, Fault> {
        Self::start_inner(executable, limits, true)
    }
    fn start_inner(executable: &Path, limits: Limits, hold_verify: bool) -> Result<Self, Fault> {
        limits.validate()?;
        if usize::BITS != 64 {
            return Err(Fault::Unsupported);
        }
        // Adopt only orphaned descendants; reap by this worker's process group,
        // never by waitpid(-1), so unrelated service children are untouched.
        if unsafe { libc::prctl(libc::PR_SET_CHILD_SUBREAPER, 1, 0, 0, 0) } != 0 {
            return Err(Fault::Unsupported);
        }
        let executable = executable.canonicalize().map_err(|_| Fault::Backend)?;
        let mut file = File::open(&executable).map_err(|_| Fault::Backend)?;
        let mut hash = Sha256::new();
        let mut chunk = [0u8; 64 * 1024];
        loop {
            let n = file.read(&mut chunk).map_err(|_| Fault::Backend)?;
            if n == 0 {
                break;
            }
            hash.update(&chunk[..n]);
        }
        let binary_sha256 = hex::encode(hash.finalize());
        let shared = Arc::new(Shared {
            stop: AtomicBool::new(false),
            busy: AtomicBool::new(false),
            key: RwLock::new(None),
            observations: Mutex::new(Ring::default()),
            activity: Mutex::new(Value::Null),
        });
        let (send, receive) = mpsc::sync_channel(1);
        let (ready_tx, ready_rx) = mpsc::sync_channel(1);
        let state = shared.clone();
        let profile = limits.clone();
        let handle = thread::Builder::new()
            .name("native-supervisor".into())
            .spawn(move || {
                let initial = Actor::spawn(&executable, &profile, state.clone(), hold_verify);
                let mut actor = match initial {
                    Ok(actor) => {
                        let _ = ready_tx.send(Ok(()));
                        Some(actor)
                    }
                    Err(error) => {
                        let _ = ready_tx.send(Err(error));
                        return;
                    }
                };
                supervisor_loop(&receive, &state, &executable, &profile, &mut actor);
            })
            .map_err(|_| Fault::Backend)?;
        let status = ready_rx.recv_timeout(Duration::from_millis(limits.setup_wall_ms + 3000));
        match status {
            Ok(Ok(())) => Ok(Self {
                shared,
                send,
                thread: Mutex::new(Some(handle)),
                limits,
                binary_sha256,
                sequence: AtomicU64::new(1),
            }),
            other => {
                shared.stop.store(true, Ordering::SeqCst);
                let _ = handle.join();
                Err(other.ok().and_then(Result::err).unwrap_or(Fault::Backend))
            }
        }
    }
    pub fn key(&self) -> Result<Value, Fault> {
        self.shared
            .key
            .read()
            .map_err(|_| Fault::Backend)?
            .clone()
            .ok_or(Fault::KeyUnavailable)
    }
    pub fn descriptor(&self) -> Value {
        json!({"profile":"linux-rlimit-resident-native-v1","supported":true,"limits":self.limits,
            "cpuHardSeconds":self.limits.lifetime_cpu_seconds+1,"addressSpaceScope":"per-process virtual memory",
            "cpuScope":"cumulative resident worker lifetime, including setup","activeProcesses":1,"queuedJobs":0,
            "workerBinarySha256":self.binary_sha256,"parentDeathSignal":"SIGKILL","processGroupCleanup":true,
            "subreaper":true,"coreBytes":0,"fileDescriptors":32,"rayonThreads":1,
            "sandbox":false,"privatePacketTransport":false})
    }
    pub fn observations(&self) -> Vec<Value> {
        self.shared
            .observations
            .lock()
            .unwrap()
            .records
            .iter()
            .cloned()
            .collect()
    }
    /// The ring's retention window: how many records were produced and evicted,
    /// so a consumer can tell a gap from a missing record.
    pub fn observation_window(&self) -> Value {
        let ring = self.shared.observations.lock().unwrap();
        json!({"capacity":OBSERVATION_RING,"nextSequence":ring.next,"evicted":ring.evicted,
            "firstRetainedSequence":ring.records.front().map(|r|r["observationSequence"].clone())})
    }
    pub fn is_busy(&self) -> bool {
        self.shared.busy.load(Ordering::SeqCst)
    }
    pub fn activity(&self) -> Value {
        self.shared.activity.lock().unwrap().clone()
    }
    pub fn shutdown(&self) {
        self.shared.stop.store(true, Ordering::SeqCst);
        if let Some(handle) = self.thread.lock().unwrap().take() {
            let _ = handle.join();
        }
    }
    pub async fn execute(
        &self,
        op: Operation,
        lease: Instant,
        control: Control,
        permit: Option<OwnedSemaphorePermit>,
    ) -> Result<Value, Fault> {
        let _cancel = control.guard();
        if self.shared.stop.load(Ordering::SeqCst)
            || self
                .shared
                .busy
                .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
                .is_err()
        {
            return Err(Fault::Backend);
        }
        let (tx, rx) = tokio::sync::oneshot::channel();
        let job = Job {
            id: self.sequence.fetch_add(1, Ordering::SeqCst),
            op,
            deadline: deadline(&self.limits, lease),
            control,
            result: tx,
            _busy: Busy(self.shared.clone()),
            _native_permit: permit,
        };
        self.send.try_send(job).map_err(|_| Fault::Backend)?;
        rx.await.map_err(|_| Fault::Backend)?
    }
}
impl Drop for Supervisor {
    fn drop(&mut self) {
        self.shutdown();
    }
}

fn supervisor_loop(
    receive: &Receiver<Job>,
    shared: &Arc<Shared>,
    binary: &Path,
    limits: &Limits,
    actor: &mut Option<Actor>,
) {
    while !shared.stop.load(Ordering::SeqCst) {
        let job = match receive.recv_timeout(Duration::from_millis(10)) {
            Ok(job) => job,
            Err(mpsc::RecvTimeoutError::Timeout) => continue,
            Err(_) => break,
        };
        let started = Instant::now();
        if actor.is_none() {
            *actor = Actor::spawn(binary, limits, shared.clone(), false).ok();
        }
        let key_before = shared.key.read().unwrap().clone();
        let (result, native_started, native_finished, pid, snapshot, ipc) =
            if let Some(worker) = actor.as_mut() {
                worker.native_started = false;
                worker.native_finished = false;
                let result = worker.exchange(job.id, &job.op, job.deadline, &job.control);
                (
                    result,
                    worker.native_started,
                    worker.native_finished,
                    worker.pid(),
                    proc_observation(worker.pid()),
                    worker.ipc_measurement(),
                )
            } else {
                (
                    Err(Fault::Backend),
                    false,
                    false,
                    0,
                    Value::Null,
                    Value::Null,
                )
            };
        let failed = result.is_err();
        let exit = if failed {
            actor
                .take()
                .map(|mut worker| worker.cleanup())
                .unwrap_or(Value::Null)
        } else {
            Value::Null
        };
        shared.record(json!({"jobId":job.id,"pid":pid,"key":key_before,"nativeStarted":native_started,
            "nativeFinished":native_finished,"wallSeconds":started.elapsed().as_secs_f64(),
            "result":match &result{Ok(_)=>"completed",Err(Fault::Deadline)=>"deadline_exceeded",Err(_)=>"backend_unavailable"},
            "cancellation":job.control.reason(),"processObservation":snapshot,"exit":exit,
            "ipcMeasurement":ipc,
            "lastEvent":shared.activity.lock().unwrap().clone(),
            "resourceFixture":matches_probe(&job.op)}));
        *shared.activity.lock().unwrap() = Value::Null;
        // A failed worker's key is never reused. Reinitialize before releasing
        // admission; failure to initialize remains unavailable, not a fallback.
        if failed && !shared.stop.load(Ordering::SeqCst) {
            *actor = Actor::spawn(binary, limits, shared.clone(), false).ok();
        }
        // Cleanup/rekey has finished. Release admission before waking a caller
        // that may immediately submit a recovery proof.
        drop(job._native_permit);
        drop(job._busy);
        let _ = job.result.send(result);
    }
    if let Some(mut worker) = actor.take() {
        let pid = worker.pid();
        let exit = worker.cleanup();
        shared.record(json!({"event":"supervisor_shutdown","pid":pid,"exit":exit}));
    }
}
fn matches_probe(op: &Operation) -> bool {
    #[cfg(feature = "resource-conformance")]
    if matches!(op, Operation::Probe { .. }) {
        return true;
    }
    let _ = op;
    false
}

struct Actor {
    child: Option<Child>,
    input: Counted<ChildStdin>,
    output: Counted<ChildStdout>,
    shared: Arc<Shared>,
    native_started: bool,
    native_finished: bool,
}
impl Actor {
    fn spawn(
        binary: &Path,
        limits: &Limits,
        shared: Arc<Shared>,
        hold: bool,
    ) -> Result<Self, Fault> {
        let parent = std::process::id() as libc::pid_t;
        let memory = limits.address_space_bytes;
        let cpu = limits.lifetime_cpu_seconds;
        let mut command = Command::new(binary);
        command.arg("--native-worker");
        if hold {
            command.arg("--hold-verify-response");
        }
        command
            .env_clear()
            .env("RAYON_NUM_THREADS", "1")
            .env("OMP_NUM_THREADS", "1")
            .current_dir("/")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        // Only async-signal-safe syscalls in the post-fork/pre-exec closure.
        unsafe {
            command.pre_exec(move || {
                if libc::setpgid(0, 0) != 0
                    || libc::prctl(libc::PR_SET_PDEATHSIG, libc::SIGKILL, 0, 0, 0) != 0
                    || libc::getppid() != parent
                    || libc::prctl(libc::PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0) != 0
                {
                    return Err(io::Error::last_os_error());
                }
                for (resource, soft, hard) in [
                    (libc::RLIMIT_AS, memory, memory),
                    (libc::RLIMIT_CPU, cpu, cpu + 1),
                    (libc::RLIMIT_CORE, 0, 0),
                    (libc::RLIMIT_NOFILE, 32, 32),
                ] {
                    if libc::setrlimit(
                        resource,
                        &libc::rlimit {
                            rlim_cur: soft,
                            rlim_max: hard,
                        },
                    ) != 0
                    {
                        return Err(io::Error::last_os_error());
                    }
                }
                Ok(())
            });
        }
        let mut child = command.spawn().map_err(|_| Fault::Unsupported)?;
        let input = child.stdin.take().ok_or(Fault::Backend)?;
        let output = child.stdout.take().ok_or(Fault::Backend)?;
        let mut worker = Self {
            child: Some(child),
            input: Counted::new(input),
            output: Counted::new(output),
            shared,
            native_started: false,
            native_finished: false,
        };
        nonblocking(worker.input.inner.as_raw_fd())?;
        nonblocking(worker.output.inner.as_raw_fd())?;
        let control = Control::default();
        let hello = worker.read_frame(
            Instant::now() + Duration::from_millis(limits.setup_wall_ms),
            &control,
        )?;
        let expected = json!({"addressSpaceBytes":memory,"cpuSoftSeconds":cpu,"cpuHardSeconds":cpu+1,
            "coreBytes":0,"fileDescriptors":32,"parentDeathSignal":libc::SIGKILL,"noNewPrivileges":1});
        if hello["kind"] != "ready"
            || hello["pid"] != worker.pid()
            || hello["pgid"] != worker.pid()
            || hello["limits"] != expected
            || !validate("Key", &hello["key"])
        {
            return Err(Fault::Unsupported);
        }
        *worker.shared.key.write().unwrap() = Some(hello["key"].clone());
        worker.shared.record(json!({"event":"worker_ready","pid":worker.pid(),"limits":hello["limits"],"key":hello["key"],
            "ipcMeasurement":worker.ipc_measurement()}));
        Ok(worker)
    }
    fn pid(&self) -> u32 {
        self.child.as_ref().map_or(0, Child::id)
    }
    fn ipc_measurement(&self) -> Value {
        json!({"supervisorToWorkerBytes":self.input.observed_bytes(),"workerToSupervisorBytes":self.output.observed_bytes(),
            "scope":"successful_parent_pipe_io_including_frame_prefixes",
            "delivery":"worker_consumption_not_established_by_write"})
    }
    fn check(&self, end: Instant, control: &Control) -> Result<(), Fault> {
        if self.shared.stop.load(Ordering::SeqCst) {
            control.cancel(Cancellation::Shutdown);
            return Err(Fault::Backend);
        }
        if control.reason().is_some() {
            return Err(Fault::Backend);
        }
        if Instant::now() >= end {
            control.cancel(Cancellation::Deadline);
            return Err(Fault::Deadline);
        }
        Ok(())
    }
    fn io(
        &mut self,
        bytes: &mut [u8],
        writing: bool,
        end: Instant,
        control: &Control,
    ) -> Result<(), Fault> {
        let mut offset = 0;
        while offset < bytes.len() {
            self.check(end, control)?;
            let result = if writing {
                self.input.write(&bytes[offset..])
            } else {
                self.output.read(&mut bytes[offset..])
            };
            match result {
                Ok(0) => return Err(Fault::Backend),
                Ok(n) => offset += n,
                Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
                Err(e) if e.kind() == io::ErrorKind::WouldBlock => {
                    let fd = if writing {
                        self.input.inner.as_raw_fd()
                    } else {
                        self.output.inner.as_raw_fd()
                    };
                    let mut poll = libc::pollfd {
                        fd,
                        events: if writing { libc::POLLOUT } else { libc::POLLIN },
                        revents: 0,
                    };
                    if unsafe { libc::poll(&mut poll, 1, POLL_MS) } < 0
                        && io::Error::last_os_error().kind() != io::ErrorKind::Interrupted
                    {
                        return Err(Fault::Backend);
                    }
                }
                Err(_) => return Err(Fault::Backend),
            }
        }
        Ok(())
    }
    fn read_frame(&mut self, end: Instant, control: &Control) -> Result<Value, Fault> {
        let mut prefix = [0u8; 4];
        self.io(&mut prefix, false, end, control)?;
        let length = u32::from_be_bytes(prefix) as usize;
        if length == 0 || length > FRAME {
            return Err(Fault::Internal);
        }
        let mut payload = vec![0; length];
        self.io(&mut payload, false, end, control)?;
        serde_json::from_slice(&payload).map_err(|_| Fault::Internal)
    }
    fn exchange(
        &mut self,
        id: u64,
        op: &Operation,
        end: Instant,
        control: &Control,
    ) -> Result<Value, Fault> {
        // Setup and each operation have separate observations. Even a partial
        // read/write before cancellation or malformed-frame rejection is kept.
        self.input.reset();
        self.output.reset();
        let mut frame =
            serde_json::to_vec(&json!({"id":id,"operation":op})).map_err(|_| Fault::Internal)?;
        if frame.len() > FRAME {
            return Err(Fault::Validation);
        }
        let mut prefix = (frame.len() as u32).to_be_bytes();
        self.io(&mut prefix, true, end, control)?;
        self.io(&mut frame, true, end, control)?;
        loop {
            let response = self.read_frame(end, control)?;
            if response["id"] != id {
                return Err(Fault::Internal);
            }
            match response["kind"].as_str() {
                Some("native_started") => self.native_started = true,
                Some("native_finished") => self.native_finished = true,
                #[cfg(feature = "resource-conformance")]
                Some("native_progress") => self.native_started = true,
                Some("probe_started") => {}
                Some("result") => {
                    return if let Some(code) = response["error"].as_str() {
                        Err(fault_from_code(code))
                    } else {
                        Ok(response["value"].clone())
                    }
                }
                _ => return Err(Fault::Internal),
            }
            *self.shared.activity.lock().unwrap() = json!({"jobId":id,"pid":self.pid(),"nativeStarted":self.native_started,
                "nativeFinished":self.native_finished,"event":response["kind"],"descendantPid":response["descendantPid"],
                "nativeVerified":response["nativeVerified"],"probe":response["probe"],
                "genuineProofsCompleted":response["genuineProofsCompleted"],"nativeCallInProgress":response["nativeCallInProgress"]});
        }
    }
    fn cleanup(&mut self) -> Value {
        let Some(child) = self.child.take() else {
            return Value::Null;
        };
        *self.shared.key.write().unwrap() = None;
        let pid = child.id() as libc::pid_t;
        // Kill before reaping: the unreaped leader reserves the process-group
        // identifier, avoiding accidental signalling after PID reuse.
        unsafe {
            libc::kill(-pid, libc::SIGKILL);
            libc::kill(pid, libc::SIGKILL);
        }
        let mut status = 0;
        let mut usage: libc::rusage = unsafe { std::mem::zeroed() };
        let reaped = loop {
            let r = unsafe { libc::wait4(pid, &mut status, 0, &mut usage) };
            if r == pid {
                break true;
            }
            if r < 0 && io::Error::last_os_error().kind() == io::ErrorKind::Interrupted {
                continue;
            }
            break false;
        };
        let mut descendants = Vec::new();
        let mut group_reaped = false;
        // Group-scoped wait reaps adopted descendants. No unrelated child is
        // consumed. Admission is retained until cleanup completes.
        loop {
            let mut child_status = 0;
            let r = unsafe { libc::waitpid(-pid, &mut child_status, libc::WNOHANG) };
            if r > 0 {
                descendants.push(r);
                continue;
            }
            if r < 0 && io::Error::last_os_error().raw_os_error() == Some(libc::ECHILD) {
                group_reaped = true;
                break;
            }
            if r < 0 && io::Error::last_os_error().kind() != io::ErrorKind::Interrupted {
                break;
            }
            thread::sleep(Duration::from_millis(2));
        }
        if !reaped || !group_reaped {
            self.shared.stop.store(true, Ordering::SeqCst);
        }
        json!({"reaped":reaped,"cleanupComplete":reaped&&group_reaped,"pid":pid,"signal":if libc::WIFSIGNALED(status){Some(libc::WTERMSIG(status))}else{None},
            "exitCode":if libc::WIFEXITED(status){Some(libc::WEXITSTATUS(status))}else{None},
            "userCpuSeconds":usage.ru_utime.tv_sec as f64+usage.ru_utime.tv_usec as f64/1e6,
            "systemCpuSeconds":usage.ru_stime.tv_sec as f64+usage.ru_stime.tv_usec as f64/1e6,
            "maximumResidentSetBytes":usage.ru_maxrss*1024,"descendantsReaped":descendants})
    }
}
impl Drop for Actor {
    fn drop(&mut self) {
        self.cleanup();
    }
}
fn nonblocking(fd: RawFd) -> Result<(), Fault> {
    let flags = unsafe { libc::fcntl(fd, libc::F_GETFL) };
    if flags < 0 || unsafe { libc::fcntl(fd, libc::F_SETFL, flags | libc::O_NONBLOCK) } < 0 {
        return Err(Fault::Unsupported);
    }
    Ok(())
}
fn proc_observation(pid: u32) -> Value {
    let Ok(text) = std::fs::read_to_string(format!("/proc/{pid}/status")) else {
        return Value::Null;
    };
    let mut values = serde_json::Map::new();
    for line in text.lines() {
        let mut parts = line.split_whitespace();
        if let Some(name @ ("VmPeak:" | "VmHWM:" | "VmRSS:" | "VmSize:" | "Threads:")) =
            parts.next()
        {
            if let Some(value) = parts.next().and_then(|v| v.parse::<u64>().ok()) {
                values.insert(
                    name.trim_end_matches(':').into(),
                    json!(if name == "Threads:" {
                        value
                    } else {
                        value * 1024
                    }),
                );
            }
        }
    }
    Value::Object(values)
}
fn fault_from_code(code: &str) -> Fault {
    match code {
        "statement_mismatch" => Fault::Statement,
        "artifact_mismatch" => Fault::Artifact,
        "validation_failed" => Fault::Validation,
        "unsupported_relation" => Fault::Unsupported,
        _ => Fault::Backend,
    }
}

fn write_frame(output: &mut impl Write, value: &Value) -> io::Result<()> {
    let bytes = serde_json::to_vec(value)?;
    if bytes.is_empty() || bytes.len() > FRAME {
        return Err(io::Error::other("frame bound"));
    }
    output.write_all(&(bytes.len() as u32).to_be_bytes())?;
    output.write_all(&bytes)?;
    output.flush()
}
fn observed_limits() -> io::Result<Value> {
    let get = |resource| -> io::Result<libc::rlimit> {
        let mut value = libc::rlimit {
            rlim_cur: 0,
            rlim_max: 0,
        };
        if unsafe { libc::getrlimit(resource, &mut value) } != 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(value)
    };
    let memory = get(libc::RLIMIT_AS)?;
    let cpu = get(libc::RLIMIT_CPU)?;
    let core = get(libc::RLIMIT_CORE)?;
    let files = get(libc::RLIMIT_NOFILE)?;
    if memory.rlim_cur != memory.rlim_max
        || core.rlim_cur != core.rlim_max
        || files.rlim_cur != files.rlim_max
    {
        return Err(io::Error::other("unequal hard limit"));
    }
    let mut death = 0;
    if unsafe { libc::prctl(libc::PR_GET_PDEATHSIG, &mut death, 0, 0, 0) } != 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(
        json!({"addressSpaceBytes":memory.rlim_cur,"cpuSoftSeconds":cpu.rlim_cur,"cpuHardSeconds":cpu.rlim_max,
        "coreBytes":core.rlim_cur,"fileDescriptors":files.rlim_cur,"parentDeathSignal":death,
        "noNewPrivileges":unsafe{libc::prctl(libc::PR_GET_NO_NEW_PRIVS,0,0,0,0)}}),
    )
}

fn verify_value(native: &NativeContext, statement: &Value, proof: &Value) -> Result<Value, Fault> {
    let bytes = proof["bytes"]
        .as_str()
        .and_then(|s| STANDARD.decode(s).ok())
        .ok_or(Fault::Artifact)?;
    if bytes.len() != 128 || !validate("Proof", proof) {
        return Err(Fault::Artifact);
    }
    native
        .verify(statement, &bytes)
        .map(|verified| json!({"verified":verified}))
}

/// Private stdin/stdout IPC carries the existing statement and Proof objects;
/// it defines no alternate cryptographic statement serialization.
pub fn run_worker(hold_verify: bool) -> Result<(), Box<dyn std::error::Error>> {
    if hold_verify && !cfg!(feature = "resource-conformance") {
        return Err("conformance feature unavailable".into());
    }
    let limits = observed_limits()?;
    if limits["parentDeathSignal"] != libc::SIGKILL || limits["noNewPrivileges"] != 1 {
        return Err("enforcement unavailable".into());
    }
    let native = NativeContext::setup().map_err(|_| "native setup failed")?;
    let mut input = io::stdin().lock();
    let mut output = io::stdout().lock();
    write_frame(
        &mut output,
        &json!({"kind":"ready","pid":std::process::id(),"pgid":unsafe{libc::getpgrp()},"key":native.key(),"limits":limits}),
    )?;
    loop {
        let mut prefix = [0u8; 4];
        match input.read_exact(&mut prefix) {
            Ok(()) => {}
            Err(e) if e.kind() == io::ErrorKind::UnexpectedEof => return Ok(()),
            Err(e) => return Err(e.into()),
        }
        let length = u32::from_be_bytes(prefix) as usize;
        if length == 0 || length > FRAME {
            return Err("frame bound".into());
        }
        let mut bytes = vec![0; length];
        input.read_exact(&mut bytes)?;
        #[derive(Deserialize)]
        #[serde(deny_unknown_fields)]
        struct Request {
            id: u64,
            operation: Operation,
        }
        let request: Request = serde_json::from_slice(&bytes)?;
        let id = request.id;
        #[cfg(feature = "resource-conformance")]
        if let Operation::Probe { name } = request.operation {
            write_frame(&mut output, &json!({"kind":"probe_started","id":id}))?;
            run_probe(&name, &mut output, id)?;
            continue;
        }
        write_frame(&mut output, &json!({"kind":"native_started","id":id}))?;
        let is_verify = matches!(request.operation, Operation::Verify { .. });
        let result = match request.operation {
            Operation::Prove { statement } => native.prove(&statement),
            Operation::Verify { statement, proof } => verify_value(&native, &statement, &proof),
            #[cfg(feature = "resource-conformance")]
            Operation::RepeatGenuine {
                statement,
                proof,
                iterations,
            } => (|| -> Result<Value, Fault> {
                if !(2..=512).contains(&iterations) {
                    return Err(Fault::Unsupported);
                }
                let first = verify_value(&native, &statement, &proof)?;
                if first["verified"] != true {
                    return Ok(first);
                }
                for completed in 0..iterations {
                    write_frame(&mut output,&json!({"kind":"native_progress","id":id,
                        "nativeVerified":true,"genuineProofsCompleted":completed,"nativeCallInProgress":true}))
                        .map_err(|_|Fault::Backend)?;
                    let actual = native.prove(&statement)?;
                    if verify_value(&native, &statement, &actual)?["verified"] != true {
                        return Err(Fault::Internal);
                    }
                }
                Ok(json!({"verified":true,"genuineProofsCompleted":iterations}))
            })(),
            #[cfg(feature = "resource-conformance")]
            Operation::Probe { .. } => unreachable!(),
        };
        let observed = result
            .as_ref()
            .ok()
            .and_then(|v| v.get("verified"))
            .cloned()
            .unwrap_or(Value::Null);
        write_frame(
            &mut output,
            &json!({"kind":"native_finished","id":id,"nativeVerified":observed}),
        )?;
        if is_verify && hold_verify {
            loop {
                thread::sleep(Duration::from_millis(10));
            }
        }
        let value = match result {
            Ok(value) => json!({"kind":"result","id":id,"value":value}),
            Err(fault) => json!({"kind":"result","id":id,"error":fault.code()}),
        };
        write_frame(&mut output, &value)?;
    }
}

#[cfg(feature = "resource-conformance")]
fn run_probe(
    name: &str,
    output: &mut impl Write,
    id: u64,
) -> Result<(), Box<dyn std::error::Error>> {
    match name {
        "sleep" => loop {
            thread::sleep(Duration::from_millis(10));
        },
        "cpu" => loop {
            std::hint::black_box(713u64.wrapping_mul(713));
        },
        "cpu_ignore_soft" => {
            unsafe {
                libc::signal(libc::SIGXCPU, libc::SIG_IGN);
            }
            loop {
                std::hint::black_box(713u64.wrapping_mul(713));
            }
        }
        "memory" => {
            let limits = observed_limits()?;
            let small = unsafe {
                libc::mmap(
                    std::ptr::null_mut(),
                    4096,
                    libc::PROT_READ | libc::PROT_WRITE,
                    libc::MAP_PRIVATE | libc::MAP_ANONYMOUS,
                    -1,
                    0,
                )
            };
            if small == libc::MAP_FAILED {
                return Err("control allocation unavailable".into());
            }
            unsafe {
                std::ptr::write_volatile(small.cast::<u8>(), 1);
                libc::munmap(small, 4096);
            }
            let length = limits["addressSpaceBytes"].as_u64().unwrap() as usize + 4096;
            let p = unsafe {
                libc::mmap(
                    std::ptr::null_mut(),
                    length,
                    libc::PROT_READ | libc::PROT_WRITE,
                    libc::MAP_PRIVATE | libc::MAP_ANONYMOUS,
                    -1,
                    0,
                )
            };
            if p != libc::MAP_FAILED {
                unsafe {
                    libc::munmap(p, length);
                }
                return Err("memory limit not enforced".into());
            }
            if io::Error::last_os_error().raw_os_error() != Some(libc::ENOMEM) {
                return Err("unexpected allocation failure".into());
            }
            write_frame(
                output,
                &json!({"kind":"probe_started","id":id,"probe":{"withinLimitMappedBytes":4096,
                "overLimitRequestedBytes":length,"errno":libc::ENOMEM}}),
            )?;
            // Exact observed ENOMEM, then terminate the resource fixture. No
            // fabricated FZKML result or assertion of a natural prover OOM.
            std::process::exit(73);
        }
        "descendant" => {
            let child = unsafe { libc::fork() };
            if child < 0 {
                return Err(io::Error::last_os_error().into());
            }
            if child == 0 {
                loop {
                    unsafe {
                        libc::pause();
                    }
                }
            }
            write_frame(
                output,
                &json!({"kind":"probe_started","id":id,"descendantPid":child}),
            )?;
            loop {
                thread::sleep(Duration::from_millis(10));
            }
        }
        "oversized_frame" => {
            output.write_all(&((FRAME + 1) as u32).to_be_bytes())?;
            output.flush()?;
            loop {
                thread::sleep(Duration::from_millis(10));
            }
        }
        "wrong_response_id" => {
            write_frame(output, &json!({"kind":"result","id":id+1,"value":true}))?
        }
        _ => return Err("unsupported resource fixture".into()),
    }
    Ok(())
}

#[cfg(test)]
mod observation_ring_tests {
    use super::*;

    fn shared() -> Shared {
        Shared {
            stop: AtomicBool::new(false),
            busy: AtomicBool::new(false),
            key: RwLock::new(None),
            observations: Mutex::new(Ring::default()),
            activity: Mutex::new(Value::Null),
        }
    }

    #[test]
    fn producer_sequence_is_stable_across_eviction() {
        let shared = shared();
        for i in 0..10u64 {
            shared.record(json!({"jobId":i}));
        }
        let early: Vec<Value> = shared
            .observations
            .lock()
            .unwrap()
            .records
            .iter()
            .cloned()
            .collect();
        for i in 10..(OBSERVATION_RING as u64 + 6) {
            shared.record(json!({"jobId":i}));
        }
        let ring = shared.observations.lock().unwrap();
        assert_eq!(ring.records.len(), OBSERVATION_RING);
        assert_eq!((ring.next, ring.evicted), (OBSERVATION_RING as u64 + 6, 6));
        // Position 0 now holds a different record, but every record keeps the
        // sequence it was produced with; an index-derived id would collide here.
        assert_eq!(ring.records[0]["observationSequence"], 6);
        for (position, record) in ring.records.iter().enumerate() {
            assert_eq!(record["observationSequence"], json!(position as u64 + 6));
            assert_eq!(record["jobId"], record["observationSequence"]);
        }
        for record in early
            .iter()
            .filter(|r| r["observationSequence"].as_u64().unwrap() >= 6)
        {
            let seq = record["observationSequence"].as_u64().unwrap() as usize;
            assert_eq!(&ring.records[seq - 6], record);
        }
    }
}
