use libmathcat::interface::*;
use std::env;
use std::io::{self, Read};
use std::path::PathBuf;
use std::process;

/// Locate the MathCAT Rules directory.
/// Priority:
///   1. MATHCAT_RULES_DIR environment variable
///   2. ./Rules relative to the binary's directory
///   3. ./Rules relative to the current working directory
fn find_rules_dir() -> PathBuf {
    if let Ok(dir) = env::var("MATHCAT_RULES_DIR") {
        return PathBuf::from(dir);
    }
    if let Ok(exe) = env::current_exe() {
        let candidate = exe.parent().unwrap_or(&exe).join("Rules");
        if candidate.is_dir() {
            return candidate;
        }
    }
    PathBuf::from("Rules")
}

fn get_speech(mathml: &str, style: &str, verbosity: &str) -> Result<String, String> {
    set_preference("SpeechStyle".into(), style.into())
        .map_err(|e| format!("set SpeechStyle failed: {e}"))?;
    set_preference("Verbosity".into(), verbosity.into())
        .map_err(|e| format!("set Verbosity failed: {e}"))?;
    set_preference("Impairment".into(), "Blindness".into())
        .map_err(|e| format!("set Impairment failed: {e}"))?;
    set_mathml(mathml.into()).map_err(|e| format!("set_mathml failed: {e}"))?;
    get_spoken_text().map_err(|e| format!("get_spoken_text failed: {e}"))
}

fn main() {
    let rules_dir = find_rules_dir();
    let rules_str = rules_dir.to_string_lossy().into_owned();

    if let Err(e) = set_rules_dir(rules_str) {
        eprintln!("Error: could not load MathCAT Rules from {:?}: {}", rules_dir, e);
        eprintln!("Set MATHCAT_RULES_DIR to the path of the MathCAT Rules directory.");
        eprintln!("Get the Rules from: https://github.com/daisy/MathCAT (Rules/ subdirectory)");
        process::exit(1);
    }

    // Read MathML from stdin
    let mut mathml = String::new();
    if let Err(e) = io::stdin().read_to_string(&mut mathml) {
        eprintln!("Error reading stdin: {e}");
        process::exit(1);
    }
    let mathml = mathml.trim();
    if mathml.is_empty() {
        eprintln!("Error: no MathML provided on stdin");
        process::exit(1);
    }

    // ClearSpeak Verbose for Blindness
    let clearspeak_verbose = match get_speech(mathml, "ClearSpeak", "Verbose") {
        Ok(s) => s,
        Err(e) => {
            eprintln!("Error (ClearSpeak/Verbose): {e}");
            process::exit(1);
        }
    };

    // SimpleSpeak Medium for Blindness
    let simplespeak_medium = match get_speech(mathml, "SimpleSpeak", "Medium") {
        Ok(s) => s,
        Err(e) => {
            eprintln!("Error (SimpleSpeak/Medium): {e}");
            process::exit(1);
        }
    };

    let output = serde_json::json!({
        "clearspeak_verbose": clearspeak_verbose,
        "simplespeak_medium": simplespeak_medium,
    });

    println!("{}", output);
}
