use serde_json::Value;
use typing_engine::{
    Text,
    content::{Queue, Source},
};
#[test]
fn poetry_and_extracted_article_cleanup_match_unchanged_typescript() {
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../packages/typing-fixtures/oracle/content.json");
    let references: Vec<Value> = serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap();
    for (index, reference) in references.into_iter().enumerate() {
        let source: Source = serde_json::from_value(reference["source"].clone()).unwrap();
        let section = source
            .normalize(reference["english"].as_bool().unwrap())
            .unwrap();
        assert_eq!(
            serde_json::to_value(section).unwrap(),
            reference["expected"],
            "content case {index}"
        );
    }
}
fn poem(word: &str) -> Source {
    Source::Poem {
        title: Text::from("Title"),
        author: Text::from("Author"),
        lines: vec![Text::from(word)],
    }
}
fn source_preparation(sections: Vec<Source>) -> typing_engine::generation::Prepare {
    serde_json::from_value(serde_json::json!({
        "config":{"mode":"time","time":0,"funbox":["poetry"]},
        "language":{"name":"english","words":[[98,97,115,101]]},
        "random":{"kind":"seeded","state":1},
        "sections":sections
    }))
    .unwrap()
}
#[test]
fn replacing_initial_preparation_cannot_reuse_an_old_pending_request_token() {
    let mut content = typing_engine::generation::Content::default();
    content.prepare(source_preparation(vec![])).unwrap();
    assert!(content.start_session(false).is_err());
    let old = content
        .generator()
        .unwrap()
        .pending_request()
        .unwrap()
        .clone();
    content.prepare(source_preparation(vec![])).unwrap();
    assert!(content.start_session(false).is_err());
    let current = content
        .generator()
        .unwrap()
        .pending_request()
        .unwrap()
        .clone();
    assert_eq!(old.id, current.id);
    assert_eq!(old.generation + 1, current.generation);
    assert!(
        content
            .generator()
            .unwrap()
            .supply(&old, poem("stale"))
            .is_err()
    );
    assert_eq!(
        content.generator().unwrap().pending_request(),
        Some(&current)
    );
    content
        .generator()
        .unwrap()
        .supply(&current, poem(&vec!["one"; 100].join(" ")))
        .unwrap();
    let mut session = content.start_session(false).unwrap();
    assert_eq!(
        session
            .apply(serde_json::from_value(serde_json::json!({"op":"view","now":0})).unwrap())
            .unwrap()
            .generation,
        current.generation
    );
}
#[test]
fn recycling_after_session_resets_advances_automatic_and_content_generations() {
    let mut content = typing_engine::generation::Content::default();
    let sources = || vec![poem(&vec!["one"; 100].join(" "))];
    content.prepare(source_preparation(sources())).unwrap();
    let mut first = content.start_session(false).unwrap();
    let command = |value| serde_json::from_value(value).unwrap();
    first
        .apply(command(serde_json::json!({"op":"reset","now":0})))
        .unwrap();
    first
        .apply(command(serde_json::json!({"op":"reset","now":0})))
        .unwrap();
    let old = first
        .apply(command(
            serde_json::json!({"op":"insert","data":Text::from("one "),"now":0}),
        ))
        .unwrap()
        .content_request
        .unwrap();
    assert_eq!(old.generation, 2);
    content.recycle_session(first);
    content.prepare(source_preparation(sources())).unwrap();
    let mut second = content.start_session(false).unwrap();
    let update = second
        .apply(command(
            serde_json::json!({"op":"insert","data":Text::from("one "),"now":0}),
        ))
        .unwrap();
    let current = update.content_request.unwrap();
    assert_eq!(update.generation, 3);
    assert_eq!(current.generation, 3);
    let log = second.log();
    assert!(second.apply(command(serde_json::json!({"op":"supplyContent","request":old,"source":poem("stale"),"now":10}))).is_err());
    assert_eq!(second.log(), log);
    assert_eq!(
        second
            .apply(command(serde_json::json!({"op":"view","now":10})))
            .unwrap()
            .content_request,
        Some(current)
    );
}
#[test]
fn section_requests_are_owned_bounded_and_cancelled_by_generation() {
    let mut queue = Queue::new("poetry".into(), "english".into(), true);
    let first = queue.request();
    assert_eq!(queue.request(), first);
    assert!(
        queue
            .supply(
                &first,
                Source::Article {
                    title: Text::default(),
                    author: None,
                    plain_text: Text::from("text")
                }
            )
            .is_err()
    );
    assert_eq!(queue.pending(), Some(&first));
    queue.reset(1);
    let second = queue.request();
    assert_ne!(first, second);
    assert!(queue.supply(&first, poem("stale")).is_err());
    let mut forged = second.clone();
    forged.language = "french".into();
    assert!(queue.supply(&forged, poem("forged")).is_err());
    queue.supply(&second, poem("fresh")).unwrap();
    assert!(queue.pending().is_none());
    assert_eq!(queue.pop().unwrap().words, vec![Text::from("fresh")]);
    for _ in 0..16 {
        queue.prefetch(poem("word")).unwrap();
    }
    assert!(queue.prefetch(poem("overflow")).is_err());
    for _ in 0..16 {
        assert_eq!(queue.pop().unwrap().words, vec![Text::from("word")]);
    }
    assert!(queue.is_empty());
}

fn section_generator(prefetch: Vec<Source>) -> typing_engine::generation::Generator {
    use typing_engine::{
        Config, Mode,
        generation::{Assets, Generator, Language},
        random::Random,
    };
    let config = Config {
        mode: Mode::Words,
        words: 12,
        punctuation: true,
        funbox: vec!["poetry".into()],
        ..Config::default()
    };
    Generator::with_assets(
        config,
        Language {
            name: "english".into(),
            words: vec![Text::from("base")],
            ..Language::default()
        },
        None,
        Random::seeded(4),
        &mut Assets {
            sections: prefetch,
            ..Assets::default()
        },
    )
    .unwrap()
}
#[test]
fn deferred_initial_generation_resumes_without_repeating_words_or_random_draws() {
    let sources: Vec<_> = (0..4)
        .map(|index| poem(&format!("Section{index} café Three Four")))
        .collect();
    let mut baseline = section_generator(sources.clone());
    let expected = baseline.generate(false).unwrap();
    let mut deferred = section_generator(vec![]);
    let mut replies = 0;
    let actual = loop {
        match deferred.generate(false) {
            Ok(generated) => break generated,
            Err(error) => {
                assert_eq!(error, "Section content required");
                let request = deferred.pending_request().unwrap().clone();
                assert!(deferred.generate(true).is_err());
                deferred.supply(&request, sources[replies].clone()).unwrap();
                assert!(deferred.supply(&request, poem("duplicate")).is_err());
                replies += 1;
            }
        }
    };
    assert_eq!(replies, 3);
    assert_eq!(
        serde_json::to_value(deferred.random_state()).unwrap(),
        serde_json::to_value(baseline.random_state()).unwrap()
    );
    assert_eq!(
        serde_json::to_value(&actual).unwrap(),
        serde_json::to_value(&expected).unwrap()
    );
    assert_eq!(actual.words[0], Text::from("Section0 "));
    assert_eq!(actual.words[1], Text::from("café "));
    assert_eq!(
        serde_json::to_value(deferred.generate(true).unwrap()).unwrap(),
        serde_json::to_value(expected).unwrap()
    );
}
#[test]
fn content_retains_initial_generator_while_session_creation_waits() {
    use typing_engine::{
        Config, Mode,
        generation::{Content, Language, Prepare},
        random::Random,
    };
    let mut content = Content::default();
    content
        .prepare(Prepare {
            config: Config {
                mode: Mode::Words,
                words: 2,
                funbox: vec!["poetry".into()],
                ..Config::default()
            },
            language: Language {
                name: "english".into(),
                words: vec![Text::from("base")],
                ..Language::default()
            },
            custom: None,
            random: Random::seeded(1),
            quotes: None,
            polyglot: vec![],
            selected_quote_id: 1,
            favorite_quote_ids: vec![],
            sections: vec![],
        })
        .unwrap();
    assert!(content.start_session(false).is_err());
    let request = content
        .generator()
        .unwrap()
        .pending_request()
        .unwrap()
        .clone();
    content
        .generator()
        .unwrap()
        .supply(&request, poem("one two"))
        .unwrap();
    let session = content.start_session(false).unwrap();
    assert_eq!(
        session.snapshot().words,
        vec![Text::from("one "), Text::from("two")]
    );
}

fn running_section_session(difficulty: typing_engine::Difficulty) -> typing_engine::Session {
    use typing_engine::{
        Config, Mode,
        generation::{Assets, Generator, Language},
        random::Random,
    };
    let generator = Generator::with_assets(
        Config {
            mode: Mode::Time,
            time: 0.0,
            difficulty,
            funbox: vec!["poetry".into()],
            ..Config::default()
        },
        Language {
            name: "english".into(),
            words: vec![Text::from("base")],
            ..Language::default()
        },
        None,
        Random::seeded(1),
        &mut Assets {
            sections: vec![poem(&vec!["one"; 100].join(" "))],
            ..Assets::default()
        },
    )
    .unwrap();
    typing_engine::Session::from_generator(generator, false).unwrap()
}
fn commit(
    session: &mut typing_engine::Session,
    text: &str,
    now: f64,
) -> typing_engine::session::Update {
    session.apply(serde_json::from_value(serde_json::json!({"op":"insert","data":Text::from(text),"now":now,"date":1_000_000.0+now})).unwrap()).unwrap()
}
#[test]
fn active_session_prefetches_then_preserves_a_committed_batch_until_reply() {
    let mut session = running_section_session(typing_engine::Difficulty::Normal);
    let first = commit(&mut session, "one ", 0.0);
    let request = first.content_request.unwrap();
    assert!(!first.awaiting_content);
    assert_eq!(first.state.word_index, 1);
    let waiting = commit(&mut session, &"one ".repeat(100), 100.0);
    assert!(waiting.awaiting_content);
    assert_eq!(waiting.state.word_index, 99);
    assert_eq!(waiting.content_request, Some(request.clone()));
    let log = session.log();
    let blocked = commit(&mut session, "unaccepted", 200.0);
    assert!(blocked.awaiting_content);
    assert_eq!(log, session.log());
    session
        .apply(
            serde_json::from_value(
                serde_json::json!({"op":"delete","kind":"deleteWordBackward","now":300.0}),
            )
            .unwrap(),
        )
        .unwrap();
    assert_eq!(log, session.log());
    let resumed = session
        .apply(typing_engine::Command::SupplyContent {
            now: 1000.0,
            date: 1_001_000.0,
            request,
            source: Box::new(poem("one two three")),
        })
        .unwrap();
    assert!(!resumed.awaiting_content);
    assert_eq!(resumed.state.word_index, 101);
    assert_eq!(session.snapshot().words[101], Text::from("two "));
    let inserted = session.log()["events"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|event| event["type"] == "input")
        .count();
    assert_eq!(inserted, 404);
}
#[test]
fn reset_and_timeout_cancel_pending_reply_and_remaining_committed_units() {
    use typing_engine::Command;
    for reset in [false, true] {
        let mut session = running_section_session(typing_engine::Difficulty::Normal);
        let waiting = commit(&mut session, &"one ".repeat(101), 0.0);
        assert!(waiting.awaiting_content);
        let request = waiting.content_request.unwrap();
        if !reset {
            session
                .apply(Command::Configure {
                    now: 0.0,
                    config: Box::new(typing_engine::Config {
                        mode: typing_engine::Mode::Time,
                        time: 1.0,
                        funbox: vec!["poetry".into()],
                        ..typing_engine::Config::default()
                    }),
                })
                .unwrap();
        }
        session
            .apply(if reset {
                Command::Reset { now: 1.0 }
            } else {
                Command::Advance {
                    now: 1000.0,
                    date: 1_001_000.0,
                }
            })
            .unwrap();
        let log = session.log();
        assert!(
            session
                .apply(Command::SupplyContent {
                    now: 2.0,
                    date: 1_000_002.0,
                    request,
                    source: Box::new(poem("late content"))
                })
                .is_err()
        );
        assert_eq!(log, session.log());
        assert_eq!(session.state().ended, !reset);
    }
}
#[test]
fn failure_after_await_uses_reply_time_without_retiming_captured_input() {
    use typing_engine::Command;
    let mut session = running_section_session(typing_engine::Difficulty::Master);
    for index in 0..99 {
        commit(&mut session, "one ", index as f64 * 100.0);
    }
    let waiting = commit(&mut session, "xone ", 9900.0);
    assert!(waiting.awaiting_content);
    assert!(!waiting.state.ended);
    let update = session
        .apply(Command::SupplyContent {
            now: 20000.0,
            date: 1_020_000.0,
            request: waiting.content_request.unwrap(),
            source: Box::new(poem("next section")),
        })
        .unwrap();
    assert!(update.state.ended);
    assert_eq!(update.state.word_index, 100);
    assert_eq!(update.state.reason.as_deref(), Some("difficulty"));
    let log = session.log();
    let events = log["events"].as_array().unwrap();
    assert_eq!(events.last().unwrap()["testMs"].as_f64(), Some(20000.0));
    assert_eq!(
        events
            .iter()
            .rev()
            .find(|event| event["type"] == "input")
            .unwrap()["testMs"]
            .as_f64(),
        Some(9900.0)
    );
}

#[test]
fn section_generation_and_random_draw_order_match_frozen_typescript() {
    use typing_engine::generation::{Assets, Generator};
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../packages/typing-fixtures/oracle/section-generation.json");
    let cases: Vec<Value> = serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap();
    for case in cases {
        let mut generator = Generator::with_assets(
            serde_json::from_value(case["config"].clone()).unwrap(),
            serde_json::from_value(case["language"].clone()).unwrap(),
            None,
            typing_engine::random::Random::seeded(case["seed"].as_u64().unwrap() as u32),
            &mut Assets {
                sections: serde_json::from_value(case["sources"].clone()).unwrap(),
                ..Assets::default()
            },
        )
        .unwrap();
        let mut generated = generator.generate(false).unwrap();
        if case["repeat"] == true {
            generated = generator.generate(true).unwrap();
        }
        let mut words = generated.words.clone();
        let mut extra = vec![];
        for _ in 0..case["expected"]["extra"].as_array().unwrap().len() {
            let strip = |word: &Text| {
                let mut word = word.clone();
                if matches!(word.0.last(), Some(32 | 10)) {
                    word.0.pop();
                }
                word
            };
            let previous = words.last().map(strip);
            let previous2 = words.get(words.len().wrapping_sub(2)).map(strip);
            let next = generator
                .next(words.len(), 100, previous.as_ref(), previous2.as_ref())
                .unwrap();
            words.push(next.word.clone());
            extra.push(next);
        }
        let mut actual = serde_json::to_value(generated).unwrap();
        actual["extra"] = serde_json::to_value(extra).unwrap();
        actual["allWordsGenerated"] = serde_json::json!(generator.all_generated());
        assert_eq!(actual, case["expected"], "{}", case["name"]);
        assert_eq!(
            generator.random_state().clone().draw().unwrap(),
            case["randomTail"].as_f64().unwrap(),
            "{} RNG",
            case["name"]
        );
    }
}

#[test]
fn initial_source_failure_matches_frozen_recovery_and_requires_reprepare() {
    use typing_engine::error::ErrorCode;
    let references: Vec<Value> = serde_json::from_slice(
        &std::fs::read(
            std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("../../packages/typing-fixtures/oracle/source-recovery.json"),
        )
        .unwrap(),
    )
    .unwrap();
    for reference in references {
        let mut content = typing_engine::generation::Content::default();
        let mut preparation = source_preparation(vec![]);
        preparation.config.funbox = vec![reference["kind"].as_str().unwrap().into()];
        content.prepare(preparation).unwrap();
        assert!(content.start_session(false).is_err());
        let generator = content.generator().unwrap();
        let request = generator.pending_request().unwrap().clone();
        let error = generator.fail_source(&request, false).unwrap();
        assert_eq!(error.code, ErrorCode::SourceUnavailable);
        assert_eq!(
            serde_json::json!({"message":error.message,"recovery":error.recovery}),
            reference["expected"]
        );
        assert!(generator.pending_request().is_none());
        assert_eq!(
            generator.generate(false).unwrap_err().code,
            ErrorCode::SourceUnavailable
        );
        assert_eq!(
            generator.supply(&request, poem("late")).unwrap_err().code,
            ErrorCode::StaleRequest
        );
        content
            .prepare(source_preparation(vec![poem(&vec!["one"; 100].join(" "))]))
            .unwrap();
        assert!(content.start_session(false).is_ok());
    }
}
#[test]
fn active_source_failure_preserves_captured_input_and_never_scores_an_io_failure() {
    use typing_engine::{Command, error::ErrorCode};
    for exhausted in [false, true] {
        let mut session = running_section_session(typing_engine::Difficulty::Normal);
        let batch = if exhausted {
            "one ".repeat(101)
        } else {
            "one ".into()
        };
        let waiting = commit(&mut session, &batch, 0.0);
        let request = waiting.content_request.unwrap();
        let mut stale = request.clone();
        stale.generation += 1;
        let before = session.log();
        assert_eq!(
            session
                .apply(Command::FailContent {
                    now: 10.0,
                    request: stale
                })
                .err()
                .unwrap()
                .code,
            ErrorCode::StaleRequest
        );
        assert_eq!(session.log(), before);
        let error = session
            .apply(Command::FailContent {
                now: 10.0,
                request: request.clone(),
            })
            .err()
            .unwrap();
        assert_eq!(error.code, ErrorCode::SourceUnavailable);
        assert_eq!(
            serde_json::to_value(error.recovery).unwrap(),
            serde_json::json!([
                {"op":"errorNotice","message":"Error while getting section. Please try again later"},
                {"op":"disableFunbox","name":"poetry","noRestart":false}, {"op":"restart"}
            ])
        );
        assert_eq!(session.state().awaiting_recovery, Some(true));
        assert!(session.state().reason.is_none());
        assert_eq!(session.log(), before);
        assert!(commit(&mut session, "discarded", 20.0).events.is_empty());
        assert!(
            session
                .apply(Command::Advance {
                    now: 5000.0,
                    date: 0.0
                })
                .unwrap()
                .events
                .is_empty()
        );
        assert_eq!(session.log(), before);
        assert_eq!(
            session
                .apply(Command::SupplyContent {
                    now: 5000.0,
                    date: 0.0,
                    request,
                    source: Box::new(poem("late"))
                })
                .err()
                .unwrap()
                .code,
            ErrorCode::StaleRequest
        );
        session
            .apply(Command::Abandon {
                now: 5010.0,
                date: 9000.0,
            })
            .unwrap();
        assert!(session.state().ended);
        assert!(session.state().reason.is_none());
        let after = session.log();
        assert_eq!(
            after["events"].as_array().unwrap().len(),
            before["events"].as_array().unwrap().len() + 1
        );
        assert_eq!(
            after["events"].as_array().unwrap().last().unwrap()["testMs"],
            5010.0
        );
        session.apply(Command::Reset { now: 5020.0 }).unwrap();
        assert!(session.state().awaiting_recovery.is_none());
        assert!(session.log()["events"].as_array().unwrap().is_empty());
    }
}

#[test]
fn inspecting_generated_content_then_starting_uses_one_source_and_rng_sequence() {
    let mut content = typing_engine::generation::Content::default();
    content
        .prepare(source_preparation(vec![poem(&vec!["one"; 100].join(" "))]))
        .unwrap();
    let generated = content.generate(false).unwrap();
    assert!(
        content
            .prepared_generator()
            .unwrap()
            .pending_request()
            .is_none()
    );
    let session = content.start_session(false).unwrap();
    assert_eq!(session.snapshot().words, generated.words);
    assert_eq!(
        session.snapshot().section_indexes,
        generated.section_indexes
    );
    assert!(content.start_session(false).is_err());
}
