//! Session event recording: ordered capture and event log materialization.
//! Recorded events store their rounded capture timestamp in `test_ms` until
//! materialized relative to `origin()`.
use crate::{
    round2,
    wire::{Event, InputData, TimerData},
};
use std::collections::BTreeMap;

/// A session's recorded events, with the ordering state the event log reports.
#[derive(Default)]
pub(crate) struct Recorder {
    events: Vec<Event>,
    last_order: Option<(f64, u8)>,
    reordered: bool,
}

impl Recorder {
    /// Records an event (rounding its timestamp), noting when it precedes the latest one.
    pub(crate) fn push(&mut self, mut event: Event) {
        let now = round2(event.test_ms());
        *event.test_ms_mut() = now;
        let order = (now, event.rank());
        if let Some(previous) = self.last_order {
            let comparison = order
                .0
                .total_cmp(&previous.0)
                .then(order.1.cmp(&previous.1));
            if comparison.is_lt() {
                self.reordered = true;
            } else {
                self.last_order = Some(order);
            }
        } else {
            self.last_order = Some(order);
        }
        self.events.push(event);
    }

    /// The log's time origin: the timer start, else the earliest event.
    pub(crate) fn origin(&self) -> f64 {
        self.events
            .iter()
            .find(|e| {
                matches!(
                    e,
                    Event::Timer {
                        data: TimerData::Start { .. },
                        ..
                    }
                )
            })
            .map(Event::test_ms)
            .unwrap_or_else(|| {
                self.events
                    .iter()
                    .map(Event::test_ms)
                    .reduce(f64::min)
                    .unwrap_or(0.0)
            })
    }

    /// Wire events recorded after the first `count`, timed from `origin`.
    pub(crate) fn since(&self, count: usize, origin: f64) -> Vec<Event> {
        self.events
            .get(count..)
            .unwrap_or_default()
            .iter()
            .map(|event| event.shifted(origin))
            .collect()
    }

    /// Every wire event in time order (ties by [`Event::rank`]), timed from the origin.
    pub(crate) fn log_events(&self) -> Vec<Event> {
        let mut events = self.events.clone();
        events.sort_by(|a, b| {
            a.test_ms()
                .total_cmp(&b.test_ms())
                .then(a.rank().cmp(&b.rank()))
        });
        let origin = self.origin();
        for event in &mut events {
            *event.test_ms_mut() = round2(event.test_ms() - origin);
        }
        events
    }

    /// Mean press duration of matched keydown/keyup pairs; 80 ms without any.
    pub(crate) fn average_key_duration(&self) -> f64 {
        let mut down = BTreeMap::new();
        for event in &self.events {
            if let Event::Keydown { test_ms, data } = event {
                down.insert(data.code.as_str(), *test_ms);
            }
        }
        let mut durations = vec![];
        for event in &self.events {
            let Event::Keyup { test_ms, data } = event else {
                continue;
            };
            if let Some(start) = down.remove(data.code.as_str()) {
                let duration = *test_ms - start;
                if duration > 0.0 {
                    durations.push(duration);
                }
            }
        }
        if durations.is_empty() {
            80.0
        } else {
            round2(durations.iter().sum::<f64>() / durations.len() as f64)
        }
    }

    pub(crate) fn events(&self) -> &[Event] {
        &self.events
    }

    /// Mark the latest delete event as having cleared the next word.
    pub(crate) fn mark_last_cleared_next_word(&mut self) {
        if let Some(Event::Input {
            data: InputData::DeleteContentBackward { data } | InputData::DeleteWordBackward { data },
            ..
        }) = self.events.last_mut()
        {
            data.cleared_next_word = Some(true);
        }
    }

    /// Whether an event arrived out of order since the last [`Self::clear_reordered`].
    pub(crate) fn reordered(&self) -> bool {
        self.reordered
    }

    pub(crate) fn clear_reordered(&mut self) {
        self.reordered = false;
    }

    /// Drops every event and the ordering they set.
    pub(crate) fn clear(&mut self) {
        self.events.clear();
        self.last_order = None;
    }

    /// Drops key and input events outside the timer: releases and all but the
    /// last press before the start; input, presses and their releases after the end.
    pub(crate) fn trim_to_timer(&mut self) {
        let start = self
            .events
            .iter()
            .find(|e| {
                matches!(
                    e,
                    Event::Timer {
                        data: TimerData::Start { .. },
                        ..
                    }
                )
            })
            .map(Event::test_ms);
        let end = self
            .events
            .iter()
            .find(|e| {
                matches!(
                    e,
                    Event::Timer {
                        data: TimerData::End { .. },
                        ..
                    }
                )
            })
            .map(Event::test_ms);
        let last_pre = self
            .events
            .iter()
            .enumerate()
            .filter(|(_, e)| {
                matches!(e, Event::Keydown { .. }) && start.is_some_and(|start| e.test_ms() < start)
            })
            .map(|(i, _)| i)
            .next_back();
        let post_codes: Vec<String> = self
            .events
            .iter()
            .filter_map(|e| match e {
                Event::Keydown { test_ms, data } if end.is_some_and(|end| *test_ms > end) => {
                    Some(data.code.clone())
                }
                _ => None,
            })
            .collect();
        let mut index = 0;
        self.retain(|e| {
            let current = index;
            index += 1;
            let now = e.test_ms();
            if let Some(start) = start
                && now < start
                && (matches!(e, Event::Keyup { .. })
                    || (matches!(e, Event::Keydown { .. }) && Some(current) != last_pre))
            {
                return false;
            }
            if let Some(end) = end
                && now > end
                && (matches!(e, Event::Input { .. } | Event::Keydown { .. })
                    || matches!(e, Event::Keyup { data, .. } if post_codes.contains(&data.code)))
            {
                return false;
            }
            true
        });
    }

    /// Keeps the events `keep` accepts, then orders later events after the latest survivor.
    fn retain(&mut self, keep: impl FnMut(&Event) -> bool) {
        self.events.retain(keep);
        self.last_order = self
            .events
            .iter()
            .map(|event| (event.test_ms(), event.rank()))
            .max_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        Text,
        wire::{DeleteData, KeyData},
    };

    fn key(code: &str) -> KeyData {
        KeyData {
            code: code.into(),
            ctrl: None,
            shift: None,
            alt: None,
            meta: None,
            estimated: None,
        }
    }

    fn dummy_input(now: f64) -> Event {
        Event::Input {
            test_ms: now,
            data: InputData::DeleteContentBackward {
                data: DeleteData {
                    word_index: 0,
                    char_index: 0,
                    input_value: Text::default(),
                    automatic: None,
                    cleared_next_word: None,
                },
            },
        }
    }

    fn event_kind(event: &Event) -> &'static str {
        match event {
            Event::Input { .. } => "input",
            Event::Keydown { .. } => "keydown",
            Event::Keyup { .. } => "keyup",
            Event::Timer { .. } => "timer",
            Event::Composition { .. } => "composition",
        }
    }

    fn kinds(recorder: &Recorder) -> Vec<(&'static str, f64)> {
        recorder
            .events()
            .iter()
            .map(|event| (event_kind(event), event.test_ms()))
            .collect()
    }

    #[test]
    fn flags_events_older_than_the_latest_until_cleared() {
        let mut recorder = Recorder::default();
        recorder.push(dummy_input(10.0));
        // Same time, lower rank: a keydown sorts before the input it caused.
        recorder.push(Event::Keydown {
            test_ms: 10.0,
            data: key("KeyA"),
        });
        assert!(recorder.reordered());
        recorder.clear_reordered();
        recorder.push(dummy_input(10.0));
        assert!(!recorder.reordered());
    }

    #[test]
    fn times_wire_events_from_the_timer_start_in_rank_order() {
        let mut recorder = Recorder::default();
        recorder.push(Event::Keydown {
            test_ms: 5.0,
            data: key("KeyA"),
        });
        recorder.push(Event::Timer {
            test_ms: 10.0,
            data: TimerData::Start {
                timer: 0.0,
                date: 0.0,
            },
        });
        recorder.push(dummy_input(12.004));
        recorder.push(Event::Keyup {
            test_ms: 12.0,
            data: key("KeyA"),
        });
        assert_eq!(recorder.origin(), 10.0);
        let log: Vec<_> = recorder
            .log_events()
            .into_iter()
            .map(|event| (event_kind(&event), event.test_ms()))
            .collect();
        assert_eq!(
            log,
            [
                ("keydown", -5.0),
                ("timer", 0.0),
                ("keyup", 2.0),
                ("input", 2.0),
            ]
        );
        assert_eq!(recorder.since(3, recorder.origin()).len(), 1);
    }

    #[test]
    fn averages_matched_presses_with_a_default() {
        let mut recorder = Recorder::default();
        assert_eq!(recorder.average_key_duration(), 80.0);
        recorder.push(Event::Keydown {
            test_ms: 0.0,
            data: key("KeyA"),
        });
        recorder.push(Event::Keyup {
            test_ms: 40.0,
            data: key("KeyA"),
        });
        recorder.push(Event::Keydown {
            test_ms: 50.0,
            data: key("KeyB"),
        });
        recorder.push(Event::Keyup {
            test_ms: 110.0,
            data: key("KeyB"),
        });
        assert_eq!(recorder.average_key_duration(), 50.0);
    }

    #[test]
    fn trims_key_events_outside_the_timer() {
        let mut recorder = Recorder::default();
        recorder.push(Event::Keydown {
            test_ms: 1.0,
            data: key("KeyA"),
        });
        recorder.push(Event::Keyup {
            test_ms: 2.0,
            data: key("KeyA"),
        });
        recorder.push(Event::Keydown {
            test_ms: 3.0,
            data: key("KeyB"),
        });
        recorder.push(Event::Timer {
            test_ms: 4.0,
            data: TimerData::Start {
                timer: 0.0,
                date: 0.0,
            },
        });
        recorder.push(dummy_input(5.0));
        recorder.push(Event::Timer {
            test_ms: 6.0,
            data: TimerData::End {
                timer: 0.0,
                date: 0.0,
            },
        });
        recorder.push(Event::Keyup {
            test_ms: 7.0,
            data: key("KeyB"),
        });
        recorder.push(Event::Keydown {
            test_ms: 8.0,
            data: key("KeyC"),
        });
        recorder.push(dummy_input(8.0));
        recorder.push(Event::Keyup {
            test_ms: 9.0,
            data: key("KeyC"),
        });
        recorder.trim_to_timer();
        assert_eq!(
            kinds(&recorder),
            [
                ("keydown", 3.0),
                ("timer", 4.0),
                ("input", 5.0),
                ("timer", 6.0),
                ("keyup", 7.0),
            ]
        );
        // Later events order after the latest survivor, not the trimmed ones.
        recorder.push(Event::Keyup {
            test_ms: 8.0,
            data: key("KeyD"),
        });
        assert!(!recorder.reordered());
    }
}
