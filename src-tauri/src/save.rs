//! Native "Save As" for exports and source files.

use std::path::Path;

use percent_encoding::percent_decode_str;
use tauri::ipc::{InvokeBody, Request};
use tauri::WebviewWindow;
use tauri_plugin_dialog::DialogExt;

/// Request header carrying the suggested file name, percent-encoded as UTF-8.
const FILENAME_HEADER: &str = "x-filename";

/// Asks where to save the raw request body and writes it there. Returns the chosen
/// file name, or `None` if the user cancelled.
///
/// The page never supplies the destination itself, so it cannot write to a location
/// the user did not pick.
#[tauri::command]
pub async fn save_file(
    window: WebviewWindow,
    request: Request<'_>,
) -> Result<Option<String>, String> {
    let suggested = request
        .headers()
        .get(FILENAME_HEADER)
        .and_then(|value| value.to_str().ok())
        .map(|value| percent_decode_str(value).decode_utf8_lossy().into_owned())
        .ok_or("Missing file name.")?;
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("Expected binary file contents.".into());
    };

    let mut dialog = window
        .dialog()
        .file()
        .set_parent(&window)
        .set_file_name(&suggested);
    if let Some(ext) = Path::new(&suggested).extension().and_then(|e| e.to_str()) {
        dialog = dialog.add_filter(format!("{} file", ext.to_uppercase()), &[ext]);
    }

    let Some(target) = dialog.blocking_save_file() else {
        return Ok(None);
    };
    let path = target.into_path().map_err(|err| err.to_string())?;
    std::fs::write(&path, bytes)
        .map_err(|err| format!("Could not save {}: {err}", path.display()))?;

    Ok(Some(
        path.file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or(suggested),
    ))
}
