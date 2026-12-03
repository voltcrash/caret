use caret_tui::{
    content::OfflineContent,
    engine::EngineHost,
    input::Capabilities,
    storage::{self, Paths, Store},
};
use serde_json::{Value, json};
use typing_engine::{Config, Mode};

fn paths(root: &std::path::Path) -> Paths {
    Paths {
        config: root.join("config"),
        data: root.join("data"),
    }
}
fn finished() -> EngineHost {
    let mut host = EngineHost::offline(
        Config {
            mode: Mode::Words,
            words: 10,
            ..Default::default()
        },
        OfflineContent::bundled().unwrap(),
        None,
        42,
    )
    .unwrap();
    for i in 0..10 {
        let word = host.words[i].display_lossy();
        host.insert(&word, 100.0 + i as f64 * 1000.0, 1100.0 + i as f64 * 1000.0)
            .unwrap();
    }
    assert!(host.state().ended);
    host
}
#[test]
fn restart_persistence_idempotency_private_defaults_and_lossless_export() {
    let temp = tempfile::tempdir().unwrap();
    let paths = paths(temp.path());
    let mut store = Store::open(&paths).unwrap();
    let mut settings = store.settings().unwrap();
    settings.config.words = 25;
    store.save_settings(&settings).unwrap();
    let host = finished();
    let record = storage::record(&host, &Capabilities::default(), false, 10000.0).unwrap();
    let record_json = serde_json::to_value(&record).unwrap();
    assert!(record.replay_log.is_none());
    assert!(record_json["replayLog"].is_null());
    for field in [
        "keySpacing",
        "keyDuration",
        "keyOverlap",
        "keyConsistency",
        "startToFirstKey",
        "lastKeyToEnd",
    ] {
        assert!(record_json["summary"][field].is_null());
    }
    assert_eq!(
        record.summary.as_ref().map(|s| s.wpm),
        host.result().map(|s| s.wpm)
    );
    assert!(record.personal_best_eligible);
    store.save_result(&record).unwrap();
    assert_eq!(
        store.best(&record.personal_best_group).unwrap(),
        host.result().map(|s| s.wpm)
    );
    store.save_result(&record).unwrap();
    drop(store);
    let mut store = Store::open(&paths).unwrap();
    assert_eq!(store.settings().unwrap().config.words, 25);
    let history = store.history(Some("words"), 100).unwrap();
    assert_eq!(history, vec![record_json.clone()]);
    assert!(store.history(Some("zen"), 100).unwrap().is_empty());
    let mut future = record_json.clone();
    future["id"] = json!("future");
    future["formatVersion"] = json!(99);
    future["unknownFutureField"] = json!({"preserve":true});
    store.save(&future).unwrap();
    let output = temp.path().join("export.json");
    store.export(&output, None).unwrap();
    let exported: Value = serde_json::from_slice(&std::fs::read(&output).unwrap()).unwrap();
    assert!(exported["results"].as_array().unwrap().contains(&future));
    assert!(store.export(&output, None).is_err()); // Never overwrite a prior export.
    let mut collision = record.clone();
    collision.seed = 99;
    assert!(store.save_result(&collision).is_err());
    assert_eq!(store.history(None, 100).unwrap().len(), 2);
    let replay = storage::record(&host, &Capabilities::default(), true, 11000.0).unwrap();
    assert_eq!(
        serde_json::to_value(&replay.replay_log).unwrap(),
        serde_json::to_value(host.log().unwrap()).unwrap()
    );
}
#[test]
fn concurrent_settings_use_revision_checks_and_result_writes_do_not_clobber() {
    let temp = tempfile::tempdir().unwrap();
    let paths = paths(temp.path());
    let mut a = Store::open(&paths).unwrap();
    let mut b = Store::open(&paths).unwrap();
    let mut settings = a.settings().unwrap();
    b.settings().unwrap();
    settings.config.words = 25;
    a.save_settings(&settings).unwrap();
    assert!(b.save_settings(&settings).is_err());
    assert_eq!(b.settings().unwrap().config.words, 25);
    let base = storage::record(&finished(), &Capabilities::default(), false, 10000.0).unwrap();
    let workers: Vec<_> = (0..8)
        .map(|i| {
            let paths = paths.clone();
            let mut record = base.clone();
            record.id = format!("worker-{i}");
            std::thread::spawn(move || {
                Store::open(&paths).unwrap().save_result(&record).unwrap();
            })
        })
        .collect();
    for worker in workers {
        worker.join().unwrap();
    }
    assert_eq!(a.history(None, 100).unwrap().len(), 8);
}
#[test]
fn malformed_future_and_interrupted_storage_preserve_prior_data() {
    let temp = tempfile::tempdir().unwrap();
    let paths = paths(temp.path());
    let mut store = Store::open(&paths).unwrap();
    store.settings().unwrap();
    drop(store);
    let dbpath = paths.data.join("history.sqlite3");
    let mut db = rusqlite::Connection::open(&dbpath).unwrap();
    {
        let tx = db.transaction().unwrap();
        tx.execute(
            "INSERT INTO results VALUES('interrupted',1,'words','{}')",
            [],
        )
        .unwrap();
    } // Uncommitted write rolled back.
    assert!(
        Store::open(&paths)
            .unwrap()
            .history(None, 100)
            .unwrap()
            .is_empty()
    );
    db.pragma_update(None, "user_version", 99).unwrap();
    drop(db);
    assert!(Store::open(&paths).is_err());
    assert_eq!(
        rusqlite::Connection::open(&dbpath)
            .unwrap()
            .pragma_query_value(None, "user_version", |r| r.get::<_, i64>(0))
            .unwrap(),
        99
    );
    let bad = temp.path().join("malformed");
    std::fs::create_dir_all(&bad).unwrap();
    let path = bad.join("settings.sqlite3");
    std::fs::write(&path, b"not a database").unwrap();
    assert!(
        Store::open(&Paths {
            config: bad,
            data: paths.data
        })
        .is_err()
    );
    assert_eq!(std::fs::read(path).unwrap(), b"not a database");
}

#[test]
#[ignore = "Helper launched and terminated by abrupt_process_interruption_keeps_committed_history"]
fn interrupted_writer_process() {
    let path = std::env::var_os("CARET_INTERRUPTION_DB").expect("Test database path");
    let ready = std::env::var_os("CARET_INTERRUPTION_READY").expect("Test readiness path");
    let db = rusqlite::Connection::open(path).unwrap();
    db.execute_batch(
        "BEGIN IMMEDIATE; INSERT INTO results VALUES('interrupted-process',1,'words','{}');",
    )
    .unwrap();
    std::fs::write(ready, b"transaction open").unwrap();
    loop {
        std::thread::park();
    }
}

#[test]
fn abrupt_process_interruption_keeps_committed_history() {
    let temp = tempfile::tempdir().unwrap();
    let paths = paths(temp.path());
    let mut store = Store::open(&paths).unwrap();
    let record = storage::record(&finished(), &Capabilities::default(), false, 10000.0).unwrap();
    store.save_result(&record).unwrap();
    drop(store);
    let ready = temp.path().join("writer-ready");
    let mut child = std::process::Command::new(std::env::current_exe().unwrap())
        .args([
            "--ignored",
            "--exact",
            "storage::interrupted_writer_process",
        ])
        .env("CARET_INTERRUPTION_DB", paths.data.join("history.sqlite3"))
        .env("CARET_INTERRUPTION_READY", &ready)
        .spawn()
        .unwrap();
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(10);
    while !ready.exists() && std::time::Instant::now() < deadline {
        std::thread::sleep(std::time::Duration::from_millis(10));
    }
    let initialized = ready.exists();
    child.kill().unwrap();
    child.wait().unwrap();
    assert!(initialized, "Writer did not begin transaction");
    assert_eq!(
        Store::open(&paths).unwrap().history(None, 100).unwrap(),
        vec![serde_json::to_value(&record).unwrap()]
    );
}

#[test]
fn personal_best_queries_use_expression_index() {
    let temp = tempfile::tempdir().unwrap();
    let paths = paths(temp.path());
    let mut store = Store::open(&paths).unwrap();
    let record = storage::record(&finished(), &Capabilities::default(), false, 10000.0).unwrap();
    let group = record.personal_best_group.clone();
    store.save_result(&record).unwrap();
    assert!(store.best(&group).unwrap().is_some());
    assert!(store.bests_by_group().unwrap().contains_key(&group));
    drop(store);

    let db = rusqlite::Connection::open(paths.data.join("history.sqlite3")).unwrap();
    let plan = |sql: &str| -> String {
        let mut stmt = db.prepare(&format!("EXPLAIN QUERY PLAN {sql}")).unwrap();
        stmt.query_map([], |row| row.get::<_, String>(3))
            .unwrap()
            .map(|r| r.unwrap())
            .collect::<Vec<_>>()
            .join(" | ")
    };
    let best_plan = plan(
        "SELECT MAX(json_extract(json,'$.summary.wpm')) FROM results WHERE json_extract(json,'$.formatVersion')=1 AND json_extract(json,'$.personalBestEligible')=1 AND json_extract(json,'$.personalBestGroup')='g'",
    );
    assert!(
        best_plan.contains("results_pb_group_wpm"),
        "expected best() to use results_pb_group_wpm, got: {best_plan}"
    );
    let grouped_plan = plan(
        "SELECT json_extract(json, '$.personalBestGroup') AS best_group, MAX(json_extract(json, '$.summary.wpm')) FROM results WHERE json_extract(json, '$.formatVersion') = 1 AND json_extract(json, '$.personalBestEligible') = 1 AND json_type(json, '$.personalBestGroup') = 'text' AND json_type(json, '$.summary.wpm') IN ('integer', 'real') GROUP BY best_group",
    );
    assert!(
        grouped_plan.contains("results_pb_group_wpm"),
        "expected bests_by_group() to use results_pb_group_wpm, got: {grouped_plan}"
    );
}
