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
            "set_spotlight_shortcut",
            "get_spotlight_shortcut",
        ]),
    ))
    .expect("failed to run tauri-build");
}
