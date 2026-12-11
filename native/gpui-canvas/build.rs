fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        // GPUI calls TaskDialogIndirect, which is exported by Common Controls
        // v6 rather than the legacy comctl32.dll selected without a manifest.
        embed_resource::compile("windows.rc", embed_resource::NONE)
            .manifest_required()
            .unwrap();
        println!("cargo:rerun-if-changed=windows.rc");
        println!("cargo:rerun-if-changed=windows.manifest");
    }
}
