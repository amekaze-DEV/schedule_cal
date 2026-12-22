mod sync;

use serde::Deserialize;
use serde_json::{json, Value};
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{Manager, State};

struct AppState {
    save_lock: Mutex<()>,
}

fn data_dir() -> PathBuf {
    if let Ok(custom) = std::env::var("SCHEDULECAL_USER_DATA") {
        if !custom.trim().is_empty() {
            return PathBuf::from(custom);
        }
    }
    let base = std::env::var("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("."));
    base.join("ScheduleCalc")
}

fn data_file() -> PathBuf {
    data_dir().join("data.json")
}

fn schedules_file() -> PathBuf {
    data_dir().join("schedules.json")
}

fn calendar_file() -> PathBuf {
    data_dir().join("calendar.json")
}

fn ensure_data_dir() -> Result<PathBuf, String> {
    let dir = data_dir();
    fs::create_dir_all(&dir).map_err(|e| format!("创建数据目录失败：{e}"))?;
    Ok(dir)
}

fn read_json_opt(path: &PathBuf) -> Result<Option<Value>, String> {
    let content = match fs::read_to_string(path) {
        Ok(content) => content,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(format!("读取数据文件失败：{error}")),
    };
    let cleaned = content.trim_start_matches('\u{feff}');
    match serde_json::from_str::<Value>(cleaned) {
        Ok(value) => Ok(Some(value)),
        Err(error) => {
            if let Ok(dir) = ensure_data_dir() {
                let file_name = path
                    .file_name()
                    .and_then(|name| name.to_str())
                    .unwrap_or("data");
                let backup = dir.join(format!("{}.corrupt-{}.json", file_name, chrono::Utc::now().timestamp_millis()));
                let _ = fs::write(&backup, content.as_bytes());
            }
            Err(format!("数据文件解析失败：{error}"))
        }
    }
}

fn write_json_atomic(dir: &PathBuf, file_name: &str, value: &Value) -> Result<(), String> {
    let target = dir.join(file_name);
    let text = serde_json::to_string_pretty(value).map_err(|e| format!("序列化数据失败：{e}"))?;
    let temp = dir.join(format!(
        "{}.tmp-{}-{}",
        file_name,
        std::process::id(),
        chrono::Utc::now().timestamp_millis()
    ));
    fs::write(&temp, text.as_bytes()).map_err(|e| format!("写入临时数据文件失败：{e}"))?;
    replace_file(&temp, &target)
}

fn now_iso() -> String {
    chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
}

fn sanitize_file_name(name: &str, fallback: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| {
            if c == '\\' || c == '/' || c == ':' || c == '*' || c == '?' || c == '"' || c == '<' || c == '>' || c == '|' {
                '_'
            } else {
                c
            }
        })
        .collect();
    let trimmed = cleaned.trim();
    if trimmed.is_empty() {
        fallback.to_string()
    } else {
        trimmed.to_string()
    }
}

fn documents_dir() -> Option<PathBuf> {
    let profile = std::env::var("USERPROFILE").ok()?;
    let dir = PathBuf::from(profile).join("Documents");
    if dir.exists() {
        Some(dir)
    } else {
        None
    }
}

fn replace_file(temp: &PathBuf, target: &PathBuf) -> Result<(), String> {
    if let Err(first) = fs::rename(temp, target) {
        if target.exists() {
            fs::remove_file(target).map_err(|e| format!("替换数据文件失败：{e}"))?;
            fs::rename(temp, target).map_err(|_| format!("保存数据文件失败：{first}"))?;
        } else {
            let _ = fs::remove_file(temp);
            return Err(format!("保存数据文件失败：{first}"));
        }
    }
    Ok(())
}

#[tauri::command]
fn store_load() -> Result<Option<Value>, String> {
    let master = match read_json_opt(&data_file())? {
        Some(value) => value,
        None => return Ok(None),
    };
    // 旧版单文件结构 { schemaVersion, data, ui } 原样返回，由前端保存时拆分为多个文件
    let is_legacy = master.get("data").map(Value::is_object).unwrap_or(false) && master.get("ui").is_some();
    if is_legacy {
        return Ok(Some(master));
    }
    let schedules_payload = read_json_opt(&schedules_file())?.unwrap_or_else(|| json!({}));
    let schedules_map = schedules_payload.get("schedules").cloned().unwrap_or_else(|| json!({}));
    let mut data = master.clone();
    if let Some(obj) = data.as_object_mut() {
        obj.remove("ui");
        obj.insert("schedules".to_string(), schedules_map);
    }
    let ui = master.get("ui").cloned().unwrap_or(Value::Null);
    Ok(Some(json!({
        "schemaVersion": 1,
        "data": data,
        "ui": ui,
    })))
}

#[tauri::command]
fn store_save(store: Value, state: State<'_, AppState>) -> Result<Value, String> {
    let _guard = state.save_lock.lock().map_err(|_| "保存锁异常".to_string())?;
    let dir = ensure_data_dir()?;
    let data = store.get("data").cloned().unwrap_or_else(|| json!({}));
    let ui = store.get("ui").cloned().unwrap_or(Value::Null);
    let schedules = data.get("schedules").cloned().unwrap_or_else(|| json!({}));
    let mut master = data.clone();
    if let Some(obj) = master.as_object_mut() {
        obj.remove("schedules");
        obj.insert("ui".to_string(), ui);
    }
    write_json_atomic(&dir, "data.json", &master)?;
    let updated_at = master
        .get("meta")
        .and_then(|meta| meta.get("updatedAt"))
        .cloned()
        .unwrap_or(Value::Null);
    let schedules_payload = json!({
        "schemaVersion": 1,
        "updatedAt": updated_at,
        "schedules": schedules,
    });
    write_json_atomic(&dir, "schedules.json", &schedules_payload)?;
    Ok(json!({ "ok": true, "savedAt": now_iso() }))
}

#[tauri::command]
fn store_path() -> String {
    data_dir().to_string_lossy().to_string()
}

#[tauri::command]
fn calendar_load() -> Result<Option<Value>, String> {
    read_json_opt(&calendar_file())
}

#[tauri::command]
fn calendar_save(payload: Value, state: State<'_, AppState>) -> Result<Value, String> {
    let _guard = state.save_lock.lock().map_err(|_| "保存锁异常".to_string())?;
    let dir = ensure_data_dir()?;
    write_json_atomic(&dir, "calendar.json", &payload)?;
    Ok(json!({ "ok": true, "savedAt": now_iso() }))
}

#[tauri::command]
fn open_data_dir() -> Value {
    match ensure_data_dir() {
        Ok(dir) => match open::that(&dir) {
            Ok(_) => json!({ "ok": true }),
            Err(error) => json!({ "ok": false, "error": format!("打开数据目录失败：{error}") }),
        },
        Err(error) => json!({ "ok": false, "error": error }),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ExportXlsxPayload {
    file_name: String,
    bytes: Vec<u8>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ExportJsonPayload {
    file_name: String,
    content: String,
}

#[tauri::command]
fn export_xlsx(payload: ExportXlsxPayload) -> Value {
    let result: Result<Option<String>, String> = (|| {
        if let Ok(smoke) = std::env::var("SCHEDULECAL_SMOKE_EXPORT_XLSX") {
            if !smoke.trim().is_empty() {
                fs::write(&smoke, &payload.bytes).map_err(|e| format!("写入 XLSX 失败：{e}"))?;
                return Ok(Some(smoke));
            }
        }
        let file_name = sanitize_file_name(&payload.file_name, "排产计算.xlsx");
        let mut dialog = rfd::FileDialog::new()
            .set_title("导出排产计算 XLSX")
            .add_filter("Excel 工作簿", &["xlsx"])
            .set_file_name(&file_name);
        if let Some(dir) = documents_dir() {
            dialog = dialog.set_directory(dir);
        }
        match dialog.save_file() {
            Some(path) => {
                fs::write(&path, &payload.bytes).map_err(|e| format!("写入 XLSX 失败：{e}"))?;
                Ok(Some(path.to_string_lossy().to_string()))
            }
            None => Ok(None),
        }
    })();
    match result {
        Ok(Some(path)) => json!({ "canceled": false, "filePath": path }),
        Ok(None) => json!({ "canceled": true }),
        Err(error) => json!({ "canceled": false, "error": error }),
    }
}

#[tauri::command]
fn export_json(payload: ExportJsonPayload) -> Value {
    let result: Result<Option<String>, String> = (|| {
        let file_name = sanitize_file_name(&payload.file_name, "排产计算器_数据备份.json");
        let mut dialog = rfd::FileDialog::new()
            .set_title("导出数据备份")
            .add_filter("JSON 数据备份", &["json"])
            .set_file_name(&file_name);
        if let Some(dir) = documents_dir() {
            dialog = dialog.set_directory(dir);
        }
        match dialog.save_file() {
            Some(path) => {
                fs::write(&path, payload.content.as_bytes()).map_err(|e| format!("写入备份失败：{e}"))?;
                Ok(Some(path.to_string_lossy().to_string()))
            }
            None => Ok(None),
        }
    })();
    match result {
        Ok(Some(path)) => json!({ "canceled": false, "filePath": path }),
        Ok(None) => json!({ "canceled": true }),
        Err(error) => json!({ "canceled": false, "error": error }),
    }
}

#[tauri::command]
fn import_json() -> Value {
    let result: Result<Option<(String, String)>, String> = (|| {
        let dialog = rfd::FileDialog::new()
            .set_title("导入数据备份")
            .add_filter("JSON 数据备份", &["json"]);
        match dialog.pick_file() {
            Some(path) => {
                let content = fs::read_to_string(&path).map_err(|e| format!("读取文件失败：{e}"))?;
                let cleaned = content.trim_start_matches('\u{feff}').to_string();
                Ok(Some((path.to_string_lossy().to_string(), cleaned)))
            }
            None => Ok(None),
        }
    })();
    match result {
        Ok(Some((path, content))) => json!({ "canceled": false, "filePath": path, "content": content }),
        Ok(None) => json!({ "canceled": true }),
        Err(error) => json!({ "canceled": false, "error": error }),
    }
}

#[tauri::command]
fn choose_folder(initial_dir: Option<String>) -> Value {
    let result: Result<Option<String>, String> = (|| {
        let mut dialog = rfd::FileDialog::new().set_title("选择同步文件夹");
        if let Some(dir) = initial_dir {
            if !dir.trim().is_empty() {
                dialog = dialog.set_directory(dir.trim());
            }
        }
        match dialog.pick_folder() {
            Some(path) => Ok(Some(path.to_string_lossy().to_string())),
            None => Ok(None),
        }
    })();
    match result {
        Ok(Some(path)) => json!({ "canceled": false, "path": path }),
        Ok(None) => json!({ "canceled": true }),
        Err(error) => json!({ "canceled": false, "error": error }),
    }
}

#[tauri::command]
fn app_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

#[tauri::command]
fn set_title_bar_theme(_theme: String) -> Value {
    // 自定义标题栏由前端 CSS 变量控制主题，无需原生标题栏覆盖层
    json!({ "ok": true })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let _ = ensure_data_dir();
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .manage(AppState {
            save_lock: Mutex::new(()),
        })
        .invoke_handler(tauri::generate_handler![
            store_load,
            store_save,
            store_path,
            calendar_load,
            calendar_save,
            open_data_dir,
            export_xlsx,
            export_json,
            import_json,
            choose_folder,
            app_version,
            set_title_bar_theme,
            sync::sync_test,
            sync::sync_push,
            sync::sync_pull,
            sync::sync_smart,
        ])
        .run(tauri::generate_context!())
        .expect("启动排产计算器失败");
}
