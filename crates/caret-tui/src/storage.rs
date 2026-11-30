//! Offline durable storage. SQLite transactions arbitrate concurrent instances.
use crate::{Result, engine::EngineHost, input::Capabilities};
use directories::ProjectDirs;
use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    fs,
    io::Write,
    path::{Path, PathBuf},
    time::Duration,
};
use typing_engine::{
    Config,
    results::{Limit, Validity, ValidityResult},
    stats::{ChartData, Log, Summary},
};

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredMeasurements {
    pub clock: String,
    pub physical_key_timing: Option<()>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredSummary {
    pub wpm: f64,
    pub raw_wpm: f64,
    pub char_stats: [usize; 4],
    pub char_total: usize,
    pub acc: f64,
    pub test_duration: f64,
    pub last_key_to_end: Option<f64>,
    pub start_to_first_key: Option<f64>,
    pub afk_duration: usize,
    pub consistency: f64,
    pub wpm_consistency: f64,
    pub key_consistency: Option<f64>,
    pub chart_data: ChartData,
    pub key_spacing: Option<Vec<f64>>,
    pub key_duration: Option<Vec<f64>>,
    pub key_overlap: Option<f64>,
}

impl StoredSummary {
    fn from_terminal(summary: &Summary) -> Self {
        Self {
            wpm: summary.wpm,
            raw_wpm: summary.raw_wpm,
            char_stats: summary.char_stats,
            char_total: summary.char_total,
            acc: summary.acc,
            test_duration: summary.test_duration,
            last_key_to_end: None,
            start_to_first_key: None,
            afk_duration: summary.afk_duration,
            consistency: summary.consistency,
            wpm_consistency: summary.wpm_consistency,
            key_consistency: None,
            chart_data: summary.chart_data.clone(),
            key_spacing: None,
            key_duration: None,
            key_overlap: None,
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredResult {
    pub format_version: u32,
    pub id: String,
    pub created_ms: f64,
    pub started_ms: Option<f64>,
    pub ended_ms: Option<f64>,
    pub engine_behavior_version: u32,
    pub event_log_version: u32,
    pub build_version: String,
    pub config: Config,
    pub mode2: String,
    pub seed: u32,
    pub content_identity: String,
    pub quote_id: Option<u32>,
    pub custom_limit: Option<Limit>,
    pub capabilities: Capabilities,
    pub measurements: StoredMeasurements,
    pub summary: Option<StoredSummary>,
    pub summary_error: Option<String>,
    pub invalid_reason: Option<String>,
    pub personal_best_eligible: bool,
    pub personal_best_group: String,
    pub repeated: bool,
    pub bailed_out: bool,
    pub failure_reason: Option<String>,
    pub replay_log: Option<Log>,
}

#[derive(Clone, Debug)]
pub struct Paths {
    pub config: PathBuf,
    pub data: PathBuf,
}
impl Paths {
    pub fn resolve(config: Option<&Path>, data: Option<&Path>) -> Result<Self> {
        let dirs = ProjectDirs::from("com", "Caret", "Caret");
        Ok(Self {
            config: config
                .map(Path::to_path_buf)
                .or_else(|| dirs.as_ref().map(|d| d.config_dir().into()))
                .ok_or("No config directory; use --config-dir")?,
            data: data
                .map(Path::to_path_buf)
                .or_else(|| dirs.as_ref().map(|d| d.data_local_dir().into()))
                .ok_or("No data directory; use --data-dir")?,
        })
    }
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub format_version: u32,
    pub config: Config,
    pub theme: String,
    pub reduced_animation: bool,
    pub record_replay: bool,
}
impl Default for Settings {
    fn default() -> Self {
        Self {
            format_version: 1,
            config: Config::default(),
            theme: crate::theme::DEFAULT.into(),
            reduced_animation: true,
            record_replay: false,
        }
    }
}
impl Settings {
    pub fn validate(&self) -> Result<()> {
        if self.format_version != 1 {
            return Err("Unsupported settings version; existing file preserved".into());
        }
        self.config.validate()?;
        if !crate::theme::known(&self.theme) {
            return Err("Unknown terminal theme".into());
        }
        Ok(())
    }
}
pub struct Store {
    config: Connection,
    history: Connection,
    pub revision: i64,
    pending: PathBuf,
}
fn open(path: &Path, schema: &str) -> Result<Connection> {
    let dir = path.parent().ok_or("Missing storage directory")?;
    if !dir.exists() {
        fs::create_dir_all(dir)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(dir, fs::Permissions::from_mode(0o700))?;
        }
    }
    let mut options = fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    match options.open(path) {
        Ok(_) => {}
        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {}
        Err(e) => return Err(e.into()),
    }
    let mut db = Connection::open(path)?;
    db.busy_timeout(Duration::from_secs(2))?;
    let version: i64 = db.pragma_query_value(None, "user_version", |r| r.get(0))?;
    if version > 1 {
        return Err(format!(
            "Unsupported database version {version}; file preserved at {}",
            path.display()
        )
        .into());
    }
    db.pragma_update(None, "journal_mode", "WAL")?;
    db.pragma_update(None, "synchronous", "FULL")?;
    let transaction = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    transaction.execute_batch(schema)?;
    transaction.pragma_update(None, "user_version", 1)?;
    transaction.commit()?;
    Ok(db)
}
impl Store {
    pub fn open(paths: &Paths) -> Result<Self> {
        Ok(Self {
            config: open(
                &paths.config.join("settings.sqlite3"),
                "CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL, json TEXT NOT NULL);",
            )?,
            history: open(
                &paths.data.join("history.sqlite3"),
                "CREATE TABLE IF NOT EXISTS results (id TEXT PRIMARY KEY NOT NULL, created_ms REAL NOT NULL, mode TEXT NOT NULL, json TEXT NOT NULL);
                 CREATE INDEX IF NOT EXISTS results_mode_time ON results(mode,created_ms);
                 CREATE INDEX IF NOT EXISTS results_pb_group_wpm ON results(json_extract(json,'$.personalBestGroup'),json_extract(json,'$.summary.wpm')) WHERE json_extract(json,'$.formatVersion')=1 AND json_extract(json,'$.personalBestEligible')=1;",
            )?,
            revision: 0,
            pending: paths.data.join("pending"),
        })
    }
    pub fn settings(&mut self) -> Result<Settings> {
        let row: Option<(i64, String)> = self
            .config
            .query_row("SELECT revision,json FROM settings WHERE id=1", [], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })
            .optional()?;
        let settings = match row {
            Some((revision, json)) => {
                self.revision = revision;
                serde_json::from_str(&json)?
            }
            None => Settings::default(),
        };
        settings.validate()?;
        Ok(settings)
    }
    pub fn save_settings(&mut self, settings: &Settings) -> Result<()> {
        settings.validate()?;
        let transaction = self
            .config
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let current: i64 = transaction
            .query_row("SELECT revision FROM settings WHERE id=1", [], |r| r.get(0))
            .optional()?
            .unwrap_or(0);
        if current != self.revision {
            return Err("Settings changed in another instance; reload before saving (existing data preserved)".into());
        }
        let revision = current + 1;
        transaction.execute("INSERT INTO settings(id,revision,json) VALUES(1,?1,?2) ON CONFLICT(id) DO UPDATE SET revision=excluded.revision,json=excluded.json",params![revision,serde_json::to_string(settings)?])?;
        transaction.commit()?;
        self.revision = revision;
        Ok(())
    }
    pub fn save_result(&mut self, record: &StoredResult) -> Result<()> {
        let json = serde_json::to_string(record)?;
        self.save_raw(
            &record.id,
            record.created_ms,
            record.config.mode.as_str(),
            json,
        )
    }
    pub fn save(&mut self, record: &Value) -> Result<()> {
        let id = record["id"].as_str().ok_or("Result missing ID")?;
        let json = serde_json::to_string(record)?;
        let created = record["createdMs"]
            .as_f64()
            .ok_or("Missing result timestamp")?;
        let mode = record["config"]["mode"]
            .as_str()
            .ok_or("Missing result mode")?;
        self.save_raw(id, created, mode, json)
    }
    fn save_raw(&mut self, id: &str, created: f64, mode: &str, json: String) -> Result<()> {
        fs::create_dir_all(&self.pending)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&self.pending, fs::Permissions::from_mode(0o700))?;
        }
        let spool = self.pending.join(format!("{}.json", hash(&id)?));
        if spool.exists() {
            if fs::read_to_string(&spool)? != json {
                return Err("Pending result ID collision".into());
            }
        } else {
            let mut file = tempfile::NamedTempFile::new_in(&self.pending)?;
            file.write_all(json.as_bytes())?;
            file.as_file().sync_all()?;
            if let Err(error) = file.persist_noclobber(&spool)
                && (error.error.kind() != std::io::ErrorKind::AlreadyExists
                    || fs::read_to_string(&spool)? != json)
            {
                return Err(error.error.into());
            }
            #[cfg(unix)]
            fs::File::open(&self.pending)?.sync_all()?;
        }
        let transaction = self
            .history
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let existing: Option<String> = transaction
            .query_row("SELECT json FROM results WHERE id=?1", [id], |r| r.get(0))
            .optional()?;
        if let Some(existing) = existing {
            if existing != json {
                return Err("Result ID collision; existing result preserved".into());
            }
        } else {
            transaction.execute(
                "INSERT INTO results(id,created_ms,mode,json) VALUES(?1,?2,?3,?4)",
                params![id, created, mode, json],
            )?;
        }
        transaction.commit()?;
        match fs::remove_file(spool) {
            Ok(()) => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(error.into()),
        }
        Ok(())
    }
    /// Retry each durable record independently, leaving failed files for recovery.
    pub fn recover_pending(&mut self) -> Result<Vec<String>> {
        let entries = match fs::read_dir(&self.pending) {
            Ok(entries) => entries,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(vec![]),
            Err(error) => return Err(error.into()),
        };
        let mut warnings = vec![];
        for entry in entries {
            let path = entry?.path();
            if !path
                .extension()
                .is_some_and(|extension| extension == "json")
            {
                continue;
            }
            let bytes = match fs::read(&path) {
                Ok(bytes) => bytes,
                // Another instance may already have recovered this file.
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => continue,
                Err(error) => {
                    warnings.push(format!("{}: {error}", path.display()));
                    continue;
                }
            };
            let mut recover = || -> Result<()> {
                let record: Value = serde_json::from_slice(&bytes)?;
                let id = record["id"].as_str().ok_or("Result missing ID")?;
                if path != self.pending.join(format!("{}.json", hash(&id)?)) {
                    return Err("Pending filename does not match result ID".into());
                }
                self.save(&record)
            };
            if let Err(error) = recover() {
                warnings.push(format!("{}: {error}", path.display()));
            }
        }
        Ok(warnings)
    }
    pub fn history(&self, mode: Option<&str>, limit: usize) -> Result<Vec<Value>> {
        self.history_page(mode, limit, 0)
    }
    pub fn history_page(
        &self,
        mode: Option<&str>,
        limit: usize,
        offset: usize,
    ) -> Result<Vec<Value>> {
        let mut query=self.history.prepare("SELECT json FROM results WHERE (?1 IS NULL OR mode=?1) ORDER BY created_ms DESC,id DESC LIMIT ?2 OFFSET ?3")?;
        let rows = query.query_map(
            params![mode, limit.min(100_000) as i64, offset as i64],
            |r| r.get::<_, String>(0),
        )?;
        rows.map(|row| Ok(serde_json::from_str(&row?)?)).collect()
    }
    pub fn best(&self, group: &str) -> Result<Option<f64>> {
        Ok(self.history.query_row("SELECT MAX(json_extract(json,'$.summary.wpm')) FROM results WHERE json_extract(json,'$.formatVersion')=1 AND json_extract(json,'$.personalBestEligible')=1 AND json_extract(json,'$.personalBestGroup')=?1", [group], |r|r.get(0))?)
    }
    pub fn bests_by_group(&self) -> Result<HashMap<String, f64>> {
        let mut query = self.history.prepare(
            "SELECT json_extract(json, '$.personalBestGroup') AS best_group,
                    MAX(json_extract(json, '$.summary.wpm'))
             FROM results
             WHERE json_extract(json, '$.formatVersion') = 1
               AND json_extract(json, '$.personalBestEligible') = 1
               AND json_type(json, '$.personalBestGroup') = 'text'
               AND json_type(json, '$.summary.wpm') IN ('integer', 'real')
             GROUP BY best_group",
        )?;
        let rows = query.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }
    /// Export the stored bytes/fields semantically; never recompute old scores.
    pub fn export(&self, path: &Path, mode: Option<&str>) -> Result<()> {
        let mut query = self.history.prepare(
            "SELECT json FROM results WHERE (?1 IS NULL OR mode=?1) ORDER BY created_ms,id",
        )?;
        let rows = query.query_map([mode], |r| r.get::<_, String>(0))?;
        let parent = path
            .parent()
            .filter(|p| !p.as_os_str().is_empty())
            .unwrap_or(Path::new("."));
        let mut temporary = tempfile::NamedTempFile::new_in(parent)?;
        temporary.write_all(b"{\"formatVersion\":1,\"results\":[")?;
        for (i, row) in rows.enumerate() {
            let raw = row?;
            let _: Value = serde_json::from_str(&raw)?;
            if i > 0 {
                temporary.write_all(b",")?;
            }
            temporary.write_all(raw.as_bytes())?;
        }
        temporary.write_all(b"]}\n")?;
        temporary.as_file().sync_all()?;
        temporary.persist_noclobber(path).map_err(|e| e.error)?;
        #[cfg(unix)]
        {
            fs::File::open(parent)?.sync_all()?;
        }
        Ok(())
    }
}
pub fn hash(value: &impl Serialize) -> Result<String> {
    let digest = Sha256::digest(serde_json::to_vec(value)?);
    Ok(digest.iter().map(|byte| format!("{byte:02x}")).collect())
}
pub fn record(
    host: &EngineHost,
    capabilities: &Capabilities,
    replay: bool,
    created: f64,
) -> Result<StoredResult> {
    if !host.state().ended {
        return Err("Cannot save unfinished result".into());
    }
    let log = host.log()?;
    let quote = host.session().snapshot().current_quote;
    let mode2 = log.context.mode2.clone();
    let limit = host.custom_limit();
    let invalid = host
        .result()
        .map(|summary| {
            typing_engine::results::invalid_reason(
                &log,
                &Validity {
                    result: ValidityResult {
                        mode: host.config.mode.as_str().into(),
                        mode2: mode2.clone(),
                        test_duration: summary.test_duration,
                        wpm: summary.wpm,
                        raw_wpm: summary.raw_wpm,
                        acc: summary.acc,
                    },
                    bailed_out: log.context.bailed_out,
                    failed: host.state().reason.is_some(),
                    repeated: host.repeated,
                    lb_opt_out: false,
                    custom_limit: limit.clone().unwrap_or(Limit {
                        mode: "word".into(),
                        value: 0.0,
                    }),
                },
            )
            .map(str::to_string)
        })
        .unwrap_or_else(|| Some("unavailable metrics".into()));
    let summary = host.result().map(StoredSummary::from_terminal);
    let pb_eligible = invalid.is_none()
        && host
            .config
            .funbox
            .iter()
            .all(|n| typing_engine::funboxes::get(n).is_some_and(|f| f.can_get_pb));
    let started_ms = log.events.iter().find_map(|event| match event {
        typing_engine::wire::Event::Timer {
            data: typing_engine::wire::TimerData::Start { date, .. },
            ..
        } => Some(*date),
        _ => None,
    });
    let ended_ms = log.events.iter().find_map(|event| match event {
        typing_engine::wire::Event::Timer {
            data: typing_engine::wire::TimerData::End { date, .. },
            ..
        } => Some(*date),
        _ => None,
    });
    let personal_best_group = hash(&(
        typing_engine::BEHAVIOR_VERSION,
        &host.config,
        &host.content_identity,
        &mode2,
    ))?;
    let bailed_out = log.context.bailed_out;
    Ok(StoredResult {
        format_version: 1,
        id: uuid::Uuid::new_v4().to_string(),
        created_ms: created,
        started_ms,
        ended_ms,
        engine_behavior_version: typing_engine::BEHAVIOR_VERSION,
        event_log_version: typing_engine::EVENT_LOG_VERSION,
        build_version: crate::version(),
        config: host.config.clone(),
        mode2,
        seed: host.seed,
        content_identity: host.content_identity.clone(),
        quote_id: quote.map(|q| q.id),
        custom_limit: limit,
        capabilities: capabilities.clone(),
        measurements: StoredMeasurements {
            clock: "monotonic terminal event delivery".into(),
            physical_key_timing: None,
        },
        summary,
        summary_error: host.result_error().map(str::to_string),
        invalid_reason: invalid,
        personal_best_eligible: pb_eligible,
        personal_best_group,
        repeated: host.repeated,
        bailed_out,
        failure_reason: host.state().reason,
        replay_log: replay.then_some(log),
    })
}
