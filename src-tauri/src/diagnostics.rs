//! Diagnostic Center (backlog ID 34): installation and dependency checks.

use serde::Serialize;

use crate::storage::Db;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Check {
    pub name: String,
    pub ok: bool,
    pub detail: String,
}

fn check(name: &str, r: Result<String, String>) -> Check {
    match r {
        Ok(detail) => Check { name: name.into(), ok: true, detail },
        Err(detail) => Check { name: name.into(), ok: false, detail },
    }
}

pub fn run(db: &Db) -> Vec<Check> {
    let mut out = Vec::new();

    out.push(check(
        "Database integrity",
        db.integrity_check().map_err(|e| e.to_string()).and_then(|s| if s == "ok" { Ok(s) } else { Err(s) }),
    ));

    out.push(check(
        "Schema version",
        db.info().map_err(|e| e.to_string()).and_then(|i| {
            if i.schema_version == i.latest_schema_version {
                Ok(format!("v{} (current)", i.schema_version))
            } else {
                Err(format!("v{} of v{}", i.schema_version, i.latest_schema_version))
            }
        }),
    ));

    out.push(check(
        "Data directory writable",
        (|| {
            let dir = db.path().parent().ok_or("no parent directory")?;
            let probe = dir.join(".write-probe");
            std::fs::write(&probe, b"ok").map_err(|e| e.to_string())?;
            std::fs::remove_file(&probe).map_err(|e| e.to_string())?;
            Ok(dir.display().to_string())
        })(),
    ));

    out.push(check(
        "Windows Credential Manager",
        crate::security::probe().map(|_| "read/write OK".into()).map_err(|e| e.to_string()),
    ));

    let legacy = crate::scheduler::status().legacy_control;
    out.push(check(
        "Legacy Auto-Resume is OFF",
        match legacy.as_deref() {
            None => Ok("legacy folder not found".into()),
            Some("OFF") => Ok("control.txt = OFF".into()),
            Some(other) => Err(format!("control.txt = {other}; set it to OFF before migration")),
        },
    ));

    out
}
