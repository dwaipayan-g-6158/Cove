// App commands get generated permissions (allow-<command>) so they can be
// granted to the remote Cove server origin at runtime, not just local pages.
fn main() {
    println!("cargo:rerun-if-env-changed=COVE_APP_URL");
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "get_config",
            "set_server_url",
            "open_in_browser",
            "hide_spotlight",
            "resize_spotlight",
            "set_spotlight_shortcut",
            "get_spotlight_shortcut",
            "pause_spotlight_shortcut",
            "spotlight_ready",
            "show_main_window",
            "open_shortcut_window",
            "close_shortcut_window",
            "get_pending_connect",
            "resolve_connect",
            "close_connect_window",
        ]),
    ))
    .expect("failed to run tauri-build");
}
