use std::{collections::BTreeMap, env, fs, path::PathBuf};

fn embed_languages() {
    let dir = "../src/i18n";
    // Watch the directory as well as its contents so adding or removing a file
    // updates native menus and the standalone Web server on the next build.
    println!("cargo:rerun-if-changed={dir}");
    let mut catalogs = BTreeMap::new();
    for entry in fs::read_dir(dir).expect("read translation directory") {
        let path = entry.unwrap().path();
        if path.extension().and_then(|s| s.to_str()) != Some("json") {
            continue;
        }
        let code = path.file_stem().unwrap().to_str().unwrap();
        assert!(
            !matches!(code, "en" | "system")
                && code
                    .split('-')
                    .all(|s| !s.is_empty() && s.bytes().all(|b| b.is_ascii_alphanumeric())),
            "Invalid language file: {}",
            path.display()
        );
        let messages: BTreeMap<String, String> = serde_json::from_slice(&fs::read(&path).unwrap())
            .unwrap_or_else(|e| panic!("{}: {e}", path.display()));
        catalogs.insert(code.to_owned(), messages);
    }
    let out = PathBuf::from(env::var_os("OUT_DIR").unwrap()).join("languages.json");
    fs::write(out, serde_json::to_vec(&catalogs).unwrap()).unwrap();
}

fn main() {
    embed_languages();
    // Test programs carry no manifest, so Windows gives them an old comctl32 without the
    // dialogs Tauri links to, and they stop before the first test. Load it on first use instead.
    let is = |key: &str, value: &str| env::var(key).is_ok_and(|found| found == value);
    if is("CARGO_CFG_TARGET_ENV", "msvc") && is("PROFILE", "debug") {
        println!("cargo:rustc-link-arg=/DELAYLOAD:comctl32.dll");
        println!("cargo:rustc-link-arg=delayimp.lib");
    }
    tauri_build::build()
}
