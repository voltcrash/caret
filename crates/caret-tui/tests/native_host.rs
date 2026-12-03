use caret_tui::engine::EngineHost;
use typing_engine::{Config, Mode, Text, generation::Language};

#[test]
fn native_host_preserves_input_clocks_repeat_targets_and_missing_keyboard_data() {
    let mut host = EngineHost::new(
        Config {
            mode: Mode::Words,
            words: 2,
            ..Default::default()
        },
        Language {
            name: "english".into(),
            words: ["a", "b", "c", "d"].into_iter().map(Text::from).collect(),
            ..Default::default()
        },
        None,
        42,
    )
    .unwrap();
    let original = host.words.clone();
    host.insert(&original[0].display_lossy(), 100.0, 10_100.0)
        .unwrap();
    assert_eq!(host.state().word_index, 1);
    assert_eq!(host.inputs[0], original[0]);
    host.insert(&original[1].display_lossy(), 1100.0, 11_100.0)
        .unwrap();
    assert!(host.state().ended);
    let result = host.result().unwrap();
    assert_eq!(result.wpm, 36.0);
    assert_eq!(result.acc, 100.0);
    assert_eq!(result.test_duration, 1.0);
    assert!(result.key_duration.is_empty());
    assert!(host.log().unwrap().events.iter().all(|event| {
        !matches!(
            event,
            typing_engine::wire::Event::Keydown { .. } | typing_engine::wire::Event::Keyup { .. }
        )
    }));
    assert!(host.restart(true, 1200.0, 11_200.0).unwrap());
    assert_eq!(host.words, original);
    assert_eq!(host.seed, 42);
    assert!(!host.state().active);
    assert!(!host.state().ended);
    assert!(host.inputs.is_empty());
}

#[test]
fn blocked_restart_keeps_the_running_test() {
    let mut host = EngineHost::new(
        Config {
            mode: Mode::Words,
            words: 2,
            funbox: vec!["no_quit".into()],
            ..Default::default()
        },
        Language {
            name: "english".into(),
            words: ["a", "b", "c", "d"].into_iter().map(Text::from).collect(),
            ..Default::default()
        },
        None,
        42,
    )
    .unwrap();
    let original = host.words.clone();
    host.insert(&original[0].display_lossy(), 100.0, 10_100.0)
        .unwrap();
    assert!(!host.restart(false, 200.0, 10_200.0).unwrap());
    assert!(host.state().active);
    assert_eq!(host.words, original);
    assert_eq!(host.state().word_index, 1);
}

#[test]
fn bailout_outside_a_running_test_is_ignored() {
    let mut host = EngineHost::new(
        Config {
            mode: Mode::Words,
            words: 2,
            ..Default::default()
        },
        Language {
            name: "english".into(),
            words: ["a", "b", "c", "d"].into_iter().map(Text::from).collect(),
            ..Default::default()
        },
        None,
        42,
    )
    .unwrap();
    host.bail_out(0.0, 10_000.0).unwrap();
    let words = host.words.clone();
    for (index, word) in words.iter().enumerate() {
        let at = 100.0 * (index + 1) as f64;
        host.insert(&word.display_lossy(), at, 10_000.0 + at)
            .unwrap();
    }
    assert!(host.state().ended);
    host.bail_out(1000.0, 11_000.0).unwrap();
    assert!(!host.log().unwrap().context.bailed_out);
}
