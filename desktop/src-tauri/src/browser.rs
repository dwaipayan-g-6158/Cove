//! Remembers which browser the user was in when they summoned Spotlight, so the link
//! they pick opens as a new tab in *that* browser rather than the system default.
//!
//! - Windows: the program behind the foreground window (chrome.exe, msedge.exe, ...).
//! - macOS: the bundle identifier of the frontmost app (com.google.Chrome, ...).
//!
//! Anything that isn't a known browser returns `None`, and the caller falls back to
//! the default browser.

#[cfg(any(windows, target_os = "macos"))]
use std::process::{Command, Stdio};

#[derive(Clone, Debug)]
pub struct Browser {
    /// Friendly name, e.g. "Chrome". Used in logs.
    pub name: &'static str,
    #[cfg(windows)]
    exe: std::path::PathBuf,
    /// HWND of the browser window that was in front (stored as an integer so it is Send).
    #[cfg(windows)]
    window: isize,
    /// Firefox-family browsers take `-new-tab <url>`; Chromium-family take the bare URL.
    #[cfg(windows)]
    firefox: bool,
    #[cfg(target_os = "macos")]
    bundle_id: String,
}

// ---------------------------------------------------------------- Windows

/// (executable file name, display name, firefox family)
#[cfg(windows)]
const KNOWN: &[(&str, &str, bool)] = &[
    ("chrome.exe", "Chrome", false),
    ("msedge.exe", "Edge", false),
    ("brave.exe", "Brave", false),
    ("vivaldi.exe", "Vivaldi", false),
    ("opera.exe", "Opera", false),
    ("arc.exe", "Arc", false),
    ("chromium.exe", "Chromium", false),
    ("thorium.exe", "Thorium", false),
    ("firefox.exe", "Firefox", true),
    ("librewolf.exe", "LibreWolf", true),
    ("waterfox.exe", "Waterfox", true),
    ("floorp.exe", "Floorp", true),
    ("zen.exe", "Zen", true),
];

#[cfg(windows)]
pub fn frontmost() -> Option<Browser> {
    use std::{ffi::OsString, os::windows::ffi::OsStringExt, path::PathBuf};
    use windows_sys::Win32::{
        Foundation::CloseHandle,
        System::Threading::{
            OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
            PROCESS_QUERY_LIMITED_INFORMATION,
        },
        UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId},
    };

    // SAFETY: plain Win32 calls with checked handles; the process handle is always closed.
    unsafe {
        let hwnd = GetForegroundWindow();
        if hwnd.is_null() {
            return None;
        }
        let mut pid = 0u32;
        GetWindowThreadProcessId(hwnd, &mut pid);
        if pid == 0 || pid == std::process::id() {
            return None;
        }
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if process.is_null() {
            return None;
        }
        let mut buf = [0u16; 1024];
        let mut len = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(process, PROCESS_NAME_WIN32, buf.as_mut_ptr(), &mut len);
        CloseHandle(process);
        if ok == 0 || len == 0 {
            return None;
        }
        let exe = PathBuf::from(OsString::from_wide(&buf[..len as usize]));
        let file = exe.file_name()?.to_string_lossy().to_lowercase();
        let &(_, name, firefox) = KNOWN.iter().find(|(f, _, _)| *f == file)?;
        Some(Browser { name, exe, window: hwnd as isize, firefox })
    }
}

#[cfg(windows)]
impl Browser {
    /// Brings the remembered browser window back to the front and hands it the URL.
    /// Chromium and Firefox both pass a URL argument to the running instance, which
    /// opens it as a new tab in that (last active) window.
    pub fn open(&self, url: &str) -> std::io::Result<()> {
        use windows_sys::Win32::{
            Foundation::HWND,
            UI::WindowsAndMessaging::{AllowSetForegroundWindow, IsWindow, SetForegroundWindow},
        };
        const ASFW_ANY: u32 = u32::MAX;
        // SAFETY: the HWND is only used after IsWindow confirms it still exists.
        unsafe {
            // Cove owns the foreground right now (Spotlight was focused); let the browser take it.
            AllowSetForegroundWindow(ASFW_ANY);
            let hwnd = self.window as HWND;
            if IsWindow(hwnd) != 0 {
                SetForegroundWindow(hwnd);
            }
        }
        let mut cmd = Command::new(&self.exe);
        if self.firefox {
            cmd.arg("-new-tab");
        }
        cmd.arg(url)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map(|_| ())
    }
}

// ---------------------------------------------------------------- macOS

/// (bundle identifier, display name)
#[cfg(target_os = "macos")]
const KNOWN: &[(&str, &str)] = &[
    ("com.apple.Safari", "Safari"),
    ("com.apple.SafariTechnologyPreview", "Safari Technology Preview"),
    ("com.google.Chrome", "Chrome"),
    ("com.google.Chrome.beta", "Chrome Beta"),
    ("com.google.Chrome.dev", "Chrome Dev"),
    ("com.google.Chrome.canary", "Chrome Canary"),
    ("com.microsoft.edgemac", "Edge"),
    ("com.microsoft.edgemac.Beta", "Edge Beta"),
    ("com.microsoft.edgemac.Dev", "Edge Dev"),
    ("com.brave.Browser", "Brave"),
    ("com.brave.Browser.beta", "Brave Beta"),
    ("com.vivaldi.Vivaldi", "Vivaldi"),
    ("com.operasoftware.Opera", "Opera"),
    ("company.thebrowser.Browser", "Arc"),
    ("company.thebrowser.dia", "Dia"),
    ("org.chromium.Chromium", "Chromium"),
    ("org.mozilla.firefox", "Firefox"),
    ("org.mozilla.firefoxdeveloperedition", "Firefox Developer Edition"),
    ("org.mozilla.nightly", "Firefox Nightly"),
    ("io.gitlab.librewolf-community", "LibreWolf"),
    ("app.zen-browser.zen", "Zen"),
    ("one.ablaze.floorp", "Floorp"),
    ("com.kagi.kagimacOS", "Orion"),
];

#[cfg(target_os = "macos")]
pub fn frontmost() -> Option<Browser> {
    use objc2_app_kit::NSWorkspace;
    let app = NSWorkspace::sharedWorkspace().frontmostApplication()?;
    let id = app.bundleIdentifier()?.to_string();
    let &(_, name) = KNOWN.iter().find(|(b, _)| b.eq_ignore_ascii_case(&id))?;
    Some(Browser { name, bundle_id: id })
}

#[cfg(target_os = "macos")]
impl Browser {
    /// `open -b <bundle> <url>` activates the browser and opens the URL as a new tab
    /// in its front window.
    pub fn open(&self, url: &str) -> std::io::Result<()> {
        Command::new("/usr/bin/open")
            .arg("-b")
            .arg(&self.bundle_id)
            .arg(url)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map(|_| ())
    }
}

// ---------------------------------------------------------------- other platforms

#[cfg(not(any(windows, target_os = "macos")))]
pub fn frontmost() -> Option<Browser> {
    None
}

#[cfg(not(any(windows, target_os = "macos")))]
impl Browser {
    pub fn open(&self, _url: &str) -> std::io::Result<()> {
        Err(std::io::Error::new(std::io::ErrorKind::Unsupported, "not supported on this platform"))
    }
}
