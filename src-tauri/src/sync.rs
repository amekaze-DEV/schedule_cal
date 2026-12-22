use reqwest::{Client, Method, StatusCode};
use serde_json::{json, Value};
use std::fs;
use std::path::Path;
use std::time::Duration;

const SYNC_FORMAT: &str = "schedulecalc-sync";
const REQUEST_TIMEOUT: Duration = Duration::from_secs(20);

fn str_field<'a>(value: &'a Value, key: &str) -> &'a str {
    value.get(key).and_then(Value::as_str).unwrap_or("")
}

fn safe_account(account: &str) -> String {
    let trimmed = account.trim();
    let replaced: String = trimmed
        .chars()
        .map(|c| {
            if c.is_whitespace() || "\\/:*?\"<>|".contains(c) {
                '_'
            } else {
                c
            }
        })
        .collect();
    if replaced.is_empty() {
        "default".to_string()
    } else {
        replaced
    }
}

fn remote_file_name(account: &str) -> String {
    format!("ScheduleCalc_{}.json", safe_account(account))
}

fn clean_base_url(url: &str) -> Result<String, String> {
    let text = url.trim();
    if !text.starts_with("http://") && !text.starts_with("https://") {
        return Err("WebDAV 地址需以 http:// 或 https:// 开头".to_string());
    }
    if text.ends_with('/') {
        Ok(text.to_string())
    } else {
        Ok(format!("{text}/"))
    }
}

fn encode_uri_component(text: &str) -> String {
    let mut out = String::new();
    for byte in text.as_bytes() {
        match *byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => out.push(*byte as char),
            _ => out.push_str(&format!("%{:02X}", byte)),
        }
    }
    out
}

fn encode_segments(dir: &str) -> Vec<String> {
    dir.split('/')
        .map(str::trim)
        .filter(|segment| !segment.is_empty())
        .map(encode_uri_component)
        .collect()
}

fn webdav_dir_segments(webdav: &Value) -> Vec<String> {
    let raw = str_field(webdav, "remoteDir");
    let dir = if raw.trim().is_empty() { "ScheduleCalc" } else { raw };
    encode_segments(dir)
}

fn webdav_file_url(webdav: &Value, account: &str) -> Result<String, String> {
    let base = clean_base_url(str_field(webdav, "url"))?;
    let dirs = webdav_dir_segments(webdav);
    let prefix = if dirs.is_empty() {
        String::new()
    } else {
        format!("{}/", dirs.join("/"))
    };
    Ok(format!("{}{}{}", base, prefix, encode_uri_component(&remote_file_name(account))))
}

fn map_reqwest_error(error: reqwest::Error) -> String {
    if error.is_timeout() {
        return "WebDAV 请求超时，请检查网络或服务地址".to_string();
    }
    let mut text = error.to_string();
    let mut source: Option<&dyn std::error::Error> = std::error::Error::source(&error);
    while let Some(item) = source {
        text.push_str(": ");
        text.push_str(&item.to_string());
        source = item.source();
    }
    let lower = text.to_lowercase();
    if lower.contains("certificate")
        || lower.contains("unknown issuer")
        || lower.contains("invalid peer")
        || lower.contains("tls")
        || lower.contains("handshake")
    {
        return "WebDAV 服务器证书校验失败，请使用有效 HTTPS 证书或改用其他同步方式".to_string();
    }
    if lower.contains("dns") || lower.contains("failed to lookup") || lower.contains("name or service not known") {
        return "无法解析 WebDAV 服务器地址，请检查域名".to_string();
    }
    if lower.contains("refused") {
        return "WebDAV 服务器拒绝连接，请检查地址与端口".to_string();
    }
    format!("WebDAV 连接失败：{text}")
}

fn webdav_status_error(status: StatusCode, action: &str, body: &str) -> String {
    let snippet = if body.is_empty() {
        String::new()
    } else {
        let compact = body
            .chars()
            .take(120)
            .collect::<String>()
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ");
        format!("：{compact}")
    };
    match status.as_u16() {
        401 => format!("WebDAV 认证失败（401），请检查用户名与应用密码{snippet}"),
        403 => format!("WebDAV 无权限访问（403），请检查账号权限与远程目录{snippet}"),
        404 => format!("WebDAV 路径不存在（404），请检查服务地址与远程目录{snippet}"),
        409 => format!("WebDAV 目录不存在（409），无法{action}{snippet}"),
        507 => format!("WebDAV 存储空间不足（507），无法{action}"),
        code => format!("WebDAV {action}失败（HTTP {code}）{snippet}"),
    }
}

async fn webdav_request(
    webdav: &Value,
    url: &str,
    method: Method,
    headers: Vec<(&str, &str)>,
    body: Option<String>,
) -> Result<(StatusCode, String), String> {
    let client = Client::builder()
        .timeout(REQUEST_TIMEOUT)
        .user_agent("ScheduleCalc/1.1")
        .build()
        .map_err(|e| format!("WebDAV 客户端初始化失败：{e}"))?;
    let mut request = client.request(method, url);
    let username = str_field(webdav, "username");
    let password = str_field(webdav, "password");
    if !username.is_empty() || !password.is_empty() {
        request = request.basic_auth(username, Some(password));
    }
    for (key, value) in headers {
        request = request.header(key, value);
    }
    if let Some(payload) = body {
        request = request.body(payload);
    }
    let response = request.send().await.map_err(map_reqwest_error)?;
    let status = response.status();
    let text = response.text().await.unwrap_or_default();
    Ok((status, text))
}

async fn webdav_test(webdav: &Value) -> Result<String, String> {
    if str_field(webdav, "url").trim().is_empty() {
        return Err("请填写 WebDAV 服务地址".to_string());
    }
    let base_url = clean_base_url(str_field(webdav, "url"))?;
    let method = Method::from_bytes(b"PROPFIND").map_err(|e| format!("WebDAV 请求方法错误：{e}"))?;
    let body = "<?xml version=\"1.0\" encoding=\"utf-8\"?><d:propfind xmlns:d=\"DAV:\"><d:prop><d:displayname/></d:prop></d:propfind>".to_string();
    let (status, text) = webdav_request(
        webdav,
        &base_url,
        method,
        vec![("Depth", "0"), ("Content-Type", "application/xml; charset=utf-8")],
        Some(body),
    )
    .await?;
    match status.as_u16() {
        401 | 403 => Err(webdav_status_error(status, "连接测试", &text)),
        404 => Err("WebDAV 服务地址不存在（404），请检查地址是否正确".to_string()),
        200 | 207 | 301 | 302 | 405 => Ok("WebDAV 连接成功".to_string()),
        _ => Err(webdav_status_error(status, "连接测试", &text)),
    }
}

async fn webdav_ensure_dirs(webdav: &Value) -> Result<(), String> {
    let mut current = clean_base_url(str_field(webdav, "url"))?;
    for dir in webdav_dir_segments(webdav) {
        current.push_str(&dir);
        current.push('/');
        let method = Method::from_bytes(b"MKCOL").map_err(|e| format!("WebDAV 请求方法错误：{e}"))?;
        let (status, text) = webdav_request(webdav, &current, method, vec![], None).await?;
        if status == StatusCode::UNAUTHORIZED || status == StatusCode::FORBIDDEN {
            return Err(webdav_status_error(status, "创建远程目录", &text));
        }
    }
    Ok(())
}

async fn webdav_read(webdav: &Value, account: &str) -> Result<Option<String>, String> {
    let file_url = webdav_file_url(webdav, account)?;
    let (status, text) = webdav_request(webdav, &file_url, Method::GET, vec![], None).await?;
    if status == StatusCode::NOT_FOUND {
        return Ok(None);
    }
    if !status.is_success() {
        return Err(webdav_status_error(status, "读取云端数据", &text));
    }
    Ok(Some(text))
}

async fn webdav_write(webdav: &Value, account: &str, content: &str) -> Result<(), String> {
    webdav_ensure_dirs(webdav).await?;
    let file_url = webdav_file_url(webdav, account)?;
    let (status, text) = webdav_request(
        webdav,
        &file_url,
        Method::PUT,
        vec![("Content-Type", "application/json; charset=utf-8")],
        Some(content.to_string()),
    )
    .await?;
    if !status.is_success() {
        return Err(webdav_status_error(status, "上传云端数据", &text));
    }
    Ok(())
}

fn normalize_smb_path(raw: &str) -> Result<String, String> {
    let mut text = raw.trim().to_string();
    if text.is_empty() {
        return Err("请填写 SMB 共享路径".to_string());
    }
    if text.to_lowercase().starts_with("smb://") {
        let without_scheme = &text[6..];
        let mut parts: Vec<&str> = without_scheme.split('/').filter(|part| !part.is_empty()).collect();
        if parts.len() < 2 {
            return Err("SMB 路径格式应为 smb://服务器/共享名/目录".to_string());
        }
        let host = parts.remove(0);
        let share = parts.remove(0);
        let rest = parts.join("\\");
        text = if rest.is_empty() {
            format!("\\\\{host}\\{share}")
        } else {
            format!("\\\\{host}\\{share}\\{rest}")
        };
    }
    if !text.starts_with("\\\\") {
        return Err("SMB 路径应为 UNC 格式，例如 \\\\192.168.1.10\\share\\ScheduleCalc".to_string());
    }
    Ok(text.replace('/', "\\").trim_end_matches('\\').to_string())
}

fn friendly_fs_error(error: &std::io::Error, label: &str) -> String {
    match error.kind() {
        std::io::ErrorKind::NotFound => format!("{label}不存在或无法访问，请检查路径与网络"),
        std::io::ErrorKind::PermissionDenied => {
            format!("{label}无写入权限，请检查共享权限或当前 Windows 账号")
        }
        _ => {
            let raw = error.to_string();
            if raw.to_lowercase().contains("being used") || raw.contains("占用") {
                format!("{label}正被占用，请稍后重试")
            } else {
                format!("{label}访问失败：{raw}")
            }
        }
    }
}

fn ensure_writable_dir(dir: &str, label: &str) -> Result<(), String> {
    if dir.trim().is_empty() {
        return Err(format!("请填写{label}"));
    }
    let path = Path::new(dir);
    if path.exists() && !path.is_dir() {
        return Err(format!("{label}不是文件夹：{dir}"));
    }
    fs::create_dir_all(path).map_err(|e| friendly_fs_error(&e, label))?;
    let probe = path.join(format!(
        ".schedulecalc_probe_{}_{}",
        std::process::id(),
        chrono::Utc::now().timestamp_millis()
    ));
    fs::write(&probe, b"ok").map_err(|e| friendly_fs_error(&e, label))?;
    let _ = fs::remove_file(&probe);
    Ok(())
}

fn fs_test(dir: &str, label: &str) -> Result<String, String> {
    ensure_writable_dir(dir, label)?;
    Ok(format!("{label}可正常读写"))
}

fn fs_read_file(dir: &str, account: &str, label: &str) -> Result<Option<String>, String> {
    let target = Path::new(dir).join(remote_file_name(account));
    match fs::read_to_string(&target) {
        Ok(content) => Ok(Some(content)),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(friendly_fs_error(&error, label)),
    }
}

fn fs_write_file(dir: &str, account: &str, content: &str, label: &str) -> Result<(), String> {
    ensure_writable_dir(dir, label)?;
    let file_name = remote_file_name(account);
    let target = Path::new(dir).join(&file_name);
    let temp = Path::new(dir).join(format!(
        "{}.tmp-{}-{}",
        file_name,
        std::process::id(),
        chrono::Utc::now().timestamp_millis()
    ));
    fs::write(&temp, content.as_bytes()).map_err(|e| friendly_fs_error(&e, label))?;
    if let Err(first) = fs::rename(&temp, &target) {
        if target.exists() {
            if let Err(error) = fs::remove_file(&target) {
                let _ = fs::remove_file(&temp);
                return Err(friendly_fs_error(&error, label));
            }
            if let Err(error) = fs::rename(&temp, &target) {
                let _ = fs::remove_file(&temp);
                return Err(friendly_fs_error(&error, label));
            }
        } else {
            let _ = fs::remove_file(&temp);
            return Err(friendly_fs_error(&first, label));
        }
    }
    Ok(())
}

#[cfg(windows)]
fn run_hidden(program: &str, args: &[&str]) -> Result<String, String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let output = std::process::Command::new(program)
        .args(args)
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("无法执行 {program}：{e}"))?;
    let text = format!(
        "{}{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    )
    .trim()
    .to_string();
    if output.status.success() {
        Ok(text)
    } else if text.is_empty() {
        Err(format!("{program} 返回错误"))
    } else {
        Err(text)
    }
}

fn smb_share_root(dir: &str) -> Result<String, String> {
    let parts: Vec<&str> = dir
        .trim_start_matches('\\')
        .split('\\')
        .filter(|part| !part.is_empty())
        .collect();
    if parts.len() < 2 {
        return Err("SMB 路径应包含服务器与共享名，例如 \\\\192.168.1.10\\share\\ScheduleCalc".to_string());
    }
    Ok(format!("\\\\{}\\{}", parts[0], parts[1]))
}

#[cfg(windows)]
fn smb_connect(smb: &Value) -> Result<(), String> {
    let username = str_field(smb, "username").trim().to_string();
    let password = str_field(smb, "password").to_string();
    if username.is_empty() {
        return Ok(());
    }
    let dir = normalize_smb_path(str_field(smb, "path"))?;
    let root = smb_share_root(&dir)?;
    let _ = run_hidden("net", &["use", &root, "/delete", "/y"]);
    let user_arg = format!("/user:{username}");
    match run_hidden("net", &["use", &root, &password, &user_arg, "/persistent:no"]) {
        Ok(_) => Ok(()),
        Err(message) => Err(format!("SMB 登录失败：{}", message.split_whitespace().collect::<Vec<_>>().join(" "))),
    }
}

#[cfg(not(windows))]
fn smb_connect(_smb: &Value) -> Result<(), String> {
    Err("SMB 共享同步仅支持 Windows 客户端".to_string())
}

struct Adapter {
    label: &'static str,
    kind: AdapterKind,
}

enum AdapterKind {
    WebDav(Value),
    Smb { dir: String, config: Value },
    Folder(String),
}

impl Adapter {
    async fn test(&self) -> Result<String, String> {
        match &self.kind {
            AdapterKind::WebDav(webdav) => webdav_test(webdav).await,
            AdapterKind::Smb { dir, config } => {
                smb_connect(config)?;
                fs_test(dir, self.label)
            }
            AdapterKind::Folder(dir) => fs_test(dir, self.label),
        }
    }

    async fn read(&self, account: &str) -> Result<Option<String>, String> {
        match &self.kind {
            AdapterKind::WebDav(webdav) => webdav_read(webdav, account).await,
            AdapterKind::Smb { dir, config } => {
                smb_connect(config)?;
                fs_read_file(dir, account, self.label)
            }
            AdapterKind::Folder(dir) => fs_read_file(dir, account, self.label),
        }
    }

    async fn write(&self, account: &str, content: &str) -> Result<(), String> {
        match &self.kind {
            AdapterKind::WebDav(webdav) => webdav_write(webdav, account, content).await,
            AdapterKind::Smb { dir, config } => {
                smb_connect(config)?;
                fs_write_file(dir, account, content, self.label)
            }
            AdapterKind::Folder(dir) => fs_write_file(dir, account, content, self.label),
        }
    }
}

fn adapter_for(config: &Value) -> Result<Adapter, String> {
    let provider = str_field(config, "provider");
    if provider == "webdav" {
        let webdav = config.get("webdav").cloned().unwrap_or_else(|| json!({}));
        return Ok(Adapter {
            label: "WebDAV",
            kind: AdapterKind::WebDav(webdav),
        });
    }
    if provider == "smb" {
        let smb = config.get("smb").cloned().unwrap_or_else(|| json!({}));
        let dir = normalize_smb_path(str_field(&smb, "path"))?;
        return Ok(Adapter {
            label: "SMB 共享",
            kind: AdapterKind::Smb { dir, config: smb },
        });
    }
    if provider == "folder" {
        let folder = config.get("folder").cloned().unwrap_or_else(|| json!({}));
        let value = str_field(&folder, "path").trim().to_string();
        if value.is_empty() {
            return Err("请填写本地同步目录".to_string());
        }
        return Ok(Adapter {
            label: "同步至本地文件夹",
            kind: AdapterKind::Folder(value),
        });
    }
    Err("请选择同步方式".to_string())
}

fn validate_sync_identity(config: &Value) -> Result<(String, String), String> {
    let account = str_field(config, "account").trim().to_string();
    let sync_code = str_field(config, "syncCode").to_string();
    if account.is_empty() {
        return Err("请先设置 APP 账号".to_string());
    }
    if sync_code.is_empty() {
        return Err("请先设置同步识别码".to_string());
    }
    Ok((account, sync_code))
}

fn parse_envelope(text: &str) -> Result<Value, String> {
    let parsed: Value = serde_json::from_str(text).map_err(|_| "云端文件不是有效的 JSON，可能已损坏".to_string())?;
    if parsed.get("format").and_then(Value::as_str) != Some(SYNC_FORMAT) {
        return Err("云端文件不是排产计算器同步数据".to_string());
    }
    let account_ok = parsed.get("account").and_then(Value::as_str).map(|s| !s.is_empty()).unwrap_or(false);
    let code_ok = parsed.get("syncCode").map(Value::is_string).unwrap_or(false);
    if !account_ok || !code_ok {
        return Err("云端同步数据缺少账号标识".to_string());
    }
    Ok(parsed)
}

fn assert_identity(envelope: &Value, account: &str, sync_code: &str) -> Result<(), String> {
    let env_account = str_field(envelope, "account");
    if env_account != account {
        return Err(format!(
            "APP 账号不匹配：云端数据属于账号「{env_account}」，当前账号为「{account}」"
        ));
    }
    if str_field(envelope, "syncCode") != sync_code {
        return Err("同步识别码不匹配，请核对 APP 账号与同步识别码".to_string());
    }
    Ok(())
}

fn time_value(value: Option<&Value>) -> i64 {
    let text = match value {
        Some(Value::String(text)) => text.as_str(),
        _ => return 0,
    };
    chrono::DateTime::parse_from_rfc3339(text)
        .map(|date| date.timestamp_millis())
        .unwrap_or(0)
}

#[tauri::command]
pub async fn sync_test(config: Value) -> Value {
    match adapter_for(&config) {
        Ok(adapter) => match adapter.test().await {
            Ok(message) => json!({ "ok": true, "message": format!("{}：{}", adapter.label, message) }),
            Err(error) => json!({ "ok": false, "error": error }),
        },
        Err(error) => json!({ "ok": false, "error": error }),
    }
}

#[tauri::command]
pub async fn sync_push(config: Value, envelope: Value) -> Value {
    match push_inner(&config, &envelope).await {
        Ok(value) => value,
        Err(error) => json!({ "ok": false, "error": error }),
    }
}

async fn push_inner(config: &Value, envelope: &Value) -> Result<Value, String> {
    let (account, sync_code) = validate_sync_identity(config)?;
    if envelope.get("format").and_then(Value::as_str) != Some(SYNC_FORMAT) {
        return Err("待上传的数据格式不正确".to_string());
    }
    if str_field(envelope, "account") != account || str_field(envelope, "syncCode") != sync_code {
        return Err("待上传数据的账号标识与当前设置不一致".to_string());
    }
    let adapter = adapter_for(config)?;
    if let Some(existing_text) = adapter.read(&account).await? {
        let existing = parse_envelope(&existing_text)?;
        assert_identity(&existing, &account, &sync_code)?;
    }
    let content = serde_json::to_string_pretty(envelope).map_err(|e| format!("序列化同步数据失败：{e}"))?;
    adapter.write(&account, &content).await?;
    let file_name = remote_file_name(&account);
    let updated_at = envelope.get("updatedAt").cloned().unwrap_or(Value::Null);
    Ok(json!({
        "ok": true,
        "fileName": file_name,
        "updatedAt": updated_at,
        "message": format!("已上传到{}：{}", adapter.label, file_name),
    }))
}

#[tauri::command]
pub async fn sync_pull(config: Value) -> Value {
    match pull_inner(&config).await {
        Ok(value) => value,
        Err(error) => json!({ "ok": false, "error": error }),
    }
}

async fn pull_inner(config: &Value) -> Result<Value, String> {
    let (account, sync_code) = validate_sync_identity(config)?;
    let adapter = adapter_for(config)?;
    let file_name = remote_file_name(&account);
    let text = match adapter.read(&account).await? {
        Some(text) => text,
        None => {
            return Ok(json!({
                "ok": false,
                "code": "NOT_FOUND",
                "error": format!("云端尚未找到账号「{account}」的同步数据（{file_name}）"),
            }));
        }
    };
    let envelope = parse_envelope(&text)?;
    assert_identity(&envelope, &account, &sync_code)?;
    Ok(json!({
        "ok": true,
        "envelope": envelope,
        "fileName": file_name,
        "message": format!("已从{}读取：{}", adapter.label, file_name),
    }))
}

#[tauri::command]
pub async fn sync_smart(config: Value, envelope: Value) -> Value {
    match smart_inner(&config, &envelope).await {
        Ok(value) => value,
        Err(error) => json!({ "ok": false, "error": error }),
    }
}

async fn smart_inner(config: &Value, local_envelope: &Value) -> Result<Value, String> {
    let (account, sync_code) = validate_sync_identity(config)?;
    if local_envelope.get("format").and_then(Value::as_str) != Some(SYNC_FORMAT) {
        return Err("本机同步数据格式不正确".to_string());
    }
    if str_field(local_envelope, "account") != account || str_field(local_envelope, "syncCode") != sync_code {
        return Err("本机同步数据的账号标识与当前设置不一致".to_string());
    }
    let adapter = adapter_for(config)?;
    let file_name = remote_file_name(&account);
    let text = adapter.read(&account).await?;
    let Some(text) = text else {
        let pushed = push_inner(config, local_envelope).await?;
        if pushed.get("ok").and_then(Value::as_bool) != Some(true) {
            return Ok(pushed);
        }
        return Ok(json!({
            "ok": true,
            "action": "pushed",
            "fileName": pushed.get("fileName").cloned().unwrap_or(json!(file_name)),
            "message": "云端暂无数据，已上传本机数据",
            "updatedAt": local_envelope.get("updatedAt").cloned().unwrap_or(Value::Null),
        }));
    };
    let remote_envelope = parse_envelope(&text)?;
    assert_identity(&remote_envelope, &account, &sync_code)?;
    let local_time = time_value(local_envelope.get("updatedAt"));
    let mut remote_time = time_value(remote_envelope.get("updatedAt"));
    if remote_time == 0 {
        remote_time = time_value(
            remote_envelope
                .get("data")
                .and_then(|data| data.get("meta"))
                .and_then(|meta| meta.get("updatedAt")),
        );
    }
    if local_time > remote_time {
        let pushed = push_inner(config, local_envelope).await?;
        if pushed.get("ok").and_then(Value::as_bool) != Some(true) {
            return Ok(pushed);
        }
        return Ok(json!({
            "ok": true,
            "action": "pushed",
            "fileName": pushed.get("fileName").cloned().unwrap_or(json!(file_name)),
            "message": "本机数据较新，已上传到云端",
            "updatedAt": local_envelope.get("updatedAt").cloned().unwrap_or(Value::Null),
        }));
    }
    if remote_time > local_time {
        return Ok(json!({
            "ok": true,
            "action": "pulled",
            "envelope": remote_envelope,
            "fileName": file_name,
            "message": "云端数据较新，请确认后恢复到本机",
            "updatedAt": remote_envelope.get("updatedAt").cloned().unwrap_or(Value::Null),
        }));
    }
    Ok(json!({
        "ok": true,
        "action": "none",
        "fileName": file_name,
        "message": "本机与云端数据一致，无需同步",
        "updatedAt": local_envelope.get("updatedAt").cloned().unwrap_or(Value::Null),
    }))
}
