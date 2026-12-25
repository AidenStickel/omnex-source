fn main() {
    // Windows: embed our own manifest (Common Controls v6) into every binary,
    // including `cargo test` executables. Without it the test binary loads
    // comctl32 v5 and fails with STATUS_ENTRYPOINT_NOT_FOUND.
    let target_windows = std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows");
    let attrs = if target_windows {
        let manifest = std::path::Path::new(&std::env::var("CARGO_MANIFEST_DIR").unwrap()).join("windows-app.manifest");
        println!("cargo:rerun-if-changed=windows-app.manifest");
        println!("cargo:rustc-link-arg=/MANIFEST:EMBED");
        println!("cargo:rustc-link-arg=/MANIFESTINPUT:{}", manifest.display());
        // Windows gives the main thread only 1 MB of stack. Omnex's startup and its command
        // handler (several hundred commands) need more in debug builds, which crashed with
        // STATUS_STACK_OVERFLOW. 8 MB matches the Linux/macOS default; the cost is reserved
        // address space, not memory.
        if std::env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc") {
            println!("cargo:rustc-link-arg=/STACK:8388608");
        }
        tauri_build::Attributes::new().windows_attributes(tauri_build::WindowsAttributes::new_without_app_manifest())
    } else {
        tauri_build::Attributes::new()
    };
    tauri_build::try_build(attrs).expect("failed to run tauri-build");
}
