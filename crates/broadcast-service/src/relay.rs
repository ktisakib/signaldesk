use crate::{invalid, process, settings, ApiError, ApiResult, AppState, PendingUpload};
use axum::{
    extract::State,
    http::StatusCode,
    routing::{get, post},
    Json, Router,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{path::Path, process::Stdio, sync::Arc, time::Duration};
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader},
    sync::{watch, Mutex},
    task::JoinHandle,
};

const CONFIG_FILE: &str = "relay.json";
const DEFAULT_ACCOUNT_URL: &str = "https://tv.pressmos.com";

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SavedConfig {
    channel_name: String,
    host: String,
    port: u16,
    viewer_url: String,
    stream_key: String,
    #[serde(default)]
    device_token: Option<String>,
    #[serde(default)]
    device_id: Option<String>,
    #[serde(default)]
    account_name: Option<String>,
    #[serde(default)]
    account_email: Option<String>,
}

impl SavedConfig {
    fn validate(&self) -> Result<(), ApiError> {
        if !valid_channel(&self.channel_name) {
            return Err(invalid(
                "Use a channel ID with 1–64 lowercase letters, digits or hyphens",
            ));
        }
        if self.host.is_empty()
            || self.host.len() > 253
            || !self
                .host
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'-'))
            || self.port == 0
        {
            return Err(invalid(
                "Enter a relay IPv4 address or DNS hostname and valid SRT port",
            ));
        }
        let url = reqwest::Url::parse(&self.viewer_url)
            .map_err(|_| invalid("Enter the relay HTTP or HTTPS base URL"))?;
        if !matches!(url.scheme(), "http" | "https")
            || url.host_str().is_none()
            || !url.username().is_empty()
            || url.password().is_some()
            || url.query().is_some()
            || url.fragment().is_some()
            || url.path() != "/"
        {
            return Err(invalid(
                "Viewer URL must be an HTTP or HTTPS origin without a path",
            ));
        }
        if !(16..=79).contains(&self.stream_key.len())
            || !self
                .stream_key
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_'))
        {
            return Err(invalid(
                "Paste the channel publishing key supplied by the relay administrator",
            ));
        }
        if self.device_token.is_some() != self.device_id.is_some()
            || self
                .device_token
                .as_ref()
                .is_some_and(|t| t.len() != 64 || !t.bytes().all(|b| b.is_ascii_hexdigit()))
            || self
                .device_id
                .as_ref()
                .is_some_and(|id| uuid::Uuid::parse_str(id).is_err())
        {
            return Err(invalid("Invalid licensed device profile"));
        }
        Ok(())
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct PublicConfig {
    pub(super) channel_name: String,
    pub(super) configured: bool,
    pub(super) host: String,
    pub(super) port: u16,
    pub(super) viewer_url: String,
    pub(super) account_name: Option<String>,
    pub(super) account_email: Option<String>,
}

fn is_ip_host(value: &str) -> bool {
    let clean = value.trim().trim_matches(|c| c == '[' || c == ']');
    !clean.is_empty() && clean.parse::<std::net::IpAddr>().is_ok()
}

fn redact_public_host(host: &str) -> String {
    if host.is_empty() {
        String::new()
    } else if is_ip_host(host) {
        "protected-relay".into()
    } else {
        host.to_string()
    }
}

fn redact_viewer_url(raw: &str) -> String {
    if raw.is_empty() {
        return String::new();
    }
    match reqwest::Url::parse(raw) {
        Ok(url) if url.host_str().is_some_and(is_ip_host) => String::new(),
        Ok(_) => raw.to_string(),
        Err(_) => String::new(),
    }
}

impl From<Option<&SavedConfig>> for PublicConfig {
    fn from(config: Option<&SavedConfig>) -> Self {
        Self {
            channel_name: config.map(|c| c.channel_name.clone()).unwrap_or_default(),
            configured: config.is_some(),
            host: config
                .map(|c| redact_public_host(&c.host))
                .unwrap_or_default(),
            port: config.map(|c| c.port).unwrap_or(8890),
            viewer_url: config
                .map(|c| redact_viewer_url(&c.viewer_url))
                .unwrap_or_default(),
            account_name: config.and_then(|c| c.account_name.clone()),
            account_email: config.and_then(|c| c.account_email.clone()),
        }
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct RelayStatus {
    state: &'static str,
    channel_name: String,
    started_at: Option<String>,
    error: Option<&'static str>,
}

impl Default for RelayStatus {
    fn default() -> Self {
        Self {
            state: "idle",
            channel_name: String::new(),
            started_at: None,
            error: None,
        }
    }
}

#[derive(Default)]
struct RelayRuntime {
    status: RelayStatus,
    stop: Option<watch::Sender<bool>>,
    task: Option<JoinHandle<()>>,
}

#[derive(Clone)]
struct PendingLogin {
    session_id: String,
    poll_token: String,
    server_url: String,
}

#[derive(Default)]
pub(super) struct RemoteRelay {
    runtime: Mutex<RelayRuntime>,
    pending_login: Mutex<Option<PendingLogin>>,
}

impl RemoteRelay {
    pub(super) async fn is_active(&self) -> bool {
        self.runtime.lock().await.stop.is_some()
    }

    pub(super) async fn reset_idle_status(&self) {
        let mut runtime = self.runtime.lock().await;
        if runtime.stop.is_none() {
            runtime.status = RelayStatus::default();
        }
    }
}

fn storage_error() -> ApiError {
    ApiError(
        StatusCode::INTERNAL_SERVER_ERROR,
        "Cannot access the saved relay server connection".into(),
    )
}

async fn load_at(path: &Path) -> Result<Option<SavedConfig>, ApiError> {
    match tokio::fs::metadata(path).await {
        Ok(metadata) if metadata.len() > 4096 => return Err(storage_error()),
        Ok(_) => {}
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(_) => return Err(storage_error()),
    }
    let bytes = tokio::fs::read(path).await.map_err(|_| storage_error())?;
    let config: SavedConfig = serde_json::from_slice(&bytes).map_err(|_| storage_error())?;
    config.validate().map_err(|_| storage_error())?;
    Ok(Some(config))
}

pub(super) async fn legacy_channel_name(home: &Path) -> Option<String> {
    load_at(&home.join(CONFIG_FILE))
        .await
        .ok()
        .flatten()
        .map(|c| c.channel_name)
        .filter(|name| valid_channel(name))
}

async fn load(home: &Path, channel_id: &str) -> Result<Option<SavedConfig>, ApiError> {
    let path = crate::channel_dir(home, channel_id)?.join(CONFIG_FILE);
    load_at(&path).await
}

pub(super) async fn public_info_for_channel(home: &Path, channel_id: &str) -> PublicConfig {
    let config = load(home, channel_id).await.ok().flatten();
    PublicConfig::from(config.as_ref())
}

async fn save(home: &Path, channel_id: &str, config: &SavedConfig) -> Result<(), ApiError> {
    let dir = crate::channel_dir(home, channel_id)?;
    tokio::fs::create_dir_all(&dir)
        .await
        .map_err(|_| storage_error())?;
    let temporary = dir.join(format!(
        ".relay-{}-{}.tmp",
        std::process::id(),
        chrono::Utc::now().timestamp_micros()
    ));
    let mut options = tokio::fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    options.mode(0o600);
    let file = options
        .open(&temporary)
        .await
        .map_err(|_| storage_error())?;
    let mut pending = PendingUpload {
        path: temporary.clone(),
        keep: false,
    };
    let mut file = file;
    let bytes = serde_json::to_vec(config).map_err(|_| storage_error())?;
    file.write_all(&bytes).await.map_err(|_| storage_error())?;
    file.sync_all().await.map_err(|_| storage_error())?;
    drop(file);
    tokio::fs::rename(temporary, dir.join(CONFIG_FILE))
        .await
        .map_err(|_| storage_error())?;
    pending.keep = true;
    Ok(())
}

async fn get_config(State(state): State<Arc<AppState>>) -> ApiResult<PublicConfig> {
    let channel_id = crate::active_channel_id(&state).await?;
    let config = load(&state.home, &channel_id).await?;
    Ok(Json(PublicConfig::from(config.as_ref())))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ConfigUpdate {
    channel_name: String,
    host: String,
    port: u16,
    viewer_url: String,
    stream_key: Option<String>,
    device_token: Option<String>,
    device_id: Option<String>,
    account_name: Option<String>,
    account_email: Option<String>,
    display_name: Option<String>,
}

async fn put_config(
    State(state): State<Arc<AppState>>,
    body: Result<Json<ConfigUpdate>, axum::extract::rejection::JsonRejection>,
) -> ApiResult<PublicConfig> {
    let Json(body) = body.map_err(|_| invalid("Invalid relay server connection fields"))?;
    let _action = state.actions.lock().await;
    let target_channel = body.channel_name.trim().to_string();
    let current_channel = crate::active_channel_id(&state).await?;
    if state.relay.runtime.lock().await.stop.is_some()
        || (target_channel != current_channel
            && (state.runtime.lock().await.stop.is_some() || state.youtube.is_active().await))
    {
        return Err(invalid(
            "Stop active broadcast and relay server before changing the connection",
        ));
    }
    let previous = if valid_channel(&target_channel) {
        load(&state.home, &target_channel).await?
    } else {
        None
    };
    let config = SavedConfig {
        channel_name: target_channel.clone(),
        host: body.host.trim().to_string(),
        port: body.port,
        viewer_url: body.viewer_url.trim().trim_end_matches('/').to_string(),
        stream_key: body
            .stream_key
            .map(|key| key.trim().to_string())
            .or_else(|| previous.as_ref().map(|config| config.stream_key.clone()))
            .ok_or_else(|| invalid("Paste a relay server stream key first"))?,
        device_token: body.device_token.or_else(|| {
            previous
                .as_ref()
                .filter(|c| c.channel_name == target_channel && c.host == body.host)
                .and_then(|c| c.device_token.clone())
        }),
        device_id: body.device_id.or_else(|| {
            previous
                .as_ref()
                .filter(|c| c.channel_name == target_channel && c.host == body.host)
                .and_then(|c| c.device_id.clone())
        }),
        account_name: body
            .account_name
            .map(|v| v.trim().chars().take(120).collect()),
        account_email: body
            .account_email
            .map(|v| v.trim().chars().take(160).collect()),
    };
    config.validate()?;
    if let Some(id) = &config.device_id {
        if id != &installation_id(&state.home).await? {
            return Err(invalid("This licensed profile belongs to another installation. Activate this computer's installation ID."));
        }
    }
    save(&state.home, &config.channel_name, &config).await?;
    crate::ensure_channel_context(
        &state.db,
        &config.channel_name,
        body.display_name.as_deref(),
    )
    .await?;
    if current_channel != config.channel_name {
        crate::set_active_channel_id(&state, &config.channel_name).await?;
        if let Some(mut server) = state.media_server.lock().await.take() {
            let _ = server.kill().await;
        }
        state.runtime.lock().await.status = crate::BroadcastStatus::default();
        state.youtube.reset_idle_status().await;
        crate::graphics::reload(&state).await?;
    }
    Ok(Json(PublicConfig::from(Some(&config))))
}

async fn clear_config(State(state): State<Arc<AppState>>) -> ApiResult<PublicConfig> {
    let _action = state.actions.lock().await;
    if state.relay.runtime.lock().await.stop.is_some() {
        return Err(invalid(
            "Stop sending to relay server before removing the connection",
        ));
    }
    let channel_id = crate::active_channel_id(&state).await?;
    let path = crate::channel_dir(&state.home, &channel_id)?.join(CONFIG_FILE);
    match tokio::fs::remove_file(path).await {
        Ok(()) => {}
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
        Err(_) => return Err(storage_error()),
    }
    state.relay.runtime.lock().await.status = RelayStatus::default();
    Ok(Json(PublicConfig::from(None)))
}

async fn get_status(State(state): State<Arc<AppState>>) -> ApiResult<RelayStatus> {
    Ok(Json(state.relay.runtime.lock().await.status.clone()))
}

async fn start(State(state): State<Arc<AppState>>) -> ApiResult<Value> {
    let _action = state.actions.lock().await;
    let protocols = tokio::time::timeout(
        Duration::from_secs(5),
        process("ffmpeg", &state.home)
            .args(["-hide_banner", "-protocols"])
            .output(),
    )
    .await
    .map_err(|_| invalid("FFmpeg protocol check timed out"))?
    .map_err(|_| invalid("FFmpeg is unavailable; install the desktop media tools"))?;
    if !String::from_utf8_lossy(&protocols.stdout)
        .lines()
        .any(|line| line.trim() == "srt")
    {
        return Err(invalid("This FFmpeg build lacks SRT. Install an SRT-enabled FFmpeg build (the Windows setup and Docker runtime include it)."));
    }
    let channel_id = crate::active_channel_id(&state).await?;
    let config = load(&state.home, &channel_id)
        .await?
        .ok_or_else(|| invalid("Connect a relay server channel first"))?;
    let port = settings(&state).await?.rtsp_port;
    let mut runtime = state.relay.runtime.lock().await;
    if runtime.stop.is_some() {
        return Err(invalid("The relay server output is already active"));
    }
    let (stop, receiver) = watch::channel(false);
    runtime.status = RelayStatus {
        state: "connecting",
        channel_name: config.channel_name.clone(),
        started_at: None,
        error: None,
    };
    runtime.stop = Some(stop);
    runtime.task = Some(tokio::spawn(relay(
        Arc::clone(&state),
        port,
        config,
        receiver,
    )));
    Ok(Json(json!({"ok": true})))
}

async fn stop_handler(State(state): State<Arc<AppState>>) -> ApiResult<Value> {
    let _action = state.actions.lock().await;
    stop(&state).await;
    Ok(Json(json!({"ok": true})))
}

pub(super) async fn stop(state: &AppState) {
    let task = {
        let mut runtime = state.relay.runtime.lock().await;
        if let Some(stop) = runtime.stop.take() {
            let _ = stop.send(true);
        }
        runtime.task.take()
    };
    if let Some(task) = task {
        let _ = task.await;
    }
    let mut runtime = state.relay.runtime.lock().await;
    runtime.status.state = "idle";
    runtime.status.started_at = None;
    runtime.status.error = None;
}

fn relay_args(port: u16, config: &SavedConfig) -> Vec<String> {
    let mut args: Vec<String> = [
        "-hide_banner",
        "-nostdin",
        "-loglevel",
        "warning",
        "-progress",
        "pipe:1",
        "-stats_period",
        "1",
        "-rtsp_transport",
        "tcp",
        "-timeout",
        "10000000",
        "-i",
    ]
    .into_iter()
    .map(String::from)
    .collect();
    args.push(format!("rtsp://127.0.0.1:{port}/live"));
    args.extend(
        [
            "-map",
            "0:v:0",
            "-map",
            "0:a:0",
            "-c",
            "copy",
            "-rw_timeout",
            "10000000",
            "-f",
            "mpegts",
        ]
        .into_iter()
        .map(String::from),
    );
    let proof = format!(
        "{}{}",
        crate::srt_auth::proof(&config.stream_key),
        config
            .device_token
            .as_ref()
            .map(|t| format!(".{t}"))
            .unwrap_or_default()
    );
    args.push(format!("srt://{}:{}?mode=caller&streamid=publish:streams/{}:{}:{}&passphrase={}&pbkeylen=32&pkt_size=1316&connect_timeout=5000", config.host, config.port, config.channel_name, config.channel_name, proof, config.stream_key));
    args
}

async fn relay(
    state: Arc<AppState>,
    port: u16,
    config: SavedConfig,
    mut stop: watch::Receiver<bool>,
) {
    while !*stop.borrow() {
        if state.runtime.lock().await.status.state != "live" {
            let mut runtime = state.relay.runtime.lock().await;
            runtime.status.state = "reconnecting";
            runtime.status.error = Some("Waiting for the local channel to resume");
            drop(runtime);
            tokio::select! { _ = stop.changed() => {}, _ = tokio::time::sleep(Duration::from_millis(500)) => {} }
            continue;
        }
        let child = process("ffmpeg", &state.home)
            .args(relay_args(port, &config))
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn();
        if let Ok(mut child) = child {
            let mut progress =
                BufReader::new(child.stdout.take().expect("piped FFmpeg progress")).lines();
            let mut progress_open = true;
            loop {
                tokio::select! {
                    _ = stop.changed() => { let _ = child.kill().await; break; },
                    _ = child.wait() => break,
                    line = progress.next_line(), if progress_open => {
                        match line {
                            Ok(Some(line)) if line.strip_prefix("out_time_us=").and_then(|value| value.parse::<i64>().ok()).is_some_and(|value| value > 0) => {
                                let mut runtime = state.relay.runtime.lock().await;
                                runtime.status.state = "live";
                                runtime.status.error = None;
                                runtime.status.started_at.get_or_insert_with(|| chrono::Utc::now().to_rfc3339());
                            },
                            Ok(Some(_)) => {},
                            _ => progress_open = false,
                        }
                    },
                    _ = tokio::time::sleep(Duration::from_millis(500)) => {
                        if state.runtime.lock().await.status.state != "live" {
                            let _ = child.kill().await;
                            break;
                        }
                    }
                }
            }
        }
        if *stop.borrow() {
            break;
        }
        let mut runtime = state.relay.runtime.lock().await;
        runtime.status.state = "reconnecting";
        runtime.status.error = Some("Relay output interrupted. Check the server address, UDP publishing port and channel credentials.");
        drop(runtime);
        tokio::select! { _ = stop.changed() => {}, _ = tokio::time::sleep(Duration::from_secs(3)) => {} }
    }
}

async fn test_connection(State(state): State<Arc<AppState>>) -> ApiResult<Value> {
    let channel_id = crate::active_channel_id(&state).await?;
    let config = load(&state.home, &channel_id)
        .await?
        .ok_or_else(|| invalid("Save a relay connection first"))?;
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(5))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| invalid("Cannot create relay connection"))?;
    let response = client
        .get(format!("{}/api/channels", config.viewer_url))
        .send()
        .await
        .map_err(|_| invalid("Cannot reach the relay web address. Check IP, port and firewall."))?;
    let value: Value = response
        .error_for_status()
        .map_err(|_| invalid("Relay returned an error"))?
        .json()
        .await
        .map_err(|_| invalid("This address is not a SignalDesk relay"))?;
    if !value["channels"]
        .as_array()
        .is_some_and(|items| items.iter().any(|v| v["id"] == config.channel_name))
    {
        return Err(invalid(
            "The assigned channel is not registered on this relay",
        ));
    }
    Ok(Json(
        json!({"ok":true,"message":"Relay reachable and channel registered. Start publishing to verify the SRT port and key."}),
    ))
}

// shortcut: copied installation data can clone identity; use OS-bound keys when hardware anti-cloning is required.
async fn installation_id(home: &Path) -> Result<String, ApiError> {
    let path = home.join("installation-id");
    match tokio::fs::read_to_string(&path).await {
        Ok(value) => {
            if uuid::Uuid::parse_str(value.trim()).is_ok() {
                return Ok(value.trim().into());
            }
            return Err(storage_error());
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
        Err(_) => return Err(storage_error()),
    }
    let id = uuid::Uuid::new_v4().to_string();
    match tokio::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&path)
        .await
    {
        Ok(mut file) => {
            file.write_all(id.as_bytes())
                .await
                .map_err(|_| storage_error())?;
            Ok(id)
        }
        Err(_) => Err(storage_error()),
    }
}
async fn device_id(State(state): State<Arc<AppState>>) -> ApiResult<Value> {
    let _action = state.actions.lock().await;
    Ok(Json(
        json!({"deviceId":installation_id(&state.home).await?}),
    ))
}

fn account_base_url() -> Result<String, ApiError> {
    let raw = std::env::var("SIGNALDESK_ACCOUNT_URL")
        .ok()
        .map(|s| s.trim().trim_end_matches('/').to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| DEFAULT_ACCOUNT_URL.to_string());
    let parsed = reqwest::Url::parse(&raw)
        .map_err(|_| invalid("Invalid web application sign-in address"))?;
    let loopback = parsed
        .host_str()
        .is_some_and(|h| h == "localhost" || h == "127.0.0.1");
    if parsed.scheme() != "https" && !(parsed.scheme() == "http" && loopback) {
        return Err(invalid("Web sign-in address must use HTTPS"));
    }
    Ok(raw)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct StartLoginReply {
    session_id: String,
    poll_token: String,
    login_url: String,
    expires_at: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct LoginProfile {
    channel_name: String,
    host: String,
    port: u16,
    viewer_url: String,
    stream_key: String,
    #[serde(default)]
    device_token: Option<String>,
    #[serde(default)]
    device_id: Option<String>,
    #[serde(default)]
    display_name: Option<String>,
}

#[derive(Deserialize)]
struct LoginAccount {
    name: String,
    email: String,
}

#[derive(Deserialize)]
struct PollLoginReply {
    status: String,
    profile: Option<LoginProfile>,
    profiles: Option<Vec<LoginProfile>>,
    account: Option<LoginAccount>,
    error: Option<String>,
}

async fn login_start(State(state): State<Arc<AppState>>) -> ApiResult<Value> {
    let _action = state.actions.lock().await;
    if crate::any_stream_active(&state).await {
        return Err(invalid(
            "Stop broadcasting before signing into another channel",
        ));
    }
    let server_url = account_base_url()?;
    let id = installation_id(&state.home).await?;
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| invalid("Cannot initialize web sign-in client"))?;
    let response = client
        .post(format!("{server_url}/api/control/desktop-login/start"))
        .json(&json!({ "deviceId": id }))
        .send()
        .await
        .map_err(|_| invalid("Cannot reach the web application to start sign-in"))?;
    if !response.status().is_success() {
        let msg = response
            .json::<Value>()
            .await
            .ok()
            .and_then(|v| v["error"].as_str().map(String::from))
            .unwrap_or_else(|| "Web sign-in is unavailable".into());
        return Err(invalid(msg));
    }
    let started: StartLoginReply = response
        .json()
        .await
        .map_err(|_| invalid("Invalid sign-in response from web application"))?;
    *state.relay.pending_login.lock().await = Some(PendingLogin {
        session_id: started.session_id.clone(),
        poll_token: started.poll_token,
        server_url,
    });
    Ok(Json(json!({
        "sessionId": started.session_id,
        "loginUrl": started.login_url,
        "expiresAt": started.expires_at,
    })))
}

async fn login_poll(State(state): State<Arc<AppState>>) -> ApiResult<Value> {
    let pending = state
        .relay
        .pending_login
        .lock()
        .await
        .clone()
        .ok_or_else(|| invalid("Start web sign-in first"))?;
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| invalid("Cannot poll web sign-in"))?;
    let response = client
        .post(format!(
            "{}/api/control/desktop-login/poll",
            pending.server_url
        ))
        .json(&json!({
            "sessionId": pending.session_id,
            "pollToken": pending.poll_token,
        }))
        .send()
        .await
        .map_err(|_| invalid("Cannot reach the web application while waiting for sign-in"))?;
    if response.status() == reqwest::StatusCode::GONE
        || response.status() == reqwest::StatusCode::NOT_FOUND
    {
        *state.relay.pending_login.lock().await = None;
        return Ok(Json(json!({
            "status": "expired",
            "error": "Web sign-in session expired. Start again.",
        })));
    }
    if !response.status().is_success() {
        let msg = response
            .json::<Value>()
            .await
            .ok()
            .and_then(|v| v["error"].as_str().map(String::from))
            .unwrap_or_else(|| "Web sign-in check failed".into());
        return Err(invalid(msg));
    }
    let reply: PollLoginReply = response
        .json()
        .await
        .map_err(|_| invalid("Invalid sign-in confirmation from web application"))?;
    match reply.status.as_str() {
        "pending" => Ok(Json(json!({ "status": "pending" }))),
        "expired" => {
            *state.relay.pending_login.lock().await = None;
            Ok(Json(json!({
                "status": "expired",
                "error": reply.error.unwrap_or_else(|| "Web sign-in expired".into()),
            })))
        }
        "completed" => {
            let profile = reply
                .profile
                .ok_or_else(|| invalid("Web application did not return channel credentials"))?;
            let _action = state.actions.lock().await;
            if crate::any_stream_active(&state).await {
                return Err(invalid(
                    "Stop broadcasting before changing the active channel",
                ));
            }
            let expected_id = installation_id(&state.home).await?;
            let account_name: Option<String> = reply
                .account
                .as_ref()
                .map(|a| a.name.trim().chars().take(120).collect());
            let account_email: Option<String> = reply
                .account
                .as_ref()
                .map(|a| a.email.trim().chars().take(160).collect());
            let to_saved = |p: &LoginProfile| -> Result<SavedConfig, ApiError> {
                if let Some(id) = &p.device_id {
                    if id != &expected_id {
                        return Err(invalid(
                            "Returned profile belongs to a different installation",
                        ));
                    }
                }
                let cfg = SavedConfig {
                    channel_name: p.channel_name.trim().to_string(),
                    host: p.host.trim().to_string(),
                    port: p.port,
                    viewer_url: p.viewer_url.trim().trim_end_matches('/').to_string(),
                    stream_key: p.stream_key.trim().to_string(),
                    device_token: p.device_token.clone(),
                    device_id: p.device_id.clone(),
                    account_name: account_name.clone(),
                    account_email: account_email.clone(),
                };
                cfg.validate()?;
                Ok(cfg)
            };
            let active_config = to_saved(&profile)?;
            let all_profiles = reply.profiles.unwrap_or_default();
            let mut validated: Vec<(SavedConfig, Option<String>)> = Vec::new();
            if all_profiles.is_empty() {
                validated.push((active_config.clone(), profile.display_name.clone()));
            } else {
                for p in &all_profiles {
                    validated.push((to_saved(p)?, p.display_name.clone()));
                }
                if !validated
                    .iter()
                    .any(|(c, _)| c.channel_name == active_config.channel_name)
                {
                    validated.insert(0, (active_config.clone(), profile.display_name.clone()));
                }
            }
            let synced_count = validated.len();
            for (cfg, display_name) in &validated {
                save(&state.home, &cfg.channel_name, cfg).await?;
                crate::ensure_channel_context(
                    &state.db,
                    &cfg.channel_name,
                    display_name.as_deref(),
                )
                .await?;
            }
            crate::set_active_channel_id(&state, &active_config.channel_name).await?;
            if let Some(mut server) = state.media_server.lock().await.take() {
                let _ = server.kill().await;
            }
            state.runtime.lock().await.status = crate::BroadcastStatus::default();
            state.youtube.reset_idle_status().await;
            crate::graphics::reload(&state).await?;
            *state.relay.pending_login.lock().await = None;
            Ok(Json(json!({
                "status": "completed",
                "config": PublicConfig::from(Some(&active_config)),
                "activeChannelId": active_config.channel_name,
                "syncedCount": synced_count,
            })))
        }
        _ => Err(invalid("Unexpected sign-in status from web application")),
    }
}

async fn login_cancel(State(state): State<Arc<AppState>>) -> ApiResult<Value> {
    *state.relay.pending_login.lock().await = None;
    Ok(Json(json!({ "ok": true })))
}

pub(super) fn router() -> Router<Arc<AppState>> {
    Router::new()
        .route("/device-id", get(device_id))
        .route(
            "/config",
            get(get_config).put(put_config).delete(clear_config),
        )
        .route("/login/start", post(login_start))
        .route("/login/poll", post(login_poll))
        .route("/login/cancel", post(login_cancel))
        .route("/status", get(get_status))
        .route("/test", post(test_connection))
        .route("/start", post(start))
        .route("/stop", post(stop_handler))
}

pub(super) fn valid_channel(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 64
        && value
            .bytes()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-')
}

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn installation_ids_survive_restarts_and_corrupt_ids_fail_closed() {
        let home = std::env::temp_dir().join(format!(
            "signaldesk-installation-test-{}",
            uuid::Uuid::new_v4()
        ));
        tokio::fs::create_dir(&home).await.unwrap();
        let id = installation_id(&home).await.unwrap();
        assert_eq!(id, installation_id(&home).await.unwrap());
        assert!(uuid::Uuid::parse_str(&id).is_ok());
        tokio::fs::write(home.join("installation-id"), "invalid")
            .await
            .unwrap();
        assert!(installation_id(&home).await.is_err());
        tokio::fs::remove_dir_all(&home).await.unwrap();
    }
    #[test]
    fn validates_destination_and_keeps_key_out_of_public_config() {
        let mut c = SavedConfig {
            channel_name: "news-a".into(),
            host: "192.168.1.50".into(),
            port: 8890,
            viewer_url: "http://192.168.1.50:8088".into(),
            stream_key: "test-private-key-123456789".into(),
            device_token: None,
            device_id: None,
            account_name: Some("Newsroom".into()),
            account_email: Some("news@example.test".into()),
        };
        assert!(c.validate().is_ok());
        let public = serde_json::to_string(&PublicConfig::from(Some(&c))).unwrap();
        assert!(!public.contains(&c.stream_key));
        assert!(!public.contains("192.168.1.50"));
        assert!(public.contains("protected-relay"));
        assert!(public.contains("news@example.test"));
        let args = relay_args(8554, &c);
        let target = args.last().unwrap();
        assert!(!target
            .split("&passphrase=")
            .next()
            .unwrap()
            .contains(&c.stream_key));
        assert!(target.contains(&format!("&passphrase={}", c.stream_key)));
        assert!(target.contains(&crate::srt_auth::proof(&c.stream_key)));
        assert!(!args.last().unwrap().contains("rw_timeout="));
        assert!(args
            .last()
            .unwrap()
            .contains("streamid=publish:streams/news-a:news-a:"));
        c.device_token = Some("a".repeat(64));
        assert!(c.validate().is_err());
        c.device_id = Some("admin".into());
        assert!(c.validate().is_err());
        c.device_id = Some(uuid::Uuid::new_v4().to_string());
        assert!(c.validate().is_ok());
        c.device_token = Some("z".repeat(40));
        assert!(c.validate().is_err());
        c.device_token = Some("a".repeat(64));
        assert!(relay_args(8554, &c)
            .last()
            .unwrap()
            .contains(&format!(".{}&passphrase=", "a".repeat(64))));
        c.host = "host?passphrase=oops".into();
        assert!(c.validate().is_err());
        c.host = "192.168.1.50".into();
        c.channel_name = "../other".into();
        assert!(c.validate().is_err());
        c.channel_name = "news-a".into();
        c.viewer_url = "http://user:secret@host/".into();
        assert!(c.validate().is_err());
    }
    #[test]
    fn desktop_web_login_rejects_non_https_remote_urls() {
        std::env::remove_var("SIGNALDESK_ACCOUNT_URL");
        assert_eq!(account_base_url().unwrap(), DEFAULT_ACCOUNT_URL);
        std::env::set_var("SIGNALDESK_ACCOUNT_URL", "http://127.0.0.1:4321/");
        assert_eq!(account_base_url().unwrap(), "http://127.0.0.1:4321");
        std::env::set_var("SIGNALDESK_ACCOUNT_URL", "http://evil.example");
        assert!(account_base_url().is_err());
        std::env::remove_var("SIGNALDESK_ACCOUNT_URL");
    }
}
