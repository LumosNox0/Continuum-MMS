//! Serves the studio, the installed language packs, and the sample library.
//!
//! The studio is embedded in the executable. Language packs and samples are optional
//! installer features, so they stay on disk next to it and are detected at runtime.

use std::fs;
use std::path::{Component, Path, PathBuf};

use percent_encoding::percent_decode_str;
use serde_json::{json, Map, Value};
use tauri::http::{header, Request, Response, StatusCode};

const PACK_IDS: [&str; 2] = ["msls", "mslc"];

type Reply = Response<Vec<u8>>;

/// Answers one request from the webview. `embedded` looks up a studio asset and
/// returns its bytes and MIME type.
pub fn respond(
    root: &Path,
    request: &Request<Vec<u8>>,
    embedded: impl Fn(&str) -> Option<(Vec<u8>, String)>,
) -> Reply {
    let path = percent_decode_str(request.uri().path()).decode_utf8_lossy();

    if path == "/__runtime/packs.json" {
        return Response::builder()
            .header(header::CONTENT_TYPE, "application/json; charset=utf-8")
            .header(header::CACHE_CONTROL, "no-store")
            .body(capabilities(root).to_string().into_bytes())
            .expect("valid response");
    }

    for folder in ["languages", "samples"] {
        let Some(rel) = path
            .strip_prefix('/')
            .and_then(|p| p.strip_prefix(folder))
            .and_then(|p| p.strip_prefix('/'))
        else {
            continue;
        };
        return match resolve(&root.join(folder), rel).and_then(|file| fs::read(file).ok()) {
            Some(bytes) => file_reply(bytes, mime_type(rel), range_header(request)),
            None => not_found(),
        };
    }

    let asset = if path == "/" { "index.html" } else { &*path };
    match embedded(asset) {
        Some((bytes, mime)) => file_reply(bytes, &mime, range_header(request)),
        None => not_found(),
    }
}

/// Reports which optional installer features are present on disk. The shape matches
/// `RuntimeCapabilities` in `languages/core/packRegistry.ts`.
fn capabilities(root: &Path) -> Value {
    let packs: Map<String, Value> = PACK_IDS
        .iter()
        .map(|id| (id.to_string(), describe_pack(root, id)))
        .collect();
    let samples_available = fs::read_dir(root.join("samples"))
        .map(|mut entries| entries.next().is_some())
        .unwrap_or(false);

    json!({
        "mode": "desktop-hosted",
        "packs": packs,
        "samplesAvailable": samples_available,
    })
}

fn describe_pack(root: &Path, id: &str) -> Value {
    let dir = root.join("languages").join(id);
    let manifest_path = dir.join("pack.json");
    if !manifest_path.is_file() || !dir.join("pack.mjs").is_file() {
        return json!({ "id": id, "installed": false });
    }

    let manifest = fs::read(manifest_path)
        .map_err(|err| err.to_string())
        .and_then(|raw| serde_json::from_slice::<Value>(&raw).map_err(|err| err.to_string()));
    match manifest {
        Ok(manifest) => json!({
            "id": id,
            "installed": true,
            "manifest": manifest,
            "moduleUrl": format!("/languages/{id}/pack.mjs"),
        }),
        Err(error) => json!({ "id": id, "installed": false, "error": error }),
    }
}

/// Joins a decoded URL path onto `base`, refusing anything that could leave it
/// (`..`, absolute paths, drive letters).
fn resolve(base: &Path, rel: &str) -> Option<PathBuf> {
    let rel = Path::new(rel);
    let safe = rel
        .components()
        .all(|part| matches!(part, Component::Normal(_)));
    let full = base.join(rel);
    (safe && full.is_file()).then_some(full)
}

fn mime_type(path: &str) -> &'static str {
    let ext = Path::new(path)
        .extension()
        .and_then(|ext| ext.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    match ext.as_str() {
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "json" => "application/json; charset=utf-8",
        "csv" => "text/csv; charset=utf-8",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "wav" => "audio/wav",
        "mp3" => "audio/mpeg",
        "mp4" => "video/mp4",
        "webm" => "video/webm",
        _ => "application/octet-stream",
    }
}

fn range_header(request: &Request<Vec<u8>>) -> Option<&str> {
    request.headers().get(header::RANGE)?.to_str().ok()
}

/// Builds a 200, or a 206/416 when the media player asks for part of a file. Seeking
/// in `<video>` and `<audio>` depends on this.
fn file_reply(bytes: Vec<u8>, mime: &str, range: Option<&str>) -> Reply {
    let total = bytes.len();
    let reply = Response::builder()
        .header(header::CONTENT_TYPE, mime)
        .header(header::ACCEPT_RANGES, "bytes");

    match range.map(|value| parse_range(value, total)) {
        None | Some(ByteRange::Ignore) => reply.body(bytes),
        Some(ByteRange::Slice(start, end)) => reply
            .status(StatusCode::PARTIAL_CONTENT)
            .header(
                header::CONTENT_RANGE,
                format!("bytes {start}-{end}/{total}"),
            )
            .body(bytes[start..=end].to_vec()),
        Some(ByteRange::Unsatisfiable) => reply
            .status(StatusCode::RANGE_NOT_SATISFIABLE)
            .header(header::CONTENT_RANGE, format!("bytes */{total}"))
            .body(Vec::new()),
    }
    .expect("valid response")
}

#[derive(Debug, PartialEq)]
enum ByteRange {
    /// Malformed or multi-part: the spec allows answering with the whole file.
    Ignore,
    /// Inclusive start and end offsets.
    Slice(usize, usize),
    Unsatisfiable,
}

fn parse_range(value: &str, total: usize) -> ByteRange {
    let Some((first, last)) = value
        .strip_prefix("bytes=")
        .and_then(|spec| spec.split_once('-'))
    else {
        return ByteRange::Ignore;
    };

    let (start, end) = match (first.parse::<usize>(), last.parse::<usize>()) {
        (Ok(start), Ok(end)) if start <= end => (start, end),
        (Ok(start), Err(_)) if last.is_empty() => (start, usize::MAX),
        (Err(_), Ok(0)) if first.is_empty() => return ByteRange::Unsatisfiable,
        (Err(_), Ok(suffix)) if first.is_empty() => (total.saturating_sub(suffix), usize::MAX),
        _ => return ByteRange::Ignore,
    };
    if start >= total {
        return ByteRange::Unsatisfiable;
    }
    ByteRange::Slice(start, end.min(total - 1))
}

fn not_found() -> Reply {
    Response::builder()
        .status(StatusCode::NOT_FOUND)
        .header(header::CONTENT_TYPE, "text/plain; charset=utf-8")
        .body(b"Not found".to_vec())
        .expect("valid response")
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A throwaway install folder with the MSLS pack and one sample, but no MSLC pack.
    struct Install(PathBuf);

    impl Install {
        fn new(name: &str) -> Self {
            let base = std::env::temp_dir().join(format!("continuum-{name}-{}", std::process::id()));
            let root = base.join("app");
            fs::create_dir_all(root.join("languages/msls")).unwrap();
            fs::create_dir_all(root.join("samples/curves")).unwrap();
            fs::write(root.join("languages/msls/pack.json"), r#"{"id":"msls"}"#).unwrap();
            fs::write(root.join("languages/msls/pack.mjs"), "export default 1").unwrap();
            fs::write(root.join("samples/curves/a b.csv"), "0123456789").unwrap();
            fs::write(root.join("private.txt"), "private").unwrap();
            Self(base)
        }

        fn get(&self, uri: &str, range: Option<&str>) -> Reply {
            let mut request = Request::builder().uri(format!("continuum://localhost{uri}"));
            if let Some(range) = range {
                request = request.header(header::RANGE, range);
            }
            respond(
                &self.0.join("app"),
                &request.body(Vec::new()).unwrap(),
                |path| (path == "index.html").then(|| (b"<html>".to_vec(), "text/html".into())),
            )
        }
    }

    impl Drop for Install {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn reports_only_the_installed_features() {
        let install = Install::new("caps");
        let reply = install.get("/__runtime/packs.json", None);
        let caps: Value = serde_json::from_slice(reply.body()).unwrap();
        assert_eq!(caps["packs"]["msls"]["installed"], true);
        assert_eq!(
            caps["packs"]["msls"]["moduleUrl"],
            "/languages/msls/pack.mjs"
        );
        assert_eq!(caps["packs"]["mslc"]["installed"], false);
        assert_eq!(caps["samplesAvailable"], true);
    }

    #[test]
    fn serves_the_studio_packs_and_samples() {
        let install = Install::new("serve");
        assert_eq!(install.get("/", None).body(), b"<html>");

        let pack = install.get("/languages/msls/pack.mjs", None);
        assert_eq!(pack.status(), StatusCode::OK);
        // Browsers refuse to import a module served with any other type.
        assert_eq!(
            pack.headers()[header::CONTENT_TYPE],
            "text/javascript; charset=utf-8"
        );

        let sample = install.get("/samples/curves/a%20b.csv?v=1", None);
        assert_eq!(sample.body(), b"0123456789");
        assert_eq!(
            install.get("/samples/missing.csv", None).status(),
            StatusCode::NOT_FOUND
        );
    }

    #[test]
    fn refuses_paths_outside_the_served_folders() {
        let install = Install::new("escape");
        for uri in [
            "/samples/../private.txt",
            "/samples/%2e%2e/private.txt",
            "/samples/curves/%2e%2e/%2e%2e/private.txt",
            "/samples/..%5cprivate.txt",
            "/samples/%2fetc/passwd",
            "/samples/C:%5cWindows%5cwin.ini",
        ] {
            assert_eq!(
                install.get(uri, None).status(),
                StatusCode::NOT_FOUND,
                "{uri}"
            );
        }
    }

    #[test]
    fn answers_range_requests() {
        let install = Install::new("range");
        let uri = "/samples/curves/a%20b.csv";
        for (range, body, content_range) in [
            ("bytes=2-4", "234", "bytes 2-4/10"),
            ("bytes=7-", "789", "bytes 7-9/10"),
            ("bytes=-3", "789", "bytes 7-9/10"),
            ("bytes=5-999", "56789", "bytes 5-9/10"),
        ] {
            let reply = install.get(uri, Some(range));
            assert_eq!(reply.status(), StatusCode::PARTIAL_CONTENT, "{range}");
            assert_eq!(reply.body(), body.as_bytes(), "{range}");
            assert_eq!(
                reply.headers()[header::CONTENT_RANGE],
                content_range,
                "{range}"
            );
        }

        let past_end = install.get(uri, Some("bytes=10-"));
        assert_eq!(past_end.status(), StatusCode::RANGE_NOT_SATISFIABLE);
        assert_eq!(
            install.get(uri, Some("bytes=4-2")).status(),
            StatusCode::OK
        );
    }

    #[test]
    fn handles_ranges_on_empty_files() {
        assert_eq!(parse_range("bytes=0-", 0), ByteRange::Unsatisfiable);
        assert_eq!(parse_range("bytes=-5", 0), ByteRange::Unsatisfiable);
    }
}
