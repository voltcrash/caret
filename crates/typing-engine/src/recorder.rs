//! Session event recording: ordered capture and event log materialization.
use crate::{
    round2,
    wire::{CompositionData, Event, InputData, KeyData, TimerData},
};
use std::collections::BTreeMap;

#[derive(Clone, Debug)]
pub(crate) enum RecordedData {
    Input(InputData),
    Keydown(KeyData),
    Keyup(KeyData),
    Timer(TimerData),
    Composition(CompositionData),
}

impl RecordedData {
    /// Sort rank among events sharing a timestamp: releases before presses before input.
    pub(crate) fn rank(&self) -> u8 {
        match self {
            Self::Keyup(_) => 0,
            Self::Keydown(_) => 1,
            Self::Input(_) => 2,
            Self::Composition(_) => 3,
            Self::Timer(_) => 4,
        }
    }
}

#[derive(Clone, Debug)]
pub(crate) struct Recorded {
    pub(crate) now: f64,
    pub(crate) data: RecordedData,
}

impl Recorded {
    /// The wire event, timed from the log's `origin`.
    pub(crate) fn at(&self, origin: f64) -> Event {
        let test_ms = round2(self.now - origin);
        match &self.data {
            RecordedData::Input(data) => Event::Input {
                test_ms,
                data: data.clone(),
            },
            RecordedData::Keydown(data) => Event::Keydown {
                test_ms,
                data: data.clone(),
            },
            RecordedData::Keyup(data) => Event::Keyup {
                test_ms,
                data: data.clone(),
            },
            RecordedData::Timer(data) => Event::Timer {
                test_ms,
                data: data.clone(),
            },
            RecordedData::Composition(data) => Event::Composition {
                test_ms,
                data: data.clone(),
            },
        }
    }
}

/// A session's recorded events, with the ordering state the event log reports.
#[derive(Default)]
pub(crate) struct Recorder {
    events: Vec<Recorded>,
    last_order: Option<(f64, u8)>,
    reordered: bool,
}

impl Recorder {
    /// Records an event at `now` (rounded), noting when it precedes the latest one.
    pub(crate) fn push(&mut self, now: f64, data: RecordedData) {
        let now = round2(now);
        let order = (now, data.rank());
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
        self.events.push(Recorded { now, data });
    }

    /// The log's time origin: the timer start, else the earliest event.
    pub(crate) fn origin(&self) -> f64 {
        self.events
            .iter()
            .find(|e| matches!(e.data, RecordedData::Timer(TimerData::Start { .. })))
            .map(|e| e.now)
            .unwrap_or_else(|| {
                self.events
                    .iter()
                    .map(|e| e.now)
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
            .map(|event| event.at(origin))
            .collect()
    }

    /// Every wire event in time order (ties by [`RecordedData::rank`]), timed from the origin.
    pub(crate) fn log_events(&self) -> Vec<Event> {
        let mut events = self.events.clone();
        events.sort_by(|a, b| {
            a.now
                .total_cmp(&b.now)
                .then(a.data.rank().cmp(&b.data.rank()))
        });
        let origin = self.origin();
        events.iter().map(|event| event.at(origin)).collect()
    }

    /// Mean press duration of matched keydown/keyup pairs; 80 ms without any.
    pub(crate) fn average_key_duration(&self) -> f64 {
        let mut down = BTreeMap::new();
        for event in &self.events {
            if let RecordedData::Keydown(data) = &event.data {
                down.insert(data.code.as_str(), event.now);
            }
        }
        let mut durations = vec![];
        for event in &self.events {
            let RecordedData::Keyup(data) = &event.data else {
                continue;
            };
            if let Some(start) = down.remove(data.code.as_str()) {
                let duration = event.now - start;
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

    pub(crate) fn events(&self) -> &[Recorded] {
        &self.events
    }

    /// Mark the latest delete event as having cleared the next word.
    pub(crate) fn mark_last_cleared_next_word(&mut self) {
        if let Some(Recorded {
            data:
                RecordedData::Input(
                    InputData::DeleteContentBackward { data }
                    | InputData::DeleteWordBackward { data },
                ),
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
            .find(|e| matches!(e.data, RecordedData::Timer(TimerData::Start { .. })))
            .map(|e| e.now);
        let end = self
            .events
            .iter()
            .find(|e| matches!(e.data, RecordedData::Timer(TimerData::End { .. })))
            .map(|e| e.now);
        let last_pre = self
            .events
            .iter()
            .enumerate()
            .filter(|(_, e)| {
                matches!(e.data, RecordedData::Keydown(_))
                    && start.is_some_and(|start| e.now < start)
            })
            .map(|(i, _)| i)
            .next_back();
        let post_codes: Vec<String> = self
            .events
            .iter()
            .filter_map(|e| match &e.data {
                RecordedData::Keydown(data) if end.is_some_and(|end| e.now > end) => {
                    Some(data.code.clone())
                }
                _ => None,
            })
            .collect();
        let mut index = 0;
        self.retain(|e| {
            let current = index;
            index += 1;
            if let Some(start) = start
                && e.now < start
                && (matches!(e.data, RecordedData::Keyup(_))
                    || (matches!(e.data, RecordedData::Keydown(_)) && Some(current) != last_pre))
            {
                return false;
            }
            if let Some(end) = end
                && e.now > end
                && (matches!(e.data, RecordedData::Input(_) | RecordedData::Keydown(_))
                    || matches!(&e.data, RecordedData::Keyup(data) if post_codes.contains(&data.code)))
            {
                return false;
            }
            true
        });
    }

    /// Keeps the events `keep` accepts, then orders later events after the latest survivor.
    fn retain(&mut self, keep: impl FnMut(&Recorded) -> bool) {
        self.events.retain(keep);
        self.last_order = self
            .events
            .iter()
            .map(|event| (event.now, event.data.rank()))
            .max_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Text, wire::DeleteData};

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

    fn dummy_input() -> RecordedData {
        RecordedData::Input(InputData::DeleteContentBackward {
            data: DeleteData {
                word_index: 0,
                char_index: 0,
                input_value: Text::default(),
                automatic: None,
                cleared_next_word: None,
            },
        })
    }

    fn kind_name(data: &RecordedData) -> &'static str {
        match data {
            RecordedData::Input(_) => "input",
            RecordedData::Keydown(_) => "keydown",
            RecordedData::Keyup(_) => "keyup",
            RecordedData::Timer(_) => "timer",
            RecordedData::Composition(_) => "composition",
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
            .map(|event| (kind_name(&event.data), event.now))
            .collect()
    }

    #[test]
    fn flags_events_older_than_the_latest_until_cleared() {
        let mut recorder = Recorder::default();
        recorder.push(10.0, dummy_input());
        // Same time, lower rank: a keydown sorts before the input it caused.
        recorder.push(10.0, RecordedData::Keydown(key("KeyA")));
        assert!(recorder.reordered());
        recorder.clear_reordered();
        recorder.push(10.0, dummy_input());
        assert!(!recorder.reordered());
    }

    #[test]
    fn times_wire_events_from_the_timer_start_in_rank_order() {
        let mut recorder = Recorder::default();
        recorder.push(5.0, RecordedData::Keydown(key("KeyA")));
        recorder.push(
            10.0,
            RecordedData::Timer(TimerData::Start {
                timer: 0.0,
                date: 0.0,
            }),
        );
        recorder.push(12.004, dummy_input());
        recorder.push(12.0, RecordedData::Keyup(key("KeyA")));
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
        recorder.push(0.0, RecordedData::Keydown(key("KeyA")));
        recorder.push(40.0, RecordedData::Keyup(key("KeyA")));
        recorder.push(50.0, RecordedData::Keydown(key("KeyB")));
        recorder.push(110.0, RecordedData::Keyup(key("KeyB")));
        assert_eq!(recorder.average_key_duration(), 50.0);
    }

    #[test]
    fn trims_key_events_outside_the_timer() {
        let mut recorder = Recorder::default();
        recorder.push(1.0, RecordedData::Keydown(key("KeyA")));
        recorder.push(2.0, RecordedData::Keyup(key("KeyA")));
        recorder.push(3.0, RecordedData::Keydown(key("KeyB")));
        recorder.push(
            4.0,
            RecordedData::Timer(TimerData::Start {
                timer: 0.0,
                date: 0.0,
            }),
        );
        recorder.push(5.0, dummy_input());
        recorder.push(
            6.0,
            RecordedData::Timer(TimerData::End {
                timer: 0.0,
                date: 0.0,
            }),
        );
        recorder.push(7.0, RecordedData::Keyup(key("KeyB")));
        recorder.push(8.0, RecordedData::Keydown(key("KeyC")));
        recorder.push(8.0, dummy_input());
        recorder.push(9.0, RecordedData::Keyup(key("KeyC")));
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
        recorder.push(8.0, RecordedData::Keyup(key("KeyD")));
        assert!(!recorder.reordered());
    }
}
