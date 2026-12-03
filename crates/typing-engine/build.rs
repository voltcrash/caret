//! Embeds the data files without layout whitespace, keeping the Wasm payload
//! small while the shared JSON stays readable.

use std::{env, fs, path::Path};

fn main() {
    let out = env::var("OUT_DIR").expect("Cargo sets OUT_DIR");
    for name in ["accents.json", "british-english.json", "funboxes.json"] {
        let source = format!("data/{name}");
        println!("cargo::rerun-if-changed={source}");
        let json = fs::read_to_string(&source).expect("readable engine data");
        fs::write(Path::new(&out).join(name), strip_whitespace(&json))
            .expect("writable build output");
    }
}

/// Drops whitespace outside strings; every token stays byte-identical.
fn strip_whitespace(json: &str) -> String {
    let mut out = String::with_capacity(json.len());
    let (mut in_string, mut escaped) = (false, false);
    for c in json.chars() {
        if in_string {
            in_string = escaped || c != '"';
            escaped = !escaped && c == '\\';
        } else if c == '"' {
            in_string = true;
        } else if c.is_ascii_whitespace() {
            continue;
        }
        out.push(c);
    }
    out
}
