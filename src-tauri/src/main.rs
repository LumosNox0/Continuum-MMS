// Release builds are GUI-only: do not open a console window on Windows.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod host;
mod save;

use std::path::PathBuf;

use tauri::window::Color;
use tauri::{App, Manager, WebviewUrl, WebviewWindowBuilder};

const MAIN_WINDOW: &str = "main";
const SCHEME: &str = "continuum";

/// Folder holding the optional `languages/` and `samples/` installer features.
fn install_dir() -> PathBuf {
    std::env::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(PathBuf::from))
        .unwrap_or_default()
}

/// Windows 11 ships WebView2, but some Windows 10 machines do not have it. Without
/// this check the app would exit without showing anything.
#[cfg(windows)]
fn ensure_webview2() -> bool {
    if tauri::webview_version().is_ok() {
        return true;
    }
    let answer = rfd::MessageDialog::new()
        .set_level(rfd::MessageLevel::Warning)
        .set_title("Continuum-MMS")
        .set_description(
            "Continuum-MMS needs the Microsoft Edge WebView2 Runtime, which is not installed.\n\n\
             Open the Microsoft download page now?",
        )
        .set_buttons(rfd::MessageButtons::YesNo)
        .show();
    if answer == rfd::MessageDialogResult::Yes {
        let _ = std::process::Command::new("explorer.exe")
            .arg("https://developer.microsoft.com/microsoft-edge/webview2/")
            .spawn();
    }
    false
}

fn open_main_window(app: &App) -> tauri::Result<()> {
    // `tauri dev` loads the Vite server. Packaged builds load everything from the
    // `continuum` scheme, so the studio, language packs, and samples share an origin.
    let url = if tauri::is_dev() {
        WebviewUrl::App("index.html".into())
    } else {
        let url = format!("{SCHEME}://localhost/");
        WebviewUrl::CustomProtocol(url.parse().expect("valid app URL"))
    };

    WebviewWindowBuilder::new(app, MAIN_WINDOW, url)
        .title("Continuum-MMS")
        .inner_size(1440.0, 900.0)
        .min_inner_size(960.0, 600.0)
        .prevent_overflow()
        .center()
        .background_color(Color(0x0b, 0x0e, 0x14, 0xff))
        // Tauri's own file-drop handling blocks HTML5 drag and drop on Windows, which
        // the Workspace Explorer uses to move files and folders.
        .disable_drag_drop_handler()
        .build()?;
    Ok(())
}

fn main() {
    #[cfg(windows)]
    if !ensure_webview2() {
        return;
    }

    let root = install_dir();

    tauri::Builder::default()
        // Must be the first plugin. Two running copies would overwrite each other's
        // workspace, so a second launch focuses the existing window instead.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .register_uri_scheme_protocol(SCHEME, move |ctx, request| {
            let assets = ctx.app_handle().asset_resolver();
            host::respond(&root, &request, |path| {
                assets
                    .get(path.to_owned())
                    .map(|asset| (asset.bytes, asset.mime_type))
            })
        })
        .invoke_handler(tauri::generate_handler![save::save_file])
        .setup(|app| {
            open_main_window(app)?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("failed to start Continuum-MMS");
}
