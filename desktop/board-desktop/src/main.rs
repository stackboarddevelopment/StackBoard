use http::{header::CONTENT_TYPE, Response};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    env, fs,
    path::{Path, PathBuf},
    thread,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tao::{
    dpi::{LogicalSize, Size},
    event::{Event, WindowEvent},
    event_loop::{ControlFlow, EventLoopBuilder},
    window::{Icon, WindowBuilder},
};
use wry::WebViewBuilder;

const INDEX_HTML: &[u8] = include_bytes!("../ui/index.html");
const STYLES_CSS: &[u8] = include_bytes!("../ui/styles.css");
const TOAST_JS: &[u8] = include_bytes!("../ui/toast.js");
const MODAL_JS: &[u8] = include_bytes!("../ui/modal.js");
const APP_JS: &[u8] = include_bytes!("../ui/app.js");
const FAVICON_SVG: &[u8] = include_bytes!("../ui/favicon.svg");
const LOGO_SVG: &[u8] = include_bytes!("../ui/logo.svg");
const SESSION_MAX_AGE_MS: u64 = 90 * 24 * 60 * 60 * 1000;
const SESSION_ENC_MAGIC: &[u8] = b"BSENC1";

#[cfg(windows)]
#[repr(C)]
struct DataBlob {
    cb_data: u32,
    pb_data: *mut u8,
}

#[cfg(windows)]
#[link(name = "crypt32")]
extern "system" {
    fn CryptProtectData(
        p_data_in: *const DataBlob,
        sz_data_descr: *const u16,
        p_optional_entropy: *const DataBlob,
        pv_reserved: *mut core::ffi::c_void,
        p_prompt_struct: *const core::ffi::c_void,
        dw_flags: u32,
        p_data_out: *mut DataBlob,
    ) -> i32;
    fn CryptUnprotectData(
        p_data_in: *const DataBlob,
        ppsz_data_descr: *mut *mut u16,
        p_optional_entropy: *const DataBlob,
        pv_reserved: *mut core::ffi::c_void,
        p_prompt_struct: *const core::ffi::c_void,
        dw_flags: u32,
        p_data_out: *mut DataBlob,
    ) -> i32;
}

#[cfg(windows)]
#[link(name = "kernel32")]
extern "system" {
    fn LocalFree(h_mem: *mut core::ffi::c_void) -> *mut core::ffi::c_void;
}

#[cfg(windows)]
fn protect_session_bytes(plain: &[u8]) -> Option<Vec<u8>> {
    let mut input_copy = plain.to_vec();
    let in_blob = DataBlob {
        cb_data: input_copy.len() as u32,
        pb_data: input_copy.as_mut_ptr(),
    };
    let mut out_blob = DataBlob {
        cb_data: 0,
        pb_data: std::ptr::null_mut(),
    };
    let ok = unsafe {
        CryptProtectData(
            &in_blob,
            std::ptr::null(),
            std::ptr::null(),
            std::ptr::null_mut(),
            std::ptr::null(),
            0x01,
            &mut out_blob,
        )
    };
    if ok == 0 || out_blob.pb_data.is_null() {
        return None;
    }
    let slice = unsafe { std::slice::from_raw_parts(out_blob.pb_data, out_blob.cb_data as usize) };
    let mut result = Vec::with_capacity(SESSION_ENC_MAGIC.len() + slice.len());
    result.extend_from_slice(SESSION_ENC_MAGIC);
    result.extend_from_slice(slice);
    unsafe {
        LocalFree(out_blob.pb_data as *mut core::ffi::c_void);
    }
    Some(result)
}

#[cfg(windows)]
fn unprotect_session_bytes(raw: &[u8]) -> Option<Vec<u8>> {
    if !raw.starts_with(SESSION_ENC_MAGIC) {
        return Some(raw.to_vec());
    }
    let mut cipher_copy = raw[SESSION_ENC_MAGIC.len()..].to_vec();
    let in_blob = DataBlob {
        cb_data: cipher_copy.len() as u32,
        pb_data: cipher_copy.as_mut_ptr(),
    };
    let mut out_blob = DataBlob {
        cb_data: 0,
        pb_data: std::ptr::null_mut(),
    };
    let ok = unsafe {
        CryptUnprotectData(
            &in_blob,
            std::ptr::null_mut(),
            std::ptr::null(),
            std::ptr::null_mut(),
            std::ptr::null(),
            0x01,
            &mut out_blob,
        )
    };
    if ok == 0 || out_blob.pb_data.is_null() {
        return None;
    }
    let slice = unsafe { std::slice::from_raw_parts(out_blob.pb_data, out_blob.cb_data as usize) };
    let plain = slice.to_vec();
    unsafe {
        LocalFree(out_blob.pb_data as *mut core::ffi::c_void);
    }
    Some(plain)
}

#[cfg(not(windows))]
fn protect_session_bytes(plain: &[u8]) -> Option<Vec<u8>> {
    Some(plain.to_vec())
}

#[cfg(not(windows))]
fn unprotect_session_bytes(raw: &[u8]) -> Option<Vec<u8>> {
    Some(raw.to_vec())
}

enum UserEvent {
    ApiResponse {
        payload_json: String,
        request_id: String,
    },
}

#[derive(Deserialize)]
struct DesktopIpcRequest {
    action: Option<String>,
    body: Option<Value>,
    expires_at_ms: Option<u64>,
    method: Option<String>,
    path: Option<String>,
    request_id: String,
    token: Option<String>,
}

#[derive(Deserialize, Serialize)]
struct StoredDesktopSession {
    expires_at_ms: u64,
    token: String,
}

fn current_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn resolve_session_file_path() -> Option<PathBuf> {
    if let Ok(local_app_data) = env::var("LOCALAPPDATA") {
        let trimmed = local_app_data.trim();
        if !trimmed.is_empty() {
            return Some(PathBuf::from(trimmed).join("BoardStack").join("session.json"));
        }
    }
    if let Ok(app_data) = env::var("APPDATA") {
        let trimmed = app_data.trim();
        if !trimmed.is_empty() {
            return Some(PathBuf::from(trimmed).join("BoardStack").join("session.json"));
        }
    }
    if let Ok(home) = env::var("HOME") {
        let trimmed = home.trim();
        if !trimmed.is_empty() {
            return Some(
                PathBuf::from(trimmed)
                    .join(".config")
                    .join("boardstack")
                    .join("session.json"),
            );
        }
    }
    None
}

fn handle_session_load() -> Value {
    let Some(file_path) = resolve_session_file_path() else {
        return json!({ "ok": true, "token": null });
    };
    let Ok(raw_bytes) = fs::read(&file_path) else {
        return json!({ "ok": true, "token": null });
    };
    let Some(plain_bytes) = unprotect_session_bytes(&raw_bytes) else {
        let _ = fs::remove_file(&file_path);
        return json!({ "ok": true, "token": null });
    };
    let Ok(parsed) = serde_json::from_slice::<StoredDesktopSession>(&plain_bytes) else {
        let _ = fs::remove_file(&file_path);
        return json!({ "ok": true, "token": null });
    };
    let now_ms = current_epoch_ms();
    let trimmed_token = parsed.token.trim().to_string();
    if trimmed_token.is_empty() || parsed.expires_at_ms <= now_ms {
        let _ = fs::remove_file(&file_path);
        return json!({ "ok": true, "token": null });
    }
    json!({
        "expires_at_ms": parsed.expires_at_ms,
        "ok": true,
        "token": trimmed_token
    })
}

fn handle_session_save(token: Option<&str>, expires_at_ms: Option<u64>) -> Value {
    let Some(file_path) = resolve_session_file_path() else {
        return json!({ "ok": false, "code": "STORAGE_UNAVAILABLE" });
    };
    let trimmed = token.unwrap_or("").trim();
    if trimmed.is_empty() {
        let _ = fs::remove_file(&file_path);
        return json!({ "ok": true });
    }
    if let Some(parent) = file_path.parent() {
        if fs::create_dir_all(parent).is_err() {
            return json!({ "ok": false, "code": "STORAGE_WRITE_ERROR" });
        }
    }
    let now_ms = current_epoch_ms();
    let bounded_expiry = expires_at_ms
        .filter(|&ts| ts > now_ms && ts <= now_ms.saturating_add(SESSION_MAX_AGE_MS + 60_000))
        .unwrap_or_else(|| now_ms.saturating_add(SESSION_MAX_AGE_MS));

    let record = StoredDesktopSession {
        expires_at_ms: bounded_expiry,
        token: trimmed.to_string(),
    };
    match serde_json::to_vec(&record) {
        Ok(serialized) => {
            let bytes_to_write = protect_session_bytes(&serialized).unwrap_or(serialized);
            if fs::write(&file_path, bytes_to_write).is_ok() {
                json!({ "expires_at_ms": bounded_expiry, "ok": true })
            } else {
                json!({ "ok": false, "code": "STORAGE_WRITE_ERROR" })
            }
        }
        Err(_) => json!({ "ok": false, "code": "STORAGE_WRITE_ERROR" }),
    }
}

fn handle_session_clear() -> Value {
    if let Some(file_path) = resolve_session_file_path() {
        let _ = fs::remove_file(&file_path);
    }
    json!({ "ok": true })
}

fn build_asset_response(path: &str) -> Response<Vec<u8>> {
    let (body, content_type): (&[u8], &str) = match path {
        "/styles.css" => (STYLES_CSS, "text/css; charset=utf-8"),
        "/toast.js" => (TOAST_JS, "application/javascript; charset=utf-8"),
        "/modal.js" => (MODAL_JS, "application/javascript; charset=utf-8"),
        "/app.js" => (APP_JS, "application/javascript; charset=utf-8"),
        "/favicon.svg" => (FAVICON_SVG, "image/svg+xml"),
        "/logo.svg" => (LOGO_SVG, "image/svg+xml"),
        _ => (INDEX_HTML, "text/html; charset=utf-8"),
    };

    Response::builder()
        .status(200)
        .header(CONTENT_TYPE, content_type)
        .body(body.to_vec())
        .unwrap_or_else(|_| Response::new(Vec::new()))
}

fn parse_env_value(content: &str, key: &str) -> Option<String> {
    for raw_line in content.lines() {
        let line = raw_line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        if let Some((k, v)) = line.split_once('=') {
            if k.trim() == key {
                let cleaned = v.trim().trim_matches('"').trim_matches('\'').to_string();
                if !cleaned.is_empty() {
                    return Some(cleaned);
                }
            }
        }
    }
    None
}

fn find_env_var_in_ancestors(start: &Path, key: &str) -> Option<String> {
    let mut current: Option<&Path> = Some(start);
    while let Some(dir) = current {
        let env_path = dir.join(".env");
        if env_path.is_file() {
            if let Ok(content) = fs::read_to_string(&env_path) {
                if let Some(val) = parse_env_value(&content, key) {
                    return Some(val);
                }
            }
        }
        current = dir.parent();
    }
    None
}

fn resolve_app_one_url() -> String {
    if let Ok(val) = env::var("APP_ONE_URL") {
        let trimmed = val.trim().to_string();
        if !trimmed.is_empty() {
            return trimmed.trim_end_matches('/').to_string();
        }
    }

    let mut search_roots: Vec<PathBuf> = Vec::new();
    if let Ok(cwd) = env::current_dir() {
        search_roots.push(cwd);
    }
    if let Ok(exe) = env::current_exe() {
        if let Some(parent) = exe.parent() {
            search_roots.push(parent.to_path_buf());
        }
    }

    for root in search_roots {
        if let Some(val) = find_env_var_in_ancestors(&root, "APP_ONE_URL") {
            return val.trim_end_matches('/').to_string();
        }
    }

    String::new()
}

fn perform_api_request(base_url: &str, req: &DesktopIpcRequest) -> Value {
    if base_url.is_empty() {
        return json!({
            "ok": false,
            "code": "API_URL_MISSING",
            "error": "APP_ONE_URL is not configured in .env."
        });
    }

    let path = req.path.as_deref().unwrap_or("");
    if !path.starts_with("/api/") || path.contains("..") {
        return json!({
            "ok": false,
            "code": "INVALID_PATH",
            "error": "Invalid API path."
        });
    }

    let method = req.method.as_deref().unwrap_or("").trim().to_uppercase();
    if !matches!(method.as_str(), "GET" | "POST" | "PUT" | "PATCH" | "DELETE") {
        return json!({
            "ok": false,
            "code": "INVALID_METHOD",
            "error": "Unsupported HTTP method."
        });
    }

    let endpoint = format!("{}{}", base_url, path);
    let agent = ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(5))
        .timeout_read(Duration::from_secs(25))
        .timeout_write(Duration::from_secs(25))
        .build();

    let mut builder = agent.request(&method, &endpoint);
    if let Some(token) = &req.token {
        let trimmed_token = token.trim();
        if !trimmed_token.is_empty() {
            builder = builder.set("Authorization", &format!("Bearer {}", trimmed_token));
        }
    }

    let result = if let Some(body_val) = &req.body {
        builder
            .set("Content-Type", "application/json")
            .send_json(body_val.clone())
    } else {
        builder.call()
    };

    match result {
        Ok(response) => response.into_json::<Value>().unwrap_or_else(|_| {
            json!({
                "ok": false,
                "code": "PARSE_ERROR",
                "error": "Unable to parse server response."
            })
        }),
        Err(ureq::Error::Status(status, response)) => {
            response.into_json::<Value>().unwrap_or_else(|_| {
                json!({
                    "ok": false,
                    "code": "HTTP_ERROR",
                    "error": format!("Request failed with status {}.", status)
                })
            })
        }
        Err(_) => json!({
            "ok": false,
            "code": "CONNECTION_ERROR",
            "error": "Unable to connect to Sorteos Capital server."
        }),
    }
}

fn dispatch_ipc_request(base_url: &str, req: &DesktopIpcRequest) -> Value {
    match req.action.as_deref() {
        Some("session_load") => handle_session_load(),
        Some("session_save") => handle_session_save(req.token.as_deref(), req.expires_at_ms),
        Some("session_clear") => handle_session_clear(),
        _ => perform_api_request(base_url, req),
    }
}

fn sample_icon_pixel(sx: f32, sy: f32) -> [f32; 4] {
    let half = 60.0_f32;
    let r = 28.0_f32;
    let dx = (sx - 64.0).abs() - (half - r);
    let dy = (sy - 64.0).abs() - (half - r);
    let outside = (dx.max(0.0).powi(2) + dy.max(0.0).powi(2)).sqrt() + dx.max(dy).min(0.0) - r;
    if outside > 0.0 {
        return [0.0, 0.0, 0.0, 0.0];
    }

    let vx = sx - 64.0;
    let vy = sy - 64.0;
    let dist_center = (vx * vx + vy * vy).sqrt();
    let angle = vy.atan2(vx);
    let gap = 0.7854_f32;
    let half_stroke = 6.5_f32;

    let mut is_white = false;
    if angle.abs() >= gap && (dist_center - 29.0).abs() <= half_stroke {
        is_white = true;
    }

    let cap_x = 64.0 + 29.0 * gap.cos();
    let cap_y1 = 64.0 - 29.0 * gap.sin();
    let cap_y2 = 64.0 + 29.0 * gap.sin();
    if (sx - cap_x).hypot(sy - cap_y1) <= half_stroke || (sx - cap_x).hypot(sy - cap_y2) <= half_stroke {
        is_white = true;
    }

    if (sx - 84.0).hypot(sy - 64.0) <= 7.5 {
        is_white = true;
    }

    if is_white {
        [255.0, 255.0, 255.0, 255.0]
    } else {
        [17.0, 24.0, 39.0, 255.0]
    }
}

fn build_app_icon() -> Option<Icon> {
    let size: u32 = 64;
    let mut rgba = Vec::with_capacity((size * size * 4) as usize);
    let scale = 128.0_f32 / (size as f32);
    for y in 0..size {
        for x in 0..size {
            let mut acc = [0.0_f32; 4];
            for sy_i in 0..4 {
                for sx_i in 0..4 {
                    let px = ((x as f32) + (sx_i as f32 + 0.5) * 0.25) * scale;
                    let py = ((y as f32) + (sy_i as f32 + 0.5) * 0.25) * scale;
                    let c = sample_icon_pixel(px, py);
                    acc[0] += c[0];
                    acc[1] += c[1];
                    acc[2] += c[2];
                    acc[3] += c[3];
                }
            }
            let a = (acc[3] / 16.0).round().clamp(0.0, 255.0) as u8;
            if a == 0 {
                rgba.extend_from_slice(&[0, 0, 0, 0]);
            } else {
                let r = (acc[0] / 16.0).round().clamp(0.0, 255.0) as u8;
                let g = (acc[1] / 16.0).round().clamp(0.0, 255.0) as u8;
                let b = (acc[2] / 16.0).round().clamp(0.0, 255.0) as u8;
                rgba.extend_from_slice(&[r, g, b, a]);
            }
        }
    }
    Icon::from_rgba(rgba, size, size).ok()
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let api_base_url = resolve_app_one_url();
    let event_loop = EventLoopBuilder::<UserEvent>::with_user_event().build();
    let proxy = event_loop.create_proxy();

    let window = WindowBuilder::new()
        .with_title("Sorteos Capital")
        .with_window_icon(build_app_icon())
        .with_inner_size(Size::Logical(LogicalSize::new(1120.0, 740.0)))
        .with_min_inner_size(Size::Logical(LogicalSize::new(440.0, 560.0)))
        .build(&event_loop)?;

    let webview = WebViewBuilder::new()
        .with_custom_protocol("boarddesktop".into(), |_id, request| {
            let path = request.uri().path();
            build_asset_response(path).map(std::borrow::Cow::Owned)
        })
        .with_ipc_handler(move |request| {
            let raw = request.body().to_string();
            let base_url = api_base_url.clone();
            let tx = proxy.clone();
            thread::spawn(move || {
                if let Ok(parsed) = serde_json::from_str::<DesktopIpcRequest>(&raw) {
                    let request_id = parsed.request_id.clone();
                    let response_value = dispatch_ipc_request(&base_url, &parsed);
                    if let Ok(serialized) = serde_json::to_string(&response_value) {
                        let _ = tx.send_event(UserEvent::ApiResponse {
                            payload_json: serialized,
                            request_id,
                        });
                    }
                }
            });
        })
        .with_url("boarddesktop://localhost/")
        .with_devtools(cfg!(debug_assertions))
        .build(&window)?;

    event_loop.run(move |event, _, control_flow| {
        *control_flow = ControlFlow::Wait;

        match event {
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } => {
                *control_flow = ControlFlow::Exit;
            }
            Event::UserEvent(UserEvent::ApiResponse {
                payload_json,
                request_id,
            }) => {
                if let Ok(encoded_id) = serde_json::to_string(&request_id) {
                    let script = format!(
                        "window.__onDesktopApiResponse({}, {});",
                        encoded_id, payload_json
                    );
                    let _ = webview.evaluate_script(&script);
                }
            }
            _ => {}
        }
    });
}
