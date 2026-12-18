//! Cove desktop shell.
//!
//! Cove lives in the system tray (menu bar on macOS). A global shortcut summons the
//! floating Spotlight ("Search and Jump") window over any app; the bookmark you pick
//! opens as a new tab in the browser you were using when you pressed the shortcut.
//!
//! The main window and the Spotlight window both show the hosted Cove web app, so the
//! desktop app is always in step with the server. The shell adds:
//! - a user-configurable global shortcut (tray → "Change shortcut…", or Settings),
//! - opening links in the focused browser (falls back to the default browser),
//! - tray-first startup, single-instance behaviour and optional launch at login,
//! - bundled pages for first-run setup, offline states and recording the shortcut.

mod bridge;
mod browser;

use std::{
    fs,
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
    time::Instant,
};

use serde::{Deserialize, Serialize};
use tauri::{
    ipc::CapabilityBuilder,
    menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    webview::PageLoadEvent,
    AppHandle, LogicalSize, Manager, PhysicalPosition, RunEvent, Url, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, WindowEvent, Wry,
};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};
use tauri_plugin_opener::OpenerExt;

use browser::Browser;

const MAIN: &str = "main";
const SPOTLIGHT: &str = "spotlight";
/// Spotlight panel width (760) plus the page's 12px padding on each side, in logical px.
const SPOTLIGHT_WIDTH: f64 = 784.0;
const SPOTLIGHT_MIN_HEIGHT: f64 = 120.0;
const SPOTLIGHT_MAX_HEIGHT: f64 = 640.0;
const SHORTCUT: &str = "shortcut";
/// Asks the user to approve "Connect to tray app" requests from Cove in a browser.
const CONNECT: &str = "connect";
const TRAY: &str = "cove";
const CONFIG_FILE: &str = "cove.json";
/// Passed by the login item. Cove always starts in the tray now; kept so existing
/// login items keep working.
const MINIMIZED_FLAG: &str = "--minimized";

/// Server baked in at build time (GitHub Actions variable COVE_APP_URL). Users can change it.
const BUILD_SERVER: Option<&str> = option_env!("COVE_APP_URL");

#[cfg(target_os = "macos")]
const DEFAULT_SHORTCUT: &str = "Alt+Space";
#[cfg(not(target_os = "macos"))]
const DEFAULT_SHORTCUT: &str = "Control+Space";

/// Hands off-site links to the browser instead of navigating the app window.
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
    /// Browser that was in front when Spotlight was summoned.
    last_browser: Mutex<Option<Browser>>,
    /// The global shortcut is released while the user records a new one.
    shortcut_paused: AtomicBool,
    /// The Spotlight page finished loading (successfully or not).
    spotlight_loaded: AtomicBool,
    /// The Cove web app inside the Spotlight window reported in (page is healthy).
    spotlight_ready: AtomicBool,
    tray_spotlight_item: Mutex<Option<MenuItem<Wry>>>,
    tray_server_item: Mutex<Option<MenuItem<Wry>>>,
    /// Cove origin that asked (from a browser) to connect, awaiting the user's approval.
    pending_connect: Mutex<Option<String>>,
    /// Last declined origin, so it can't immediately ask again.
    declined: Mutex<Option<(String, Instant)>>,
    /// When Spotlight last hid because it lost focus. Clicking the tray icon steals focus
    /// first, so a click that lands right after this was meant to close Spotlight.
    spotlight_blurred_at: Mutex<Option<Instant>>,
}

/// A tray click this soon after Spotlight lost focus is treated as "close", not "reopen".
const TRAY_REOPEN_GUARD: std::time::Duration = std::time::Duration::from_millis(300);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PendingConnect {
    origin: String,
    current: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ConfigView {
    server_url: Option<String>,
    build_server_url: Option<String>,
    shortcut: String,
    shortcut_label: String,
    default_shortcut: String,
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
    effective_shortcut(saved.as_deref(), cfg!(target_os = "macos"))
}

/// The saved shortcut, unless macOS keeps it for itself (an older build accepted ⌘Q): then the default.
fn effective_shortcut(saved: Option<&str>, mac: bool) -> String {
    match saved {
        Some(s) if !(mac && macos_reserved(s).is_some()) => s.to_string(),
        _ => DEFAULT_SHORTCUT.to_string(),
    }
}

/// "Control+Shift+Space" -> "Ctrl+Shift+Space" (Windows) or "⌃⇧Space" (macOS).
fn pretty_shortcut(shortcut: &str) -> String {
    let mac = cfg!(target_os = "macos");
    let parts: Vec<String> = shortcut
        .split('+')
        .map(str::trim)
        .filter(|t| !t.is_empty())
        .map(|t| {
            let label = match t.to_ascii_lowercase().as_str() {
                "control" | "ctrl" => if mac { "⌃" } else { "Ctrl" },
                "alt" | "option" => if mac { "⌥" } else { "Alt" },
                "shift" => if mac { "⇧" } else { "Shift" },
                "super" | "command" | "cmd" => if mac { "⌘" } else { "Win" },
                "commandorcontrol" | "commandorctrl" | "cmdorctrl" | "cmdorcontrol" => {
                    if mac { "⌘" } else { "Ctrl" }
                }
                _ => "",
            };
            if label.is_empty() { t.to_string() } else { label.to_string() }
        })
        .collect();
    parts.join(if mac { "" } else { "+" })
}

/// A global shortcut must not swallow ordinary typing: it needs a modifier other than
/// Shift, unless it is a function key. On macOS it must not be one the system keeps either.
fn validate_shortcut(shortcut: &str) -> Result<(), String> {
    validate_shortcut_on(shortcut, cfg!(target_os = "macos"))
}

fn validate_shortcut_on(shortcut: &str, mac: bool) -> Result<(), String> {
    let tokens: Vec<&str> = shortcut.split('+').map(str::trim).collect();
    let Some((key, mods)) = tokens.split_last() else {
        return Err("Press a key combination.".into());
    };
    let function_key = key.len() > 1
        && key.starts_with(['F', 'f'])
        && key[1..].chars().all(|c| c.is_ascii_digit());
    let only_shift = mods.iter().all(|m| m.eq_ignore_ascii_case("shift"));
    if !function_key && only_shift {
        return Err("Include Ctrl, Alt or Cmd so the shortcut doesn't clash with typing.".into());
    }
    match reserved_message(shortcut) {
        Some(msg) if mac => Err(msg),
        _ => Ok(()),
    }
}

/// What macOS itself does with a shortcut it keeps for the system. A global shortcut on one of these
/// would take it over in every app (Quit, Hide ...) or never fire. Matched as modifiers plus key,
/// whatever the order, case or alias, so a hand-edited cove.json is caught too.
fn macos_reserved(shortcut: &str) -> Option<&'static str> {
    let tokens: Vec<String> = shortcut.split('+').map(|t| t.trim().to_ascii_lowercase()).collect();
    let (key, mods) = tokens.split_last()?;
    let (mut cmd, mut ctrl, mut alt, mut shift) = (false, false, false, false);
    for m in mods {
        match m.as_str() {
            "super" | "command" | "cmd" | "commandorcontrol" | "commandorctrl" | "cmdorctrl" | "cmdorcontrol" => cmd = true,
            "control" | "ctrl" => ctrl = true,
            "alt" | "option" => alt = true,
            "shift" => shift = true,
            _ => return None,
        }
    }
    let key = key.strip_prefix("key").filter(|k| k.len() == 1).unwrap_or(key.as_str());
    match (cmd, ctrl, alt, shift, key) {
        (true, false, false, false, "q") => Some("Quit"),
        (true, false, false, false, "w") => Some("Close window"),
        (true, false, false, false, "h") => Some("Hide"),
        (true, false, false, false, "m") => Some("Minimize"),
        (true, false, false, false, "tab") => Some("App switcher"),
        (true, false, false, false, "space") => Some("Spotlight"),
        (true, false, true, false, "escape" | "esc") => Some("Force Quit"),
        (true, true, false, false, "q") => Some("Lock Screen"),
        _ => None,
    }
}

fn reserved_message(shortcut: &str) -> Option<String> {
    macos_reserved(shortcut)
        .map(|what| format!("{} is macOS's {what} shortcut. Try ⌥Space or ⌃Space.", pretty_shortcut(shortcut)))
}

/// Makes the registered global shortcut match the config (none while paused).
fn sync_shortcut(app: &AppHandle) -> Result<(), String> {
    let shortcuts = app.global_shortcut();
    let _ = shortcuts.unregister_all();
    if app.state::<AppState>().shortcut_paused.load(Ordering::SeqCst) {
        return Ok(());
    }
    let shortcut = current_shortcut(app);
    shortcuts
        .register(shortcut.as_str())
        .map_err(|e| format!("Couldn't register {shortcut}: {e}"))
}

fn resume_shortcut(app: &AppHandle) {
    let state = app.state::<AppState>();
    if state.shortcut_paused.swap(false, Ordering::SeqCst) {
        if let Err(e) = sync_shortcut(app) {
            eprintln!("Cove: {e}");
        }
    }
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
        .permission("allow-get-spotlight-shortcut")
        .permission("allow-pause-spotlight-shortcut")
        .permission("allow-spotlight-ready")
        .permission("allow-show-main-window")
        .permission("allow-open-shortcut-window")
        .permission("allow-resize-spotlight");
    match app.add_capability(capability) {
        Ok(()) => granted.push(origin.to_string()),
        Err(e) => eprintln!("Cove: could not grant desktop access to {origin}: {e}"),
    }
}

// ---------------------------------------------------------------- windows

/// macOS: show a Dock icon only while the main window is open; otherwise Cove is a
/// menu-bar app (like Spotlight, Raycast or Alfred).
#[cfg(target_os = "macos")]
fn set_dock_icon(app: &AppHandle, visible: bool) {
    let policy = if visible {
        tauri::ActivationPolicy::Regular
    } else {
        tauri::ActivationPolicy::Accessory
    };
    let _ = app.set_activation_policy(policy);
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
    if let Some(w) = app.get_webview_window(SPOTLIGHT) {
        let _ = w.hide();
    }
    let window = match app.get_webview_window(MAIN) {
        Some(w) => w,
        None => match build_main(app, false) {
            Ok(w) => w,
            Err(e) => {
                eprintln!("Cove: could not open the main window: {e}");
                return;
            }
        },
    };
    #[cfg(target_os = "macos")]
    set_dock_icon(app, true);
    let _ = window.unminimize();
    let _ = window.show();
    let _ = window.set_focus();
}

fn hide_main(window: &tauri::Window) {
    let _ = window.hide();
    #[cfg(target_os = "macos")]
    set_dock_icon(window.app_handle(), false);
}

fn build_spotlight(app: &AppHandle, server: &str) -> Option<WebviewWindow> {
    let url = Url::parse(&format!("{server}/spotlight")).ok()?;
    let state = app.state::<AppState>();
    state.spotlight_loaded.store(false, Ordering::SeqCst);
    state.spotlight_ready.store(false, Ordering::SeqCst);
    let window = WebviewWindowBuilder::new(app, SPOTLIGHT, WebviewUrl::External(url))
        .title("Cove Spotlight")
        // The page resizes the window to fit its content (resize_spotlight).
        .inner_size(SPOTLIGHT_WIDTH, 560.0)
        .resizable(false)
        .maximizable(false)
        .minimizable(false)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible(false)
        .focused(false)
        .initialization_script(LINK_SCRIPT)
        .on_page_load(|window, payload| {
            let state = window.app_handle().state::<AppState>();
            match payload.event() {
                PageLoadEvent::Started => {
                    state.spotlight_loaded.store(false, Ordering::SeqCst);
                    state.spotlight_ready.store(false, Ordering::SeqCst);
                }
                PageLoadEvent::Finished => state.spotlight_loaded.store(true, Ordering::SeqCst),
            }
        })
        .build();
    match window {
        Ok(w) => {
            let handle = w.clone();
            w.on_window_event(move |event| {
                if let WindowEvent::Focused(false) = event {
                    if handle.is_visible().unwrap_or(false) {
                        *handle.app_handle().state::<AppState>().spotlight_blurred_at.lock().unwrap() =
                            Some(Instant::now());
                    }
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

/// Horizontally centred, in the upper part of the screen the cursor is on.
fn place_spotlight(app: &AppHandle, window: &WebviewWindow) {
    let monitor = app
        .cursor_position()
        .ok()
        .and_then(|p| app.monitor_from_point(p.x, p.y).ok().flatten())
        .or_else(|| window.current_monitor().ok().flatten());
    let (Some(monitor), Ok(size)) = (monitor, window.outer_size()) else {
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
    // macOS: hand focus back to the app the user was in, unless a Cove window is open.
    #[cfg(target_os = "macos")]
    {
        let other_open = app
            .webview_windows()
            .iter()
            .any(|(label, w)| label.as_str() != SPOTLIGHT && w.is_visible().unwrap_or(false));
        if !other_open {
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
    let state = app.state::<AppState>();
    // Must run before Spotlight takes focus: remember which browser the user was in.
    *state.last_browser.lock().unwrap() = browser::frontmost();
    // The preloaded page failed (offline at startup, server restarted, ...): try again.
    if state.spotlight_loaded.load(Ordering::SeqCst) && !state.spotlight_ready.load(Ordering::SeqCst) {
        let _ = window.reload();
    }
    place_spotlight(app, &window);
    let _ = window.show();
    let _ = window.set_focus();
}

fn open_shortcut_window_inner(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(SHORTCUT) {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
        return;
    }
    let built = WebviewWindowBuilder::new(app, SHORTCUT, WebviewUrl::App("shortcut.html".into()))
        .title("Cove · Spotlight shortcut")
        .inner_size(440.0, 380.0)
        .resizable(false)
        .maximizable(false)
        .minimizable(false)
        .always_on_top(true)
        .center()
        .focused(true)
        .build();
    match built {
        Ok(w) => {
            let _ = w.set_focus();
        }
        Err(e) => eprintln!("Cove: could not open the shortcut window: {e}"),
    }
}

/// Shows the approval window for a pending "Connect to tray app" request.
fn open_connect_window(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(CONNECT) {
        // Already open: reload so it shows the latest request.
        let _ = w.eval("window.location.reload()");
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
        return;
    }
    let built = WebviewWindowBuilder::new(app, CONNECT, WebviewUrl::App("connect.html".into()))
        .title("Cove · Connect")
        .inner_size(440.0, 400.0)
        .resizable(false)
        .maximizable(false)
        .minimizable(false)
        .always_on_top(true)
        .center()
        .focused(true)
        .build();
    match built {
        Ok(w) => {
            let _ = w.set_focus();
        }
        Err(e) => eprintln!("Cove: could not open the connect window: {e}"),
    }
}

/// Saves a new Cove server and points every window at it.
fn apply_server(app: &AppHandle, origin: &str) -> Result<(), String> {
    {
        let state = app.state::<AppState>();
        let mut config = state.config.lock().unwrap();
        config.server_url = Some(origin.to_string());
        save_config(app, &config)?;
    }
    grant_remote(app, origin);
    // The Spotlight window points at the old server: rebuild it (hidden) for the new one.
    if let Some(w) = app.get_webview_window(SPOTLIGHT) {
        let _ = w.destroy();
    }
    let _ = build_spotlight(app, origin);
    refresh_tray(app);
    Ok(())
}

/// Forgets the saved Cove server (the "Disconnect tray app" button in Cove).
/// Closes the windows showing that server; the main window goes back to the setup page.
fn clear_server(app: &AppHandle) -> Result<(), String> {
    {
        let state = app.state::<AppState>();
        let mut config = state.config.lock().unwrap();
        config.server_url = None;
        save_config(app, &config)?;
    }
    if let Some(w) = app.get_webview_window(SPOTLIGHT) {
        let _ = w.destroy();
    }
    if let Some(origin) = build_server() {
        let _ = build_spotlight(app, &origin);
    }
    if let Some(main) = app.get_webview_window(MAIN) {
        let _ = main.destroy();
        let _ = build_main(app, false);
    }
    refresh_tray(app);
    Ok(())
}

// ---------------------------------------------------------------- tray

fn server_menu_label(app: &AppHandle) -> String {
    match current_server(app) {
        Some(origin) => format!("Connected to {}", origin.split("://").nth(1).unwrap_or(&origin)),
        None => "Not connected".to_string(),
    }
}

fn spotlight_menu_label(app: &AppHandle) -> String {
    format!("Search and Jump  ({})", pretty_shortcut(&current_shortcut(app)))
}

fn tray_tooltip(app: &AppHandle) -> String {
    format!(
        "Cove: click or press {} to search · right-click for menu",
        pretty_shortcut(&current_shortcut(app))
    )
}

/// Left-click on the tray icon toggles Spotlight, like other launchers.
fn on_tray_left_click(app: &AppHandle) {
    let just_closed = app
        .state::<AppState>()
        .spotlight_blurred_at
        .lock()
        .unwrap()
        .take()
        .is_some_and(|at| at.elapsed() < TRAY_REOPEN_GUARD);
    if just_closed {
        // This click is what took focus away and hid Spotlight; don't reopen it.
        return;
    }
    toggle_spotlight(app);
}

fn refresh_tray(app: &AppHandle) {
    let label = spotlight_menu_label(app);
    if let Some(item) = app.state::<AppState>().tray_spotlight_item.lock().unwrap().as_ref() {
        let _ = item.set_text(label);
    }
    if let Some(item) = app.state::<AppState>().tray_server_item.lock().unwrap().as_ref() {
        let _ = item.set_text(server_menu_label(app));
    }
    if let Some(tray) = app.tray_by_id(TRAY) {
        let _ = tray.set_tooltip(Some(tray_tooltip(app)));
    }
}

fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let spotlight = MenuItem::with_id(app, "spotlight", spotlight_menu_label(app), true, None::<&str>)?;
    let open = MenuItem::with_id(app, "open", "Open Cove", true, None::<&str>)?;
    let change = MenuItem::with_id(app, "shortcut", "Change shortcut…", true, None::<&str>)?;
    let at_login = app.autolaunch().is_enabled().unwrap_or(false);
    let autostart = CheckMenuItem::with_id(app, "autostart", "Open at login", true, at_login, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let separator2 = PredefinedMenuItem::separator(app)?;
    let quit = MenuItem::with_id(app, "quit", "Quit Cove", true, None::<&str>)?;
    let server = MenuItem::with_id(app, "server", server_menu_label(app), false, None::<&str>)?;
    let separator0 = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(
        app,
        &[&server, &separator0, &spotlight, &open, &separator, &change, &autostart, &separator2, &quit],
    )?;
    *app.state::<AppState>().tray_spotlight_item.lock().unwrap() = Some(spotlight);
    *app.state::<AppState>().tray_server_item.lock().unwrap() = Some(server);

    let mut tray = TrayIconBuilder::with_id(TRAY)
        .tooltip(tray_tooltip(app))
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(move |app, event| match event.id.as_ref() {
            "open" => show_main(app),
            "spotlight" => toggle_spotlight(app),
            "shortcut" => open_shortcut_window_inner(app),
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
                on_tray_left_click(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

// ---------------------------------------------------------------- commands

#[tauri::command]
fn get_config(app: AppHandle) -> ConfigView {
    let shortcut = current_shortcut(&app);
    ConfigView {
        server_url: current_server(&app),
        build_server_url: build_server(),
        shortcut_label: pretty_shortcut(&shortcut),
        shortcut,
        default_shortcut: DEFAULT_SHORTCUT.to_string(),
        version: app.package_info().version.to_string(),
    }
}

// Commands that create windows are async: creating a window from a sync command can
// deadlock on Windows.
#[tauri::command]
async fn set_server_url(app: AppHandle, url: String) -> Result<String, String> {
    let origin = normalize_origin(&url)?;
    apply_server(&app, &origin)?;
    Ok(origin)
}

/// The "Connect to tray app" request waiting for approval (bundled connect window only).
#[tauri::command]
fn get_pending_connect(app: AppHandle) -> Option<PendingConnect> {
    let origin = app.state::<AppState>().pending_connect.lock().unwrap().clone()?;
    Some(PendingConnect { origin, current: current_server(&app) })
}

/// Approve or decline the pending request. Approving connects the tray app to that Cove.
#[tauri::command]
async fn resolve_connect(app: AppHandle, approve: bool) -> Result<Option<String>, String> {
    let origin = app.state::<AppState>().pending_connect.lock().unwrap().take();
    let Some(origin) = origin else {
        return Err("This request has expired. Click Connect to tray app in Cove again.".into());
    };
    if !approve {
        bridge::record_decline(&app, origin);
        return Ok(None);
    }
    apply_server(&app, &origin)?;
    // The main window may still show the setup page or the old server: send it to the new one.
    if let Some(main) = app.get_webview_window(MAIN) {
        if let Ok(url) = Url::parse(&format!("{origin}/home")) {
            let _ = main.navigate(url);
        }
    }
    Ok(Some(origin))
}

#[tauri::command]
fn close_connect_window(app: AppHandle) {
    if let Some(w) = app.get_webview_window(CONNECT) {
        let _ = w.close();
    }
}

/// Spotlight: open in the browser the user was in (new tab), else the default browser.
/// Main window: always the default browser.
#[tauri::command]
fn open_in_browser(app: AppHandle, window: tauri::Window, url: String) -> Result<(), String> {
    let parsed = Url::parse(&url).map_err(|_| "Not a valid link".to_string())?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err("Only web links can be opened".into());
    }
    if window.label() != SPOTLIGHT {
        return app
            .opener()
            .open_url(parsed.as_str(), None::<&str>)
            .map_err(|e| e.to_string());
    }
    let target = app.state::<AppState>().last_browser.lock().unwrap().clone();
    // Open first, while Cove still owns the foreground and may hand it to the browser.
    let opened = match &target {
        Some(browser) => browser.open(parsed.as_str()).map_err(|e| {
            eprintln!("Cove: could not open the link in {}: {e}", browser.name);
        }),
        None => Err(()),
    };
    let result = match opened {
        Ok(()) => Ok(()),
        Err(()) => app
            .opener()
            .open_url(parsed.as_str(), None::<&str>)
            .map_err(|e| e.to_string()),
    };
    hide_spotlight_window(&app);
    result
}

#[tauri::command]
fn hide_spotlight(app: AppHandle) {
    hide_spotlight_window(&app);
}

/// The Spotlight page reports its height so the window fits it (no dead, click-blocking area).
#[tauri::command]
fn resize_spotlight(app: AppHandle, height: f64) -> Result<(), String> {
    if !height.is_finite() {
        return Err("Invalid height".into());
    }
    let Some(w) = app.get_webview_window(SPOTLIGHT) else {
        return Ok(());
    };
    let h = height.clamp(SPOTLIGHT_MIN_HEIGHT, SPOTLIGHT_MAX_HEIGHT);
    w.set_size(LogicalSize::new(SPOTLIGHT_WIDTH, h)).map_err(|e| e.to_string())
}

#[tauri::command]
fn get_spotlight_shortcut(app: AppHandle) -> String {
    current_shortcut(&app)
}

#[tauri::command]
fn set_spotlight_shortcut(app: AppHandle, shortcut: String) -> Result<String, String> {
    let wanted = shortcut.trim().to_string();
    validate_shortcut(&wanted)?;
    let next: Shortcut = wanted
        .parse()
        .map_err(|_| format!("\"{wanted}\" isn't a shortcut Cove understands"))?;
    let shortcuts = app.global_shortcut();
    let _ = shortcuts.unregister_all();
    if let Err(e) = shortcuts.register(next) {
        // Put the previous shortcut back.
        let _ = sync_shortcut(&app);
        return Err(format!(
            "{} is taken by Windows, macOS or another app. Try a different combination. ({e})",
            pretty_shortcut(&wanted)
        ));
    }
    {
        let state = app.state::<AppState>();
        let mut config = state.config.lock().unwrap();
        config.shortcut = Some(wanted.clone());
        save_config(&app, &config)?;
    }
    // Still recording in a settings window: stay released until it loses focus.
    if app.state::<AppState>().shortcut_paused.load(Ordering::SeqCst) {
        let _ = shortcuts.unregister_all();
    }
    refresh_tray(&app);
    Ok(wanted)
}

/// Releases the global shortcut while a settings page records a new one, so the
/// keys reach the page instead of opening Spotlight.
#[tauri::command]
fn pause_spotlight_shortcut(app: AppHandle, paused: bool) -> Result<(), String> {
    app.state::<AppState>().shortcut_paused.store(paused, Ordering::SeqCst);
    sync_shortcut(&app)
}

/// Called by the Cove web app once the Spotlight page is up and running.
#[tauri::command]
fn spotlight_ready(app: AppHandle) {
    app.state::<AppState>().spotlight_ready.store(true, Ordering::SeqCst);
}

#[tauri::command]
async fn show_main_window(app: AppHandle) {
    show_main(&app);
}

#[tauri::command]
async fn open_shortcut_window(app: AppHandle) {
    open_shortcut_window_inner(&app);
}

#[tauri::command]
fn close_shortcut_window(app: AppHandle) {
    if let Some(w) = app.get_webview_window(SHORTCUT) {
        let _ = w.close();
    }
    resume_shortcut(&app);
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
            resize_spotlight,
            get_spotlight_shortcut,
            set_spotlight_shortcut,
            pause_spotlight_shortcut,
            spotlight_ready,
            show_main_window,
            open_shortcut_window,
            close_shortcut_window,
            get_pending_connect,
            resolve_connect,
            close_connect_window
        ])
        .on_window_event(|window, event| match window.label() {
            // Closing the main window keeps Cove in the tray so the shortcut keeps working.
            MAIN => match event {
                WindowEvent::CloseRequested { api, .. } => {
                    api.prevent_close();
                    hide_main(window);
                    resume_shortcut(window.app_handle());
                }
                WindowEvent::Focused(false) => resume_shortcut(window.app_handle()),
                _ => {}
            },
            // Never leave the shortcut released if a recorder is abandoned.
            SHORTCUT => {
                if matches!(event, WindowEvent::Focused(false) | WindowEvent::Destroyed) {
                    resume_shortcut(window.app_handle());
                }
            }
            // Closing the approval window without choosing declines the request.
            CONNECT => {
                if matches!(event, WindowEvent::Destroyed) {
                    let app = window.app_handle();
                    let pending = app.state::<AppState>().pending_connect.lock().unwrap().take();
                    if let Some(origin) = pending {
                        bridge::record_decline(app, origin);
                    }
                }
            }
            _ => {}
        })
        .setup(|app| {
            let handle = app.handle().clone();
            *app.state::<AppState>().config.lock().unwrap() = load_config(&handle);

            // macOS: menu-bar app until the main window is opened.
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);

            let server = current_server(&handle);
            if let Some(origin) = &server {
                grant_remote(&handle, origin);
            }

            if let Err(e) = sync_shortcut(&handle) {
                eprintln!("Cove: {e}");
            }

            build_tray(&handle)?;

            // Lets Cove in a browser see this app and ask to connect (Settings →
            // Spotlight & desktop → Connect to tray app), so nobody types the address.
            bridge::start(handle.clone());

            // Always start in the tray. The main window loads in the background (it keeps
            // the session warm) and is only shown on first run, to connect a server.
            build_main(&handle, false)?;
            match &server {
                Some(origin) => {
                    // Preload Spotlight so the first shortcut press opens instantly.
                    let _ = build_spotlight(&handle, origin);
                }
                None => show_main(&handle),
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Cove");

    app.run(|app, event| match event {
        // Closing every window must not quit Cove: it lives in the tray. Quit from the tray menu.
        RunEvent::ExitRequested { code: None, api, .. } => api.prevent_exit(),
        // macOS: clicking the Dock icon brings the main window back.
        #[cfg(target_os = "macos")]
        RunEvent::Reopen { .. } => show_main(app),
        _ => {
            let _ = app;
        }
    });
}

// ---------------------------------------------------------------- tests

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_shortcuts_that_clash_with_typing() {
        assert!(validate_shortcut("K").is_err());
        assert!(validate_shortcut("Shift+K").is_err());
        assert!(validate_shortcut("Control+Space").is_ok());
        assert!(validate_shortcut("Alt+Shift+K").is_ok());
        assert!(validate_shortcut("Super+Digit1").is_ok());
        assert!(validate_shortcut("F9").is_ok());
        assert!(validate_shortcut("Shift+F12").is_ok());
    }

    #[test]
    fn macos_keeps_its_system_shortcuts() {
        for s in ["Super+Q", "Super+W", "Super+H", "Super+M", "Super+Tab", "Super+Space", "Alt+Super+Escape", "Control+Super+Q"] {
            assert!(macos_reserved(s).is_some(), "{s} is a macOS system shortcut");
        }
        // Order, case and aliases don't matter: the recorder writes Control, Alt, Shift, Super; a hand-edited cove.json may not.
        for s in ["super+q", "Command+KeyQ", "CmdOrCtrl+Q", "Super+Alt+Escape", "Super+Alt+Esc", "Super+Control+Q", "Cmd+tab"] {
            assert!(macos_reserved(s).is_some(), "{s} is a macOS system shortcut");
        }
        for s in ["Alt+Space", "Control+Space", "Control+Q", "Alt+Q", "Super+Alt+Q", "Super+Digit1", "Control+Shift+K", "Super+Shift+K", "F9"] {
            assert!(macos_reserved(s).is_none(), "{s} is free");
        }
    }

    #[test]
    fn reserved_message_names_the_combo_pressed() {
        let msg = reserved_message("Super+Q").expect("reserved");
        assert!(msg.contains(&pretty_shortcut("Super+Q")), "{msg}");
        assert!(msg.contains("Quit"), "{msg}");
        let msg = reserved_message("Super+Tab").expect("reserved");
        assert!(msg.contains(&pretty_shortcut("Super+Tab")), "{msg}");
        assert!(reserved_message("Alt+Space").is_none());
    }

    #[test]
    fn only_macos_refuses_a_system_shortcut() {
        assert!(validate_shortcut_on("Super+Q", true).is_err());
        assert!(validate_shortcut_on("Super+Tab", true).is_err());
        assert!(validate_shortcut_on("Alt+Space", true).is_ok());
        assert!(validate_shortcut_on("Super+Digit1", true).is_ok());
        assert!(validate_shortcut_on("Super+Q", false).is_ok());
        // the typing-clash rule still applies on both
        assert!(validate_shortcut_on("Shift+K", true).is_err());
        assert!(validate_shortcut_on("Shift+K", false).is_err());
    }

    #[test]
    fn a_saved_reserved_shortcut_falls_back_to_the_default_on_macos() {
        assert_eq!(effective_shortcut(None, true), DEFAULT_SHORTCUT);
        assert_eq!(effective_shortcut(Some("Super+Q"), true), DEFAULT_SHORTCUT);
        assert_eq!(effective_shortcut(Some("Control+Shift+K"), true), "Control+Shift+K");
        assert_eq!(effective_shortcut(Some("Super+Q"), false), "Super+Q");
    }

    #[test]
    fn recorded_shortcuts_parse() {
        for s in ["Control+Space", "Alt+Space", "Control+Shift+K", "Super+Alt+1", "Control+Backquote", "F9"] {
            assert!(s.parse::<Shortcut>().is_ok(), "{s} should parse");
        }
    }

    #[cfg(not(target_os = "macos"))]
    #[test]
    fn pretty_labels() {
        assert_eq!(pretty_shortcut("Control+Shift+Space"), "Ctrl+Shift+Space");
        assert_eq!(pretty_shortcut("Super+Alt+K"), "Win+Alt+K");
    }

    #[test]
    fn normalizes_server_origin() {
        assert_eq!(normalize_origin("cove.example.com/home").unwrap(), "https://cove.example.com");
        assert!(normalize_origin("ftp://x").is_err());
    }
}
