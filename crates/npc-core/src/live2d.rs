//! Live2D model library: the Cubism 4/5 export folders sitting in
//! `{data_dir}/live2d/`.
//!
//! The third display mode, alongside [`crate::vrm`] and [`crate::sprite`].
//! Unlike those two, a Live2D model is not one file: the `.model3.json` an
//! editor exports names its `.moc3`, textures, physics, expressions and
//! motions by **relative path**, so a model is a whole folder and has to be
//! served with that folder's layout intact. The library is therefore one
//! sub-folder per model (`live2d/<model>/…`), identified by the folder's
//! name, and every file is addressed as `<model>` plus a relative path
//! inside it.
//!
//! Same rules as the other libraries otherwise: the folder *is* the library
//! (a model copied in by hand is listed on the next read), and every name and
//! path is validated before it reaches the filesystem, because both arrive
//! from HTTP paths where a `..` would otherwise read or write anywhere on
//! disk. Paths are additionally checked after resolving symlinks, so a link
//! inside a model folder can't be used to serve a file from outside it.
//!
//! The Cubism Core runtime is **not** part of this library and never touches
//! the server: it is licensed separately, so the browser fetches it from the
//! URL in `config.character.live2d_core_url` only after the operator has
//! agreed to its licence (see the web UI's Live2D stage).

use std::path::{Component, Path, PathBuf};

use serde::{Deserialize, Serialize};

/// The official Cubism Core for Web, used when no URL is configured.
pub const DEFAULT_CORE_URL: &str =
    "https://cubism.live2d.com/sdk-web/cubismcore/live2dcubismcore.min.js";

/// Suffix (compared case-insensitively) of the file a model is loaded from.
const MODEL_ENTRY_SUFFIX: &str = ".model3.json";

/// How deep under a model folder the `.model3.json` is looked for. Editors
/// export it at the top of the folder, but zips and hand-copied folders
/// often add one or two wrapping directories (`runtime/`, the model name
/// again), and the whole point of the folder being the library is that the
/// operator shouldn't have to flatten those by hand.
const MAX_ENTRY_DEPTH: usize = 3;

/// How deep the size walk goes. Deeper than any real export, and bounded so
/// a stray symlink loop or an enormous unrelated tree can't stall a listing.
const MAX_WALK_DEPTH: usize = 8;

/// Upper bound on path segments in a relative path, and on its length.
const MAX_PATH_SEGMENTS: usize = 16;
const MAX_PATH_LEN: usize = 1024;
const MAX_MODEL_NAME_LEN: usize = 128;

/// Extensions (lowercased) an upload may write. A Cubism export is JSON
/// (model/physics/pose/display info/expressions/motions/user data), the
/// `.moc3`, its textures, and optionally the sounds motions reference.
/// Anything else is refused rather than written: the upload route exists to
/// copy a model in, not to put arbitrary files on disk.
const UPLOAD_EXTENSIONS: &[&str] = &[
    "json", "moc3", "png", "jpg", "jpeg", "webp", "wav", "mp3", "ogg",
];

/// One model folder in the library. Bytes are not included — the browser
/// fetches the files it needs through the file route.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Live2dModel {
    /// Folder name — the model's identity, and what an avatar reference's
    /// `file` holds for `kind: "live2d"`.
    pub name: String,
    /// The `.model3.json` to load, relative to the folder, `/`-separated.
    pub entry: String,
    /// Total size of the folder's files, in bytes.
    pub size: u64,
}

/// `{data_dir}/live2d` — the library folder.
pub fn live2d_dir(data_dir: &Path) -> PathBuf {
    data_dir.join("live2d")
}

/// Reject anything that isn't a plain folder name. Same rules as the other
/// libraries' file names: no separator of either kind, no `..` anywhere, no
/// drive prefix, no leading dot (hidden folders are skipped by the listing,
/// so they can't be addressed either), and no control characters.
pub fn validate_live2d_model_name(name: &str) -> anyhow::Result<()> {
    let invalid = name.is_empty()
        || name.len() > MAX_MODEL_NAME_LEN
        || name.trim() != name
        || name.contains('/')
        || name.contains('\\')
        || name.contains("..")
        || name.contains(':')
        || name.starts_with('.')
        || name.chars().any(char::is_control);
    if invalid {
        anyhow::bail!("invalid live2d model name: {name:?}");
    }
    Ok(())
}

/// Split a `/`-separated path relative to a model folder into its segments,
/// rejecting anything that could leave the folder or that a different OS
/// would read differently: empty segments (`a//b`, a leading `/`), `.` and
/// `..`, backslashes, drive prefixes, leading dots and control characters.
pub fn validate_live2d_relative_path(path: &str) -> anyhow::Result<Vec<String>> {
    let fail = || anyhow::anyhow!("invalid live2d path: {path:?}");
    if path.is_empty() || path.len() > MAX_PATH_LEN {
        return Err(fail());
    }
    let mut segments = Vec::new();
    for segment in path.split('/') {
        let invalid = segment.is_empty()
            || segment == "."
            || segment == ".."
            || segment.contains('\\')
            || segment.contains(':')
            || segment.starts_with('.')
            || segment.chars().any(char::is_control);
        if invalid {
            return Err(fail());
        }
        segments.push(segment.to_string());
    }
    if segments.len() > MAX_PATH_SEGMENTS {
        return Err(fail());
    }
    // Belt and braces: whatever the checks above let through must still be a
    // plain relative path once the platform parses it.
    let joined: PathBuf = segments.iter().collect();
    if !joined
        .components()
        .all(|c| matches!(c, Component::Normal(_)))
    {
        return Err(fail());
    }
    Ok(segments)
}

fn model_dir(data_dir: &Path, model: &str) -> PathBuf {
    live2d_dir(data_dir).join(model)
}

fn is_entry_name(name: &str) -> bool {
    name.len() > MODEL_ENTRY_SUFFIX.len()
        && name
            .get(name.len() - MODEL_ENTRY_SUFFIX.len()..)
            .is_some_and(|tail| tail.eq_ignore_ascii_case(MODEL_ENTRY_SUFFIX))
}

fn is_hidden(name: &str) -> bool {
    name.starts_with('.')
}

/// The `.model3.json` to load from a model folder: the shallowest one, and
/// the first by name among equally shallow ones, so the choice is stable.
/// `None` when the folder holds no model at all.
pub fn find_live2d_entry(dir: &Path) -> Option<String> {
    let mut level: Vec<(PathBuf, String)> = vec![(dir.to_path_buf(), String::new())];
    for _ in 0..=MAX_ENTRY_DEPTH {
        let mut found: Vec<String> = Vec::new();
        let mut next: Vec<(PathBuf, String)> = Vec::new();
        for (path, prefix) in &level {
            let Ok(entries) = std::fs::read_dir(path) else {
                continue;
            };
            for entry in entries.flatten() {
                let Some(name) = entry.file_name().to_str().map(str::to_string) else {
                    continue;
                };
                if is_hidden(&name) {
                    continue;
                }
                let rel = if prefix.is_empty() {
                    name.clone()
                } else {
                    format!("{prefix}/{name}")
                };
                // `file_type` does not follow symlinks; a linked file or folder
                // is skipped here rather than followed out of the library.
                let Ok(kind) = entry.file_type() else {
                    continue;
                };
                if kind.is_file() && is_entry_name(&name) {
                    found.push(rel);
                } else if kind.is_dir() {
                    next.push((entry.path(), rel));
                }
            }
        }
        if !found.is_empty() {
            found.sort();
            return found.into_iter().next();
        }
        if next.is_empty() {
            return None;
        }
        next.sort_by(|a, b| a.1.cmp(&b.1));
        level = next;
    }
    None
}

fn folder_size(dir: &Path, depth: usize) -> u64 {
    if depth > MAX_WALK_DEPTH {
        return 0;
    }
    let Ok(entries) = std::fs::read_dir(dir) else {
        return 0;
    };
    let mut total = 0;
    for entry in entries.flatten() {
        let Ok(kind) = entry.file_type() else {
            continue;
        };
        if kind.is_file() {
            total += entry.metadata().map(|m| m.len()).unwrap_or(0);
        } else if kind.is_dir() {
            total += folder_size(&entry.path(), depth + 1);
        }
    }
    total
}

/// Every model in the library, sorted by name. A sub-folder with no
/// `.model3.json` in it is not a model and is left out. A missing library
/// folder yields an empty list — an install with no Live2D models is normal.
pub fn list_live2d_models(data_dir: &Path) -> anyhow::Result<Vec<Live2dModel>> {
    let dir = live2d_dir(data_dir);
    if !dir.exists() {
        return Ok(Vec::new());
    }
    let mut out = Vec::new();
    for entry in std::fs::read_dir(&dir)? {
        let entry = entry?;
        // `is_dir` follows a symlink here, on purpose: a model folder linked
        // into the library is the operator's choice and resolves the same way
        // in `live2d_model_exists`. Links *inside* a model are not followed.
        if !entry.path().is_dir() {
            continue;
        }
        let Some(name) = entry.file_name().to_str().map(str::to_string) else {
            tracing::warn!(path = %entry.path().display(), "skipping live2d folder with non-UTF-8 name");
            continue;
        };
        // A folder the routes could never address is not listed either.
        if validate_live2d_model_name(&name).is_err() {
            continue;
        }
        let path = entry.path();
        let Some(model_entry) = find_live2d_entry(&path) else {
            continue;
        };
        out.push(Live2dModel {
            name,
            entry: model_entry,
            size: folder_size(&path, 0),
        });
    }
    out.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(out)
}

/// One model by name, or `Ok(None)` when there is no such folder or it holds
/// no `.model3.json`. An invalid name is `Err`, as in the other libraries.
pub fn get_live2d_model(data_dir: &Path, model: &str) -> anyhow::Result<Option<Live2dModel>> {
    validate_live2d_model_name(model)?;
    let dir = model_dir(data_dir, model);
    if !dir.is_dir() {
        return Ok(None);
    }
    Ok(find_live2d_entry(&dir).map(|entry| Live2dModel {
        name: model.to_string(),
        entry,
        size: folder_size(&dir, 0),
    }))
}

/// Whether a model of this name is in the library and loadable.
pub fn live2d_model_exists(data_dir: &Path, model: &str) -> anyhow::Result<bool> {
    validate_live2d_model_name(model)?;
    let dir = model_dir(data_dir, model);
    Ok(dir.is_dir() && find_live2d_entry(&dir).is_some())
}

/// Resolve `rel` inside `model` to a file on disk, or `Ok(None)` if there is
/// no such file. After the lexical checks the path is canonicalised and must
/// still sit under the model folder, so a symlink can't lead outside it.
pub fn live2d_file_path(data_dir: &Path, model: &str, rel: &str) -> anyhow::Result<Option<PathBuf>> {
    validate_live2d_model_name(model)?;
    let segments = validate_live2d_relative_path(rel)?;
    let root = model_dir(data_dir, model);
    let mut path = root.clone();
    for segment in &segments {
        path.push(segment);
    }
    if !path.is_file() {
        return Ok(None);
    }
    let root = root.canonicalize()?;
    let resolved = path.canonicalize()?;
    if !resolved.starts_with(&root) {
        anyhow::bail!("invalid live2d path: {rel:?} resolves outside the model folder");
    }
    Ok(Some(resolved))
}

/// Raw bytes of one file inside a model, or `Ok(None)` if it isn't there.
pub fn read_live2d_file(data_dir: &Path, model: &str, rel: &str) -> anyhow::Result<Option<Vec<u8>>> {
    let Some(path) = live2d_file_path(data_dir, model, rel)? else {
        return Ok(None);
    };
    let bytes = std::fs::read(&path)
        .map_err(|e| anyhow::anyhow!("failed to read live2d file {model}/{rel}: {e}"))?;
    Ok(Some(bytes))
}

/// Whether an upload may write a file with this name.
pub fn is_uploadable_live2d_file(rel: &str) -> bool {
    Path::new(rel)
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| UPLOAD_EXTENSIONS.iter().any(|ok| e.eq_ignore_ascii_case(ok)))
}

/// Write one file of a model, creating the model folder and any
/// sub-folders as needed and replacing a file already at that path.
pub fn save_live2d_file(data_dir: &Path, model: &str, rel: &str, bytes: &[u8]) -> anyhow::Result<()> {
    validate_live2d_model_name(model)?;
    let segments = validate_live2d_relative_path(rel)?;
    if !is_uploadable_live2d_file(rel) {
        anyhow::bail!("unsupported live2d file type: {rel:?}");
    }
    let root = model_dir(data_dir, model);
    let mut path = root.clone();
    for segment in &segments {
        path.push(segment);
    }
    let parent = path
        .parent()
        .ok_or_else(|| anyhow::anyhow!("invalid live2d path: {rel:?}"))?
        .to_path_buf();
    std::fs::create_dir_all(&parent)?;
    // The folders on the way may already exist from a hand-copied model, so
    // check where they really lead before writing through them.
    let root_real = root.canonicalize()?;
    if !parent.canonicalize()?.starts_with(&root_real) {
        anyhow::bail!("invalid live2d path: {rel:?} resolves outside the model folder");
    }
    if path.is_symlink() {
        anyhow::bail!("invalid live2d path: {rel:?} is a symbolic link");
    }
    std::fs::write(&path, bytes)
        .map_err(|e| anyhow::anyhow!("failed to write live2d file {model}/{rel}: {e}"))?;
    Ok(())
}

/// Remove a whole model folder. `Ok(false)` means it wasn't there. A model
/// folder that is itself a symlink has only the link removed, never the
/// tree it points at.
pub fn delete_live2d_model(data_dir: &Path, model: &str) -> anyhow::Result<bool> {
    validate_live2d_model_name(model)?;
    let path = model_dir(data_dir, model);
    let Ok(meta) = std::fs::symlink_metadata(&path) else {
        return Ok(false);
    };
    let result = if meta.file_type().is_symlink() || meta.is_file() {
        std::fs::remove_file(&path)
    } else {
        std::fs::remove_dir_all(&path)
    };
    result.map_err(|e| anyhow::anyhow!("failed to delete live2d model {model}: {e}"))?;
    Ok(true)
}

/// The Core URL to use: the configured one, or [`DEFAULT_CORE_URL`] when
/// none is set.
pub fn effective_core_url(configured: &str) -> String {
    let trimmed = configured.trim();
    if trimmed.is_empty() {
        DEFAULT_CORE_URL.to_string()
    } else {
        trimmed.to_string()
    }
}

/// Accept only an absolute `http(s)` URL for the Core. The browser loads it
/// as a script, so a `javascript:` or `data:` value must never be stored.
/// Plain `http` is allowed because a self-hosted copy on the same machine is
/// a legitimate setup.
pub fn validate_core_url(url: &str) -> anyhow::Result<()> {
    let trimmed = url.trim();
    let lower = trimmed.to_ascii_lowercase();
    let scheme_ok = lower.starts_with("https://") || lower.starts_with("http://");
    let host_ok = trimmed
        .split_once("://")
        .map(|(_, rest)| !rest.is_empty() && !rest.starts_with('/'))
        .unwrap_or(false);
    if !scheme_ok || !host_ok || trimmed.chars().any(|c| c.is_whitespace() || c.is_control()) {
        anyhow::bail!("invalid live2d core url: {url:?}");
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_data_dir() -> PathBuf {
        std::env::temp_dir().join(format!("npc-core-live2d-test-{}", uuid::Uuid::new_v4()))
    }

    fn write(dir: &Path, rel: &str, bytes: &[u8]) {
        let path = dir.join(rel);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, bytes).unwrap();
    }

    #[test]
    fn model_name_rejects_traversal_and_separators() {
        for bad in ["", "..", "../x", "a/b", "a\\b", "C:x", ".hidden", " padded", "a\nb"] {
            assert!(validate_live2d_model_name(bad).is_err(), "expected {bad:?} to be rejected");
        }
        for ok in ["hiyori", "Hiyori Pro", "日本語モデル", "model_v2.1"] {
            assert!(validate_live2d_model_name(ok).is_ok(), "expected {ok:?} to be accepted");
        }
    }

    #[test]
    fn relative_path_rejects_anything_that_could_leave_the_folder() {
        for bad in [
            "",
            "/etc/passwd",
            "../x.json",
            "a/../../x.json",
            "a/./b.json",
            "a//b.json",
            "a\\..\\b.json",
            "C:/x.json",
            ".git/config",
            "a/.hidden",
            "trailing/",
        ] {
            assert!(validate_live2d_relative_path(bad).is_err(), "expected {bad:?} to be rejected");
        }
        assert_eq!(
            validate_live2d_relative_path("hiyori.4096/texture_00.png").unwrap(),
            vec!["hiyori.4096".to_string(), "texture_00.png".to_string()]
        );
        assert!(validate_live2d_relative_path("モーション/idle.motion3.json").is_ok());
    }

    #[test]
    fn list_is_empty_when_folder_is_absent() {
        assert!(list_live2d_models(&temp_data_dir()).unwrap().is_empty());
    }

    #[test]
    fn listing_finds_the_entry_and_skips_folders_without_one() {
        let dir = temp_data_dir();
        let lib = live2d_dir(&dir);
        write(&lib, "hiyori/hiyori.model3.json", b"{}");
        write(&lib, "hiyori/hiyori.moc3", b"moc");
        write(&lib, "hiyori/hiyori.2048/texture_00.png", b"png");
        // Wrapped one level deeper, as a zip or hand copy often is.
        write(&lib, "nested/runtime/Nested.Model3.JSON", b"{}");
        write(&lib, "empty/readme.txt", b"x");
        write(&lib, ".hidden/x.model3.json", b"{}");

        let models = list_live2d_models(&dir).unwrap();
        let names: Vec<&str> = models.iter().map(|m| m.name.as_str()).collect();
        assert_eq!(names, vec!["hiyori", "nested"]);
        assert_eq!(models[0].entry, "hiyori.model3.json");
        assert_eq!(models[0].size, 2 + 3 + 3);
        assert_eq!(models[1].entry, "runtime/Nested.Model3.JSON");

        assert!(live2d_model_exists(&dir, "hiyori").unwrap());
        assert!(!live2d_model_exists(&dir, "empty").unwrap());
        assert!(!live2d_model_exists(&dir, "absent").unwrap());
        assert!(live2d_model_exists(&dir, "../hiyori").is_err());

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn the_shallowest_entry_wins() {
        let dir = temp_data_dir();
        let lib = live2d_dir(&dir);
        write(&lib, "m/deep/b.model3.json", b"{}");
        write(&lib, "m/z.model3.json", b"{}");
        write(&lib, "m/a.model3.json", b"{}");
        assert_eq!(find_live2d_entry(&lib.join("m")).as_deref(), Some("a.model3.json"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn save_read_and_delete_round_trip() {
        let dir = temp_data_dir();
        save_live2d_file(&dir, "rin", "rin.model3.json", b"{\"Version\":3}").unwrap();
        save_live2d_file(&dir, "rin", "rin.4096/texture_00.png", b"png").unwrap();

        assert_eq!(
            read_live2d_file(&dir, "rin", "rin.4096/texture_00.png").unwrap().unwrap(),
            b"png"
        );
        assert!(read_live2d_file(&dir, "rin", "missing.png").unwrap().is_none());
        assert!(read_live2d_file(&dir, "rin", "../rin/rin.model3.json").is_err());

        let model = get_live2d_model(&dir, "rin").unwrap().unwrap();
        assert_eq!(model.entry, "rin.model3.json");

        assert!(delete_live2d_model(&dir, "rin").unwrap());
        assert!(!delete_live2d_model(&dir, "rin").unwrap());
        assert!(get_live2d_model(&dir, "rin").unwrap().is_none());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn save_refuses_unexpected_file_types_and_bad_paths() {
        let dir = temp_data_dir();
        assert!(save_live2d_file(&dir, "rin", "run.sh", b"x").is_err());
        assert!(save_live2d_file(&dir, "rin", "../escape.json", b"x").is_err());
        assert!(save_live2d_file(&dir, "../rin", "a.json", b"x").is_err());
        assert!(!dir.join("escape.json").exists());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[cfg(unix)]
    #[test]
    fn a_symlink_cannot_lead_outside_the_model_folder() {
        let dir = temp_data_dir();
        let outside = dir.join("outside");
        write(&outside, "secret.json", b"secret");
        write(&live2d_dir(&dir), "m/m.model3.json", b"{}");
        std::os::unix::fs::symlink(&outside, live2d_dir(&dir).join("m/link")).unwrap();

        assert!(read_live2d_file(&dir, "m", "link/secret.json").is_err());
        assert!(save_live2d_file(&dir, "m", "link/new.json", b"x").is_err());
        assert!(!outside.join("new.json").exists());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn core_url_validation() {
        assert!(validate_core_url(DEFAULT_CORE_URL).is_ok());
        assert!(validate_core_url("http://localhost:8080/live2dcubismcore.min.js").is_ok());
        for bad in ["", "javascript:alert(1)", "data:text/javascript,1", "https://", "https:///x", "//cdn/x.js", "https://a b"] {
            assert!(validate_core_url(bad).is_err(), "expected {bad:?} to be rejected");
        }
        assert_eq!(effective_core_url("  "), DEFAULT_CORE_URL);
        assert_eq!(effective_core_url(" https://x/y.js "), "https://x/y.js");
    }

    #[test]
    fn live2d_dir_is_separate_from_the_other_libraries() {
        let dir = temp_data_dir();
        assert_ne!(live2d_dir(&dir), crate::vrm::vrm_dir(&dir));
        assert_ne!(live2d_dir(&dir), crate::sprite::sprite_dir(&dir));
    }
}
