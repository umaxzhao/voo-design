//! Recent-file list for the native editor.

use std::path::{Path, PathBuf};

pub const MAX_RECENTS: usize = 8;

/// Keep at most `max` entries, most recent first, without duplicates.
pub fn recorded(paths: &mut Vec<PathBuf>, path: &Path, max: usize) {
    paths.retain(|candidate| candidate != path);
    paths.insert(0, path.to_path_buf());
    paths.truncate(max);
}

/// Recent documents, persisted as a small JSON array.
#[derive(Default)]
pub struct Recents {
    paths: Vec<PathBuf>,
}

impl Recents {
    pub fn load() -> Self {
        let Some(file) = config_path() else { return Self::default() };
        let Ok(text) = std::fs::read_to_string(&file) else { return Self::default() };
        let Ok(paths) = serde_json::from_str::<Vec<PathBuf>>(&text) else { return Self::default() };
        Self { paths }
    }

    pub fn paths(&self) -> &[PathBuf] {
        &self.paths
    }

    pub fn record(&mut self, path: &Path) {
        recorded(&mut self.paths, path, MAX_RECENTS);
        self.save();
    }

    fn save(&self) {
        let Some(file) = config_path() else { return };
        if let Some(directory) = file.parent() {
            let _ = std::fs::create_dir_all(directory);
        }
        if let Ok(text) = serde_json::to_string_pretty(&self.paths) {
            let _ = std::fs::write(file, text);
        }
    }
}

fn config_path() -> Option<PathBuf> {
    // An isolated profile (tests, portable installs) keeps its own list.
    if let Some(custom) = std::env::var_os("VOO_USER_DATA_DIR") {
        return Some(PathBuf::from(custom).join("recents.json"));
    }
    let home = std::env::var_os("HOME").map(PathBuf::from);
    #[cfg(target_os = "macos")]
    {
        return home.map(|home| home.join("Library/Application Support/VOO Create/recents.json"));
    }
    #[cfg(target_os = "windows")]
    {
        let _ = home;
        return std::env::var_os("APPDATA")
            .map(|appdata| PathBuf::from(appdata).join("VOO Create/recents.json"));
    }
    #[cfg(all(not(target_os = "macos"), not(target_os = "windows")))]
    {
        let base = std::env::var_os("XDG_CONFIG_HOME").map(PathBuf::from)
            .or_else(|| home.map(|home| home.join(".config")));
        return base.map(|base| base.join("voo-create/recents.json"));
    }
    #[allow(unreachable_code)]
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recorded_keeps_most_recent_first_without_duplicates() {
        let mut paths = Vec::new();
        recorded(&mut paths, Path::new("/a.voo"), 3);
        recorded(&mut paths, Path::new("/b.voo"), 3);
        recorded(&mut paths, Path::new("/c.voo"), 3);
        assert_eq!(paths, vec![PathBuf::from("/c.voo"), PathBuf::from("/b.voo"), PathBuf::from("/a.voo")]);
        recorded(&mut paths, Path::new("/a.voo"), 3);
        assert_eq!(paths[0], PathBuf::from("/a.voo"));
        assert_eq!(paths.len(), 3);
        recorded(&mut paths, Path::new("/d.voo"), 3);
        assert_eq!(paths.len(), 3);
        assert_eq!(paths, vec![PathBuf::from("/d.voo"), PathBuf::from("/a.voo"), PathBuf::from("/c.voo")]);
    }
}
