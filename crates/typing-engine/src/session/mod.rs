mod config;
mod drift;
mod editing;
mod types;

pub use config::{
    ConfidenceMode, Config, DeleteOnError, Difficulty, MinBurst, MinThreshold, Mode, RepeatQuotes,
    StopOnError,
};
use drift::DriftTracker;
pub(crate) use types::Retained;
use types::{Checkpoint, ContentState, DeferredInput, Run, RunState};
pub use types::{
    Command, Event, FinishRequest, InsertionLayout, LiveMetrics, Preflight, SessionMetadata,
    SessionPhase, Snapshot, State, Update, WordChange,
};

use crate::{EVENT_LOG_VERSION, Text, wire::TimerData};
use serde_json::Value;

pub struct Session {
    pub pace: crate::pace::Pace,
    pub weak_spot: crate::weak_spot::WeakSpot,
    config: Config,
    words: Vec<Text>,
    run: Run,
    korean: bool,
    defer_automatic: bool,
    generation: u32,
    generator: Option<crate::generation::Generator>,
    all_generated: bool,
    custom_limit: Option<crate::results::Limit>,
    quote: Option<crate::results::QuoteRef>,
    sections: Vec<usize>,
    word_changes: Vec<WordChange>,
    has_tab: bool,
    has_newline: bool,
    defer_finish: bool,
    drift: DriftTracker,
}

impl Session {
    pub fn live_stats(&self, now: f64) -> Result<LiveMetrics, crate::error::EngineError> {
        if !now.is_finite() || now.abs() > 9_007_199_254_740_991.0 {
            return Err("Invalid timestamp".into());
        }
        let chars = self.run.live.chars(true);
        let duration_ms = now - self.run.state.start_time().unwrap_or(now);
        let seconds = duration_ms / 1000.0;
        Ok(LiveMetrics {
            wpm: crate::js_round(crate::stats::wpm(chars.correct_word, seconds)),
            raw: crate::js_round(crate::stats::wpm(
                chars.all_correct + chars.extra + chars.incorrect,
                seconds,
            )),
            acc: if self.run.live.has_input() {
                self.run.live.accuracy()
            } else {
                100.0
            },
            chars,
            seconds: seconds.floor(),
            duration_ms,
            timer_start_ms: self.run.state.start_time(),
            time_limit_seconds: self.time_limit(),
            ms_since_last_input: self.run.live.spacing(),
        })
    }
    pub fn time_limit(&self) -> Option<f64> {
        if self.config.mode == "time" {
            Some(self.config.time)
        } else if self.config.mode == "custom" {
            self.custom_limit
                .as_ref()
                .filter(|limit| limit.mode == "time")
                .map(|limit| limit.value)
        } else {
            None
        }
    }
    pub fn word_burst(&self, index: usize, now: f64) -> Result<f64, crate::error::EngineError> {
        if !now.is_finite()
            || now.abs() > 9_007_199_254_740_991.0
            || index > crate::validation::MAX_WORDS
        {
            return Err("Invalid live word query".into());
        }
        let origin = self.run.state.start_time().unwrap_or_else(|| self.origin());
        Ok(self.run.live.burst(index, origin, now - origin))
    }
    pub fn restart_policy(
        &self,
        options: crate::restart::RestartOptions,
    ) -> crate::restart::RestartDecision {
        let state = crate::restart::RestartState {
            active: self.run.state.active(),
            failed: self.run.state.reason().is_some(),
            repeated: self
                .generator
                .as_ref()
                .is_some_and(|generator| generator.is_repeating()),
            quote_language: self
                .generator
                .as_ref()
                .and_then(|generator| generator.current_quote.as_ref())
                .map(|quote| quote.language.as_str()),
        };
        crate::restart::decide(&self.config, state, self.custom_limit.as_ref(), options)
    }
    pub fn pace_command(
        &mut self,
        command: crate::pace::PaceCommand,
    ) -> Result<crate::pace::PaceUpdate, crate::error::EngineError> {
        self.pace
            .command(command, &self.words, self.config.blind_mode)
            .map_err(Into::into)
    }
    pub(crate) fn into_learning(self) -> Retained {
        let (learner, previous, quote) =
            self.generator
                .map_or((self.weak_spot, vec![], None), |generator| {
                    (
                        generator.weak_spot,
                        generator.previous,
                        generator.current_quote,
                    )
                });
        Retained {
            weak_spot: learner,
            last_pace_wpm: self.pace.last_wpm(),
            previous,
            quote,
            generation: self.generation,
        }
    }
    pub fn new(config: Config, words: Vec<Text>) -> Result<Self, crate::error::EngineError> {
        config.validate().map_err(|message| {
            crate::error::EngineError::new(crate::error::ErrorCode::InvalidConfig, message)
        })?;
        crate::validation::words(&words)?;
        let all_generated = config.all_words_generated_initially();
        let sections = (1..=words.len()).collect();
        let has_tab = words.iter().any(|word| word.0.contains(&9));
        let has_newline = words.iter().any(|word| word.0.contains(&10));
        let korean = words.iter().any(crate::stats::contains_korean);
        let run = Run::new(words.len());
        Ok(Self {
            pace: crate::pace::Pace::default(),
            weak_spot: crate::weak_spot::WeakSpot::default(),
            config,
            words,
            run,
            korean,
            defer_automatic: false,
            generation: 0,
            generator: None,
            all_generated,
            custom_limit: None,
            quote: None,
            sections,
            word_changes: vec![],
            has_tab,
            has_newline,
            defer_finish: false,
            drift: DriftTracker::default(),
        })
    }

    pub fn from_generator(
        mut generator: crate::generation::Generator,
        repeating: bool,
    ) -> Result<Self, crate::error::EngineError> {
        let generated = generator.generate(repeating)?;
        Self::from_generated(generator, generated)
    }
    pub fn from_generated(
        generator: crate::generation::Generator,
        generated: crate::generation::Generated,
    ) -> Result<Self, crate::error::EngineError> {
        let mut session = Self::new(generator.config().clone(), generated.words)?;
        session.generation = generator.prepared_generation;
        session.sections = generated.section_indexes;
        session.has_tab = generated.has_tab;
        session.has_newline = generated.has_newline;
        session.custom_limit = generator.custom_limit();
        session.quote = generator
            .current_quote
            .as_ref()
            .map(|quote| crate::results::QuoteRef {
                id: quote.id,
                group: quote.group,
            });
        session.all_generated = generator.all_generated();
        session.generator = Some(generator);
        session.strip_final_separator();
        session.word_changes.clear();
        Ok(session)
    }
    pub fn metadata(&self) -> SessionMetadata {
        SessionMetadata {
            all_words_generated: self.all_generated,
            has_tab: self.has_tab,
            has_newline: self.has_newline,
        }
    }
    pub fn snapshot(&self) -> Snapshot {
        Snapshot {
            state: self.state(),
            words: self.words.clone(),
            section_indexes: self.sections.clone(),
            all_words_generated: self.all_generated,
            has_tab: self.has_tab,
            has_newline: self.has_newline,
            current_quote: self.quote.clone(),
            finish: self.run.state.pending_finish().cloned(),
        }
    }
    fn strip_final_separator(&mut self) {
        if self.all_generated
            && let Some(word) = self.words.last_mut()
            && word.len() > 1
            && matches!(word.0.last(), Some(32 | 10))
        {
            word.0.pop();
            let index = self.words.len() - 1;
            self.run
                .live
                .recount(index, self.words.get(index), self.korean);
            self.word_changes.push(WordChange {
                index,
                word: self.words[index].clone(),
                section_index: self.sections[index],
            });
        }
    }
    fn refill(&mut self) -> Result<(), crate::error::EngineError> {
        if self.config.mode == "zen" {
            return Ok(());
        }
        let bound = crate::funboxes::to_push(&self.config.funbox)
            .map_or(100, |count| count.saturating_sub(1));
        if self.all_generated || self.words.len().saturating_sub(self.run.index + 1) > bound {
            return Ok(());
        }
        let strip = |word: &Text| {
            let mut word = word.clone();
            if matches!(word.0.last(), Some(32 | 10)) {
                word.0.pop();
            }
            word
        };
        let previous = self.words.last().map(strip);
        let previous2 = self.words.get(self.words.len().wrapping_sub(2)).map(strip);
        let Some(generator) = &mut self.generator else {
            return Ok(());
        };
        let index = self.words.len();
        let next = generator.next(index, bound, previous.as_ref(), previous2.as_ref())?;
        self.has_tab |= next.word.0.contains(&9);
        self.has_newline |= next.word.0.contains(&10);
        if !self.korean && crate::stats::contains_korean(&next.word) {
            self.korean = true;
            self.run.live.recount_all(&self.words, true);
        }
        self.words.push(next.word.clone());
        self.sections.push(next.section_index);
        self.word_changes.push(WordChange {
            index,
            word: next.word,
            section_index: next.section_index,
        });
        self.all_generated = generator.all_generated();
        self.strip_final_separator();
        Ok(())
    }
    pub fn phase(&self) -> SessionPhase {
        match (&self.run.state, &self.run.content_state) {
            (RunState::Ended { .. }, _) => SessionPhase::Ended,
            (RunState::FinishPending { .. }, _) => SessionPhase::FinishPending,
            (_, ContentState::Recovery) => SessionPhase::AwaitingRecovery,
            (_, ContentState::Waiting(_)) => SessionPhase::AwaitingContent,
            (RunState::Running { .. }, ContentState::Available) => SessionPhase::Running,
            (RunState::Ready, ContentState::Available) => SessionPhase::Ready,
        }
    }
    pub fn state(&self) -> State {
        debug_assert!(
            !self.run.state.ended()
                || (!matches!(self.run.content_state, ContentState::Waiting(_))
                    && self.run.deferred_input.is_none())
        );
        State {
            word_index: self.run.index,
            input_value: self.current(),
            active: self.run.state.active(),
            ended: self.run.state.ended(),
            awaiting_recovery: matches!(self.run.content_state, ContentState::Recovery)
                .then_some(true),
            reason: self.run.state.reason().cloned(),
        }
    }
    fn current(&self) -> Text {
        self.run
            .input
            .get(self.run.index)
            .cloned()
            .unwrap_or_default()
    }
    fn target(&self) -> Text {
        self.words.get(self.run.index).cloned().unwrap_or_default()
    }
    fn nospace(&self) -> bool {
        self.config.nospace()
    }
    fn record(&mut self, event: Event) {
        self.run.live.record(&event, &self.words, self.korean);
        self.run.recorder.push(event);
    }
    fn start(&mut self, now: f64, date: f64) {
        if !matches!(self.run.state, RunState::Ready)
            || matches!(self.run.content_state, ContentState::Recovery)
        {
            return;
        }
        self.run.state = RunState::Running { start: now };
        self.drift.reset_run();
        self.pace.start(now);
        self.record(Event::Timer {
            test_ms: now,
            data: TimerData::Start { timer: 0.0, date },
        });
    }
    fn finish(&mut self, now: f64, date: f64, reason: Option<String>) {
        let RunState::Running { start } = self.run.state else {
            return;
        };
        if self.defer_finish {
            self.run.state = RunState::FinishPending {
                start,
                at: now,
                request: FinishRequest { reason },
            };
        } else {
            self.end(now, date, reason);
        }
    }
    fn end(&mut self, now: f64, date: f64, reason: Option<String>) {
        let (RunState::Running { start } | RunState::FinishPending { start, .. }) = self.run.state
        else {
            return;
        };
        self.run.state = RunState::Ended { start, reason };
        self.drift.reset_run();

        self.run.content_state = ContentState::Available;
        self.run.deferred_input = None;
        self.run.automatic.clear();
        self.run.indent_pending = false;
        if let Some(generator) = &mut self.generator {
            generator.reset_requests(self.generation);
        }
        self.record(Event::Timer {
            test_ms: now,
            data: TimerData::End {
                timer: ((now - start) / 1000.0).floor(),
                date,
            },
        });
    }

    pub fn apply(&mut self, command: Command) -> Result<Update, crate::error::EngineError> {
        let now = match &command {
            Command::Insert { now, .. }
            | Command::Delete { now, .. }
            | Command::Start { now, .. }
            | Command::Advance { now, .. }
            | Command::Finish { now, .. }
            | Command::End { now, .. }
            | Command::Abandon { now, .. }
            | Command::Reset { now }
            | Command::Observe { now, .. }
            | Command::Finalize { now }
            | Command::View { now, .. }
            | Command::FlushAutomatic { now, .. }
            | Command::Configure { now, .. }
            | Command::CustomLimit { now, .. }
            | Command::Bailout { now, .. }
            | Command::FailContent { now, .. }
            | Command::SupplyContent { now, .. }
            | Command::AcknowledgeFinish { now, .. } => *now,
        };
        if !now.is_finite() || now.abs() > 9_007_199_254_740_991.0 {
            return Err("Invalid timestamp".into());
        }
        match &command {
            Command::Configure { config, .. } => config.validate().map_err(|message| {
                crate::error::EngineError::new(crate::error::ErrorCode::InvalidConfig, message)
            })?,
            Command::Observe {
                event_type,
                event_data,
                ..
            } => crate::validation::observation(event_type, event_data)?,
            Command::Insert { data, date, .. } => {
                if data.len() > 65536 {
                    return Err("Committed input exceeds bound".into());
                }
                if !date.is_finite() {
                    return Err("Invalid wall-clock date".into());
                }
            }
            Command::Start { date, .. }
            | Command::Advance { date, .. }
            | Command::Finish { date, .. }
            | Command::End { date, .. }
            | Command::Abandon { date, .. }
            | Command::Delete { date, .. }
            | Command::Bailout { date, .. }
            | Command::SupplyContent { date, .. }
            | Command::AcknowledgeFinish { date, .. }
                if !date.is_finite() =>
            {
                return Err("Invalid wall-clock date".into());
            }
            _ => {}
        }
        if matches!(command, Command::Advance { .. })
            && self.run.state.start_time().is_some_and(|start| {
                (now - start) / 1000.0 - f64::from(self.run.ticks) > 1_000_000.0
            })
        {
            return Err("Timer catchup exceeds bounded work".into());
        }
        if matches!(self.run.content_state, ContentState::Recovery)
            && matches!(
                command,
                Command::Start { .. }
                    | Command::Observe { .. }
                    | Command::FlushAutomatic { .. }
                    | Command::Bailout { .. }
                    | Command::Finish { .. }
            )
        {
            return Err(crate::error::EngineError::new(
                crate::error::ErrorCode::SourceUnavailable,
                "Session awaits content recovery",
            ));
        }
        let before = self.run.recorder.events().len();
        let previous_metadata = self.metadata();
        let previous_origin = self.origin();
        let invalidated = matches!(command, Command::Finalize { .. } | Command::Reset { .. });
        self.word_changes.clear();
        self.run.recorder.clear_reordered();
        self.run.visual_input_override = None;
        self.drift.clear_last();
        match command {
            Command::Insert {
                data,
                now,
                date,
                correct_shift_used,
                automatic,
                is_composition_ending,
                layout,
            } => {
                if is_composition_ending == Some(true) {
                    self.run.composing = false;
                }
                let layout = layout.unwrap_or_default();
                if self.preflight(data.clone(), &layout).blocked {
                    return Ok(Update {
                        state: self.state(),
                        input_display_value: self.run.clear_input_display.then(Text::default),
                        metadata: None,
                        events: vec![],
                        generation: self.generation,
                        automatic_pending: !self.run.automatic.is_empty(),
                        words: vec![],
                        log_invalidated: false,
                        visual_input_override: None,
                        content_request: self
                            .generator
                            .as_ref()
                            .and_then(|generator| generator.pending_request())
                            .cloned(),
                        awaiting_content: matches!(
                            self.run.content_state,
                            ContentState::Waiting(_)
                        ),
                        finish: self.run.state.pending_finish().cloned(),
                        slow_timer: self.drift.slow_timer(),
                        drift: None,
                    });
                }
                self.process_input(DeferredInput {
                    units: data.0.into(),
                    now,
                    date,
                    shift: correct_shift_used,
                    automatic: automatic == Some(true),
                    composition: is_composition_ending == Some(true),
                    final_in_batch: layout.final_in_batch != Some(false),
                });
            }
            Command::FailContent { request, .. } => {
                let error = self
                    .generator
                    .as_mut()
                    .ok_or("Session has no generated content")?
                    .fail_source(&request, true)?;
                self.run.content_state = ContentState::Recovery;
                self.run.deferred_input = None;
                self.run.automatic.clear();
                return Err(error);
            }
            Command::SupplyContent {
                now,
                date,
                request,
                source,
            } => {
                self.generator
                    .as_mut()
                    .ok_or("Session has no generated content")?
                    .supply(&request, *source)?;
                if let Err(error) = self.refill() {
                    if self
                        .generator
                        .as_ref()
                        .and_then(|generator| generator.pending_request())
                        .is_none()
                    {
                        return Err(error);
                    }
                } else if matches!(self.run.content_state, ContentState::Waiting(_))
                    && let ContentState::Waiting(checkpoint) =
                        std::mem::take(&mut self.run.content_state)
                {
                    let input_now = checkpoint.now;
                    let input_date = checkpoint.date;
                    self.complete_input(checkpoint, now, date);
                    self.drain_indentation(input_now, input_date);
                    if !self.run.state.ended()
                        && let Some(input) = self.run.deferred_input.take()
                    {
                        self.process_input(input);
                    }
                }
            }
            Command::Delete {
                kind,
                now,
                observed_input,
                sentinel_removed,
                ..
            } => {
                if !["deleteContentBackward", "deleteWordBackward"].contains(&kind.as_str()) {
                    return Err("Invalid deletion kind".into());
                }
                if observed_input.as_ref().is_some_and(|observed| {
                    !self.current().0.starts_with(&observed.0)
                        || (sentinel_removed && !observed.is_empty())
                }) {
                    return Err("Invalid deletion observation".into());
                }
                self.delete(&kind, now, observed_input, sentinel_removed);
            }
            Command::Configure { config, .. } => {
                if let Some(generator) = &mut self.generator {
                    generator.configure((*config).clone())?;
                    self.all_generated = generator.all_generated();
                }
                self.config = *config;
            }
            Command::CustomLimit { mode, value, .. } => {
                if !["word", "time", "section"].contains(&mode.as_str())
                    || !value.is_finite()
                    || value < 0.0
                {
                    return Err("Invalid custom limit".into());
                }
                self.all_generated = mode != "time"
                    && value > 0.0
                    && self
                        .generator
                        .as_ref()
                        .is_none_or(|generator| generator.all_generated());
                self.custom_limit = Some(crate::results::Limit { mode, value });
            }
            Command::Bailout { now, date } => {
                if matches!(self.run.state, RunState::Running { .. }) {
                    self.run.bailed_out = true;
                    self.finish(now, date, None);
                }
            }
            Command::Start { now, date } => self.start(now, date),
            Command::Finish { now, date, reason } => self.finish(now, date, reason),
            Command::AcknowledgeFinish { now, date } => {
                let RunState::FinishPending { request, at, .. } = &self.run.state else {
                    return Err("Invalid completion acknowledgement".into());
                };
                if now < *at {
                    return Err("Invalid completion acknowledgement".into());
                }
                self.end(now, date, request.reason.clone());
            }
            Command::End { now, date } | Command::Abandon { now, date } => {
                self.end(now, date, None)
            }
            Command::Advance { now, date } => self.advance(now, date),
            Command::Reset { .. } => {
                self.run = Run::new(self.words.len());
                self.drift.reset_run();
                self.pace.reset(None);
                self.generation = self.generation.wrapping_add(1);
                if let Some(generator) = &mut self.generator {
                    generator.reset_requests(self.generation);
                }
            }
            Command::Observe {
                now,
                event_type,
                event_data,
            } => self.observe(&event_type, now, event_data)?,
            Command::Finalize { .. } => self.finalize(),
            Command::View {
                earliest_visible_word,
                defer_automatic,
                defer_finish,
                monitor_render_drift,
                ..
            } => {
                self.run.earliest_visible_word = earliest_visible_word.unwrap_or(0);
                if let Some(defer) = defer_automatic {
                    self.defer_automatic = defer;
                }
                if let Some(defer) = defer_finish {
                    self.defer_finish = defer;
                }
                if let Some(monitor) = monitor_render_drift {
                    self.drift.set_monitoring(monitor);
                }
            }
            Command::FlushAutomatic { generation, .. } => {
                if generation == self.generation
                    && !self.run.state.ended()
                    && self.run.state.pending_finish().is_none()
                    && let Some((now, date)) = self.run.automatic.pop_front()
                {
                    self.run.completion_checkpoint = !self.run.composing;
                    self.insert(9, now, date, None, true, false);
                    self.run.completion_checkpoint = true;
                }
            }
        }
        let origin = self.origin();
        let events = self.run.recorder.since(before, origin);
        Ok(Update {
            state: self.state(),
            input_display_value: self.run.clear_input_display.then(Text::default),
            metadata: (self.metadata() != previous_metadata).then(|| self.metadata()),
            events,
            generation: self.generation,
            automatic_pending: !self.run.automatic.is_empty(),
            words: self.word_changes.clone(),
            log_invalidated: invalidated
                || previous_origin != origin
                || self.run.recorder.reordered(),
            visual_input_override: self.run.visual_input_override.clone(),
            content_request: self
                .generator
                .as_ref()
                .and_then(|generator| generator.pending_request())
                .cloned(),
            awaiting_content: matches!(self.run.content_state, ContentState::Waiting(_)),
            finish: self.run.state.pending_finish().cloned(),
            slow_timer: self.drift.slow_timer(),
            drift: self.drift.last_drift(),
        })
    }

    fn origin(&self) -> f64 {
        self.run.recorder.origin()
    }
    pub fn log(&self) -> Value {
        serde_json::to_value(self.to_log()).expect("Serializable log")
    }
    pub fn to_log(&self) -> crate::stats::Log {
        let mode2 = crate::results::mode2(&self.config, self.quote.as_ref());
        let language = if self.config.mode == "quote" {
            crate::quotes::remove_language_size(&self.config.language)
        } else {
            self.config.language.clone()
        };
        crate::stats::Log {
            version: EVENT_LOG_VERSION,
            events: self.run.recorder.log_events(),
            context: crate::stats::Context {
                target_words: self.words.clone(),
                mode: self.config.mode.as_str().into(),
                mode2,
                korean_status: self.korean,
                bailed_out: self.run.bailed_out,
                is_funbox_with_nospace_property_active: Some(self.nospace()),
                punctuation: Some(self.config.punctuation),
                numbers: Some(self.config.numbers),
                funbox: Some(self.config.funbox.clone()),
                difficulty: Some(self.config.difficulty.as_str().into()),
                language: Some(language),
                stop_on_letter: Some(self.config.stop_on_error == StopOnError::Letter),
                custom_text_limit_mode: self.custom_limit.as_ref().map(|l| l.mode.clone()),
                custom_text_limit_value: self.custom_limit.as_ref().map(|l| l.value),
            },
        }
    }
}
