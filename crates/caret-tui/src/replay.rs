//! Optional recorded replay; core owns every step, cursor and correctness flag.
use crate::Result;
use crate::theme::Palette;
use ratatui::{
    style::{Modifier, Style},
    text::{Line, Span},
};
use serde_json::Value;
use typing_engine::{
    Text,
    replay::{Cursor, Playback, PlaybackSnapshot},
    stats::Log,
};
use unicode_segmentation::UnicodeSegmentation;

pub struct Replay {
    playback: Playback,
    pub frame: PlaybackSnapshot,
}
impl Replay {
    fn check_versions(
        format_version: Option<u64>,
        behavior_version: Option<u64>,
        log_version: Option<u64>,
    ) -> Result<()> {
        if format_version != Some(1)
            || behavior_version != Some(u64::from(typing_engine::BEHAVIOR_VERSION))
            || !log_version
                .is_some_and(|v| (1..=u64::from(typing_engine::EVENT_LOG_VERSION)).contains(&v))
        {
            return Err(
                "Replay needs a compatible engine/log version; stored summary remains available"
                    .into(),
            );
        }
        Ok(())
    }
    pub fn from_result(record: &crate::storage::StoredResult) -> Result<Self> {
        Self::check_versions(
            Some(u64::from(record.format_version)),
            Some(u64::from(record.engine_behavior_version)),
            Some(u64::from(record.event_log_version)),
        )?;
        let Some(log) = &record.replay_log else {
            return Err(
                "Replay unavailable: this result did not record its private input log".into(),
            );
        };
        let playback = Playback::new(log, record.config.mode == typing_engine::Mode::Zen)?;
        let frame = playback.snapshot();
        Ok(Self { playback, frame })
    }
    pub fn new(record: &Value) -> Result<Self> {
        Self::check_versions(
            record["formatVersion"].as_u64(),
            record["engineBehaviorVersion"].as_u64(),
            record["eventLogVersion"].as_u64(),
        )?;
        if record["replayLog"].is_null() {
            return Err(
                "Replay unavailable: this result did not record its private input log".into(),
            );
        }
        let log: Log = serde_json::from_value(record["replayLog"].clone())?;
        let playback = Playback::new(&log, record["config"]["mode"] == "zen")?;
        let frame = playback.snapshot();
        Ok(Self { playback, frame })
    }
    pub fn step(&mut self) {
        let update = self.playback.step();
        for change in update.words {
            self.frame.words[change.index] = change.word;
        }
        self.frame.cursor = update.cursor;
        self.frame.next_index = update.next_index;
        self.frame.next_time = update.next_time;
    }
    pub fn seek(&mut self, cursor: Cursor) {
        self.frame = self.playback.seek(cursor);
    }
    /// Replayed words in web letter colours; the cursor letter is reversed.
    pub fn line(&self, palette: &Palette) -> Line<'static> {
        let cursor = self.frame.cursor;
        let mut spans = vec![];
        for (index, word) in self
            .frame
            .words
            .iter()
            .enumerate()
            .skip(cursor.word_index.max(0) as usize)
            .take(35)
        {
            let units: Vec<_> = word
                .letters
                .iter()
                .flat_map(|l| l.character.0.iter().copied())
                .collect();
            let text = Text(units).display_lossy();
            let mut unit = 0;
            for grapheme in text.graphemes(true) {
                let len = grapheme.encode_utf16().count();
                let letters = &word.letters
                    [unit.min(word.letters.len())..(unit + len).min(word.letters.len())];
                let wrong = letters.iter().any(|l| l.incorrect || l.extra);
                let correct = letters.iter().all(|l| l.correct);
                let mut style = Style::new().fg(if wrong {
                    palette.error
                } else if correct {
                    palette.text
                } else {
                    palette.sub
                });
                if wrong {
                    style = style.add_modifier(Modifier::UNDERLINED);
                }
                if index as i32 == cursor.word_index
                    && unit <= cursor.letter_index
                    && cursor.letter_index < unit + len
                {
                    style = style.add_modifier(Modifier::REVERSED);
                }
                spans.push(Span::styled(
                    grapheme.replace('\t', "→   ").replace('\n', "↵\n"),
                    style,
                ));
                unit += len;
            }
            if word.error {
                spans.push(Span::styled("! ", Style::new().fg(palette.error)));
            }
        }
        Line::from(spans)
    }
}
