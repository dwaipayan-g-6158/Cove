//! Cove desktop shell.
//!
//! The main window and the floating Spotlight window both show the hosted Cove
//! web app, so the desktop app is always in step with the server. The shell adds:
//! - a global shortcut that summons Spotlight over any app,
//! - opening links in the user's default browser (new tab in the window they last used),
//! - a tray icon, single-instance behaviour and optional launch at login,
//! - a bundled launcher page for first-run setup and offline/unreachable states.

use std::{fs, path::PathBuf, sync::Mutex};

use serde::{Deserialize, Serialize};
use tauri::{
    ipc::CapabilityBuilder,
    menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, PhysicalPosition, Url, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};
use tauri_plugin_opener::OpenerExt;

const MAIN: &str = "main";
const SPOTLIGHT: &str = "spotlight";
const CONFIG_FILE: &str = "cove.json";
const MINIMIZED_FLAG: &str = "--minimized";

/// Server baked in at build time (GitHub Actions variable COVE_APP_URL). Users can change it.
const BUILD_SERVER: Option<&str> = option_env!("COVE_APP_URL");

#[cfg(target_os = "macos")]
const DEFAULT_SHORTCUT: &str = "Alt+Space";
#[cfg(not(target_os = "macos"))]
const DEFAULT_SHORTCUT: &str = "Control+Space";

/// Hands off-site links to the default browser instead of navigating the app window.
const LINK_SCRIPT: &str = r#"
(function () {
  function invoke(cmd, args) {
    var t = window.__TAURI_INTERNALS__;
    return t ? t.invoke(cmd, args) : Promise.reject(new Error("no ipc"));
  }
  function external(href) {
    try {
      var u = new URL(href, window.location.href);
      if ((u.protocol === "http:" || u.protocol === "https:") && u.origin !== window.location.origin) return u.href;
    } catch (e) {}
    return null;
  }
  document.addEventListener("click", function (e) {
    var el = e.target && e.target.closest ? e.target.closest("a[href]") : null;
    if (!el) return;
    var href = external(el.href);
    if (!href) return;
    e.preventDefault();
    e.stopPropagation();
    invoke("open_in_browser", { url: href }).catch(function () {});
  }, true);
  var nativeOpen = window.open;
  window.open = function (url) {
    var href = url ? external(String(url)) : null;
    if (href) {
      invoke("open_in_browser", { url: href }).catch(function () {});
      return null;
    }
    return nativeOpen.apply(window, arguments);
  };
})();
"#;

#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Config {
    server_url: Option<String>,
    shortcut: Option<String>,
}

#[derive(Default)]
struct AppState {
    config: Mutex<Config>,
    granted_origins: Mutex<Vec<String>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ConfigView {
    server_url: Option<String>,
    build_server_url: Option<String>,
    shortcut: String,
    version: String,
}

fn config_path(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_config_dir().ok().map(|d| d.join(CONFIG_FILE))
}

fn load_config(app: &AppHandle) -> Config {
    config_path(app)
        .and_then(|p| fs::read_to_string(p).ok())
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn save_config(app: &AppHandle, config: &Config) -> Result<(), String> {
    let path = config_path(app).ok_or("No config folder available")?;
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string_pretty(config).map_err(|e| e.to_string())?;
    fs::write(path, json).map_err(|e| e.to_string())
}

/// "https://cove.example.com/anything" -> "https://cove.example.com"
fn normalize_origin(input: &str) -> Result<String, String> {
    let trimmed = input.trim();
    let with_scheme = if trimmed.contains("://") {
        trimmed.to_string()
    } else {
        format!("https://{trimmed}")
    };
    let url = Url::parse(&with_scheme).map_err(|_| "That doesn't look like a web address.".to_string())?;
    if !matches!(url.scheme(), "http" | "https") || url.host_str().is_none() {
        return Err("Use an http:// or https:// address.".into());
    }
    Ok(url.origin().ascii_serialization())
}

fn build_server() -> Option<String> {
    BUILD_SERVER.filter(|s| !s.trim().is_empty()).and_then(|s| normalize_origin(s).ok())
}

fn current_server(app: &AppHandle) -> Option<String> {
    let state = app.state::<AppState>();
    let saved = state.config.lock().unwrap().server_url.clone();
    saved.or_else(build_server)
}

fn current_shortcut(app: &AppHandle) -> String {
    let state = app.state::<AppState>();
    let saved = state.config.lock().unwrap().shortcut.clone();
    saved.unwrap_or_else(|| DEFAULT_SHORTCUT.to_string())
}

/// Lets pages served by the Cove server call the desktop commands.
fn grant_remote(app: &AppHandle, origin: &str) {
    let state = app.state::<AppState>();
    let mut granted = state.granted_origins.lock().unwrap();
    if granted.iter().any(|o| o == origin) {
        return;
    }
    let capability = CapabilityBuilder::new(format!("remote-{}", granted.len()))
        .remote(format!("{origin}/*"))
        .window(MAIN)
        .window(SPOTLIGHT)
        .permission("allow-open-in-browser")
        .permission("allow-hide-spotlight")
        .permission("allow-set-spotlight-shortcut")
        .permission("allow-get-spotlight-shortcut");
    match app.add_capability(capability) {
        Ok(()) => granted.push(origin.to_string()),
        Err(e) => eprintln!("Cove: could not grant desktop access to {origin}: {e}"),
    }
}

fn build_main(app: &AppHandle, visible: bool) -> tauri::Result<WebviewWindow> {
    WebviewWindowBuilder::new(app, MAIN, WebviewUrl::App("index.html".into()))
        .title("Cove")
        .inner_size(1280.0, 820.0)
        .min_inner_size(720.0, 520.0)
        .center()
        .visible(visible)
        .initialization_script(LINK_SCRIPT)
        .build()
}

fn show_main(app: &AppHandle) {
    let window = match app.get_webview_window(MAIN) {
        Some(w) => w,
        None => match build_main(app, true) {
            Ok(w) => w,
            Err(e) => {
                eprintln!("Cove: could not open the main window: {e}");
                return;
            }
        },
    };
    let _ = window.unminimize();
    let _ = window.show();
    let _ = window.set_focus();
}

fn build_spotlight(app: &AppHandle, server: &str) -> Option<WebviewWindow> {
    let url = Url::parse(&format!("{server}/spotlight")).ok()?;
    let window = WebviewWindowBuilder::new(app, SPOTLIGHT, WebviewUrl::External(url))
        .title("Cove Spotlight")
        .inner_size(720.0, 540.0)
        .resizable(false)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible(false)
        .initialization_script(LINK_SCRIPT)
        .build();
    match window {
        Ok(w) => {
            let handle = w.clone();
            w.on_window_event(move |event| {
                if let WindowEvent::Focused(false) = event {
                    let _ = handle.hide();
                }
            });
            Some(w)
        }
        Err(e) => {
            eprintln!("Cove: could not create the Spotlight window: {e}");
            None
        }
    }
}

/// Horizontally centred, in the upper part of the screen the window is on.
fn place_spotlight(window: &WebviewWindow) {
    let (Ok(Some(monitor)), Ok(size)) = (window.current_monitor(), window.outer_size()) else {
        let _ = window.center();
        return;
    };
    let area = monitor.size();
    let origin = monitor.position();
    let x = origin.x + (area.width as i32 - size.width as i32) / 2;
    let y = origin.y + (area.height as i32) / 5;
    let _ = window.set_position(PhysicalPosition::new(x, y));
}

fn hide_spotlight_window(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(SPOTLIGHT) {
        let _ = w.hide();
    }
    // Give focus back to the app the user was in when the main window isn't showing.
    #[cfg(target_os = "macos")]
    {
        let main_visible = app
            .get_webview_window(MAIN)
            .and_then(|w| w.is_visible().ok())
            .unwrap_or(false);
        if !main_visible {
            let _ = app.hide();
        }
    }
}

fn toggle_spotlight(app: &AppHandle) {
    let Some(server) = current_server(app) else {
        // Not connected yet: the launcher page asks for the server address.
        show_main(app);
        return;
    };
    let window = match app.get_webview_window(SPOTLIGHT) {
        Some(w) => w,
        None => match build_spotlight(app, &server) {
            Some(w) => w,
            None => {
                show_main(app);
                return;
            }
        },
    };
    if window.is_visible().unwrap_or(false) {
        hide_spotlight_window(app);
        return;
    }
    place_spotlight(&window);
    let _ = window.show();
    let _ = window.set_focus();
}

// ---------------------------------------------------------------- commands

#[tauri::command]
fn get_config(app: AppHandle) -> ConfigView {
    ConfigView {
        server_url: current_server(&app),
        build_server_url: build_server(),
        shortcut: current_shortcut(&app),
        version: app.package_info().version.to_string(),
    }
}

#[tauri::command]
fn set_server_url(app: AppHandle, url: String) -> Result<String, String> {
    let origin = normalize_origin(&url)?;
    {
        let state = app.state::<AppState>();
        let mut config = state.config.lock().unwrap();
        config.server_url = Some(origin.clone());
        save_config(&app, &config)?;
    }
    grant_remote(&app, &origin);
    // The Spotlight window points at the old server; it is rebuilt on next use.
    if let Some(w) = app.get_webview_window(SPOTLIGHT) {
        let _ = w.destroy();
    }
    Ok(origin)
}

#[tauri::command]
fn open_in_browser(app: AppHandle, url: String) -> Result<(), String> {
    let parsed = Url::parse(&url).map_err(|_| "Not a valid link".to_string())?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err("Only web links can be opened".into());
    }
    app.opener()
        .open_url(parsed.as_str(), None::<&str>)
        .map_err(|e| e.to_string())?;
    if let Some(w) = app.get_webview_window(SPOTLIGHT) {
        let _ = w.hide();
    }
    Ok(())
}

#[tauri::command]
fn hide_spotlight(app: AppHandle) {
    hide_spotlight_window(&app);
}

#[tauri::command]
fn get_spotlight_shortcut(app: AppHandle) -> String {
    current_shortcut(&app)
}

#[tauri::command]
fn set_spotlight_shortcut(app: AppHandle, shortcut: String) -> Result<String, String> {
    let wanted = shortcut.trim().to_string();
    let next: Shortcut = wanted
        .parse()
        .map_err(|_| format!("\"{wanted}\" isn't a shortcut Cove understands"))?;
    let shortcuts = app.global_shortcut();
    let previous: Option<Shortcut> = current_shortcut(&app).parse().ok();
    if let Some(prev) = previous {
        let _ = shortcuts.unregister(prev);
    }
    if let Err(e) = shortcuts.register(next) {
        if let Some(prev) = previous {
            let _ = shortcuts.register(prev);
        }
        return Err(format!("Couldn't use {wanted}. Another app may own it ({e})."));
    }
    let state = app.state::<AppState>();
    let mut config = state.config.lock().unwrap();
    config.shortcut = Some(wanted.clone());
    save_config(&app, &config)?;
    Ok(wanted)
}

// ---------------------------------------------------------------- tray

fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "Open Cove", true, None::<&str>)?;
    let spotlight = MenuItem::with_id(app, "spotlight", "Spotlight", true, None::<&str>)?;
    let at_login = app.autolaunch().is_enabled().unwrap_or(false);
    let autostart = CheckMenuItem::with_id(app, "autostart", "Open at login", true, at_login, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let quit = MenuItem::with_id(app, "quit", "Quit Cove", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &spotlight, &separator, &autostart, &quit])?;

    let mut tray = TrayIconBuilder::with_id("cove")
        .tooltip("Cove")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(move |app, event| match event.id.as_ref() {
            "open" => show_main(app),
            "spotlight" => toggle_spotlight(app),
            "autostart" => {
                let launcher = app.autolaunch();
                let enabled = launcher.is_enabled().unwrap_or(false);
                let result = if enabled { launcher.disable() } else { launcher.enable() };
                let now = if result.is_ok() { !enabled } else { enabled };
                let _ = autostart.set_checked(now);
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

// ---------------------------------------------------------------- app

pub fn run() {
    let app = tauri::Builder::default()
        // Must be first: a second launch focuses the running app instead.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| show_main(app)))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec![MINIMIZED_FLAG]),
        ))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        toggle_spotlight(app);
                    }
                })
                .build(),
        )
        .manage(AppState::default())
        .invoke_handler(tauri::generate_handler![
            get_config,
            set_server_url,
            open_in_browser,
            hide_spotlight,
            get_spotlight_shortcut,
            set_spotlight_shortcut
        ])
        .on_window_event(|window, event| {
            // Closing the main window keeps Cove in the tray so the shortcut keeps working.
            if window.label() == MAIN {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .setup(|app| {
            let handle = app.handle().clone();
            *app.state::<AppState>().config.lock().unwrap() = load_config(&handle);

            if let Some(origin) = current_server(&handle) {
                grant_remote(&handle, &origin);
            }

            let shortcut = current_shortcut(&handle);
            if let Err(e) = handle.global_shortcut().register(shortcut.as_str()) {
                eprintln!("Cove: could not register the Spotlight shortcut {shortcut}: {e}");
            }

            build_tray(&handle)?;

            let started_at_login = std::env::args().any(|a| a == MINIMIZED_FLAG);
            build_main(&handle, !started_at_login)?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Cove");

    app.run(|app, event| {
        // macOS: clicking the Dock icon brings the main window back.
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Reopen { .. } = event {
            show_main(app);
        }
        #[cfg(not(target_os = "macos"))]
        let _ = (app, event);
    });
}
