//! OneTaxonomy Instructor: the window, the bundle the instructor picks, and the classroom server (../server).

use classroom_server::{Assets, Classroom, Config, LiveState, Status};
use std::net::IpAddr;
use std::sync::{Mutex, MutexGuard};
use tauri::State;
use tauri_plugin_dialog::DialogExt;

/// The built student page (`pnpm build:student`), carried inside the app.
const STUDENT: Assets = Assets {
    index_html: include_str!("../../dist-student/index.html"),
    student_js: include_str!("../../dist-student/student.js"),
    student_css: include_str!("../../dist-student/student.css"),
};
const MAX_STUDENTS: usize = 60;
const MAX_JOINS_PER_DEVICE: usize = 3;

#[derive(Default)]
struct Session(Mutex<Option<Classroom>>);

impl Session {
    fn get(&self) -> MutexGuard<'_, Option<Classroom>> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }
}

/// Private IPv4 addresses of this computer, Wi-Fi and Ethernet (`en…` on a Mac) first.
#[tauri::command]
fn local_addresses() -> Result<Vec<String>, String> {
    let mut found: Vec<(bool, String)> = if_addrs::get_if_addrs()
        .map_err(|e| e.to_string())?
        .into_iter()
        .filter_map(|i| match i.ip() {
            IpAddr::V4(v4) if v4.is_private() => Some((!i.name.starts_with("en"), v4.to_string())),
            _ => None,
        })
        .collect();
    found.sort();
    Ok(found.into_iter().map(|(_, ip)| ip).collect())
}

#[tauri::command]
fn start_class(session: State<Session>, address: String, pack: String, live: LiveState) -> Result<serde_json::Value, String> {
    let bind: IpAddr = address.parse().map_err(|_| "That isn't a network address".to_string())?;
    let mut current = session.get();
    // Ends a session that was still running.
    *current = None;
    let config = Config { bind, port: 0, max_students: MAX_STUDENTS, max_joins_per_ip: MAX_JOINS_PER_DEVICE };
    let classroom = Classroom::start(config, pack, live, STUDENT).map_err(|e| e.to_string())?;
    let started = serde_json::json!({ "url": format!("http://{}", classroom.addr()), "code": classroom.code() });
    *current = Some(classroom);
    Ok(started)
}

#[tauri::command]
fn set_live_state(session: State<Session>, live: LiveState) -> Result<(), String> {
    session.get().as_ref().map(|c| c.set_state(live)).ok_or_else(|| "No class is running".into())
}

#[tauri::command]
fn set_locked(session: State<Session>, locked: bool) -> Result<(), String> {
    session.get().as_ref().map(|c| c.set_locked(locked)).ok_or_else(|| "No class is running".into())
}

#[tauri::command]
fn class_status(session: State<Session>) -> Result<Status, String> {
    session.get().as_ref().map(Classroom::status).ok_or_else(|| "No class is running".into())
}

#[tauri::command]
fn end_class(session: State<Session>) {
    *session.get() = None;
}

/// Asks where to save the counts, then writes them. Async, so the dialog doesn't block the window.
#[tauri::command]
async fn save_counts(app: tauri::AppHandle, text: String) -> Result<(), String> {
    let Some(path) = app.dialog().file().set_file_name("class-counts.csv").add_filter("CSV", &["csv"]).blocking_save_file() else {
        return Ok(());
    };
    std::fs::write(path.into_path().map_err(|e| e.to_string())?, text).map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .manage(Session::default())
        .invoke_handler(tauri::generate_handler![local_addresses, start_class, set_live_state, set_locked, class_status, end_class, save_counts])
        .run(tauri::generate_context!())
        .expect("error while running OneTaxonomy Instructor");
}
