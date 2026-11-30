//! Typed session and historical events shared across runtime, replay, stats and wire bindings.
use crate::{Text, text::js_whitespace};
use serde::{
    Deserialize, Deserializer, Serialize, Serializer, de,
    ser::{SerializeMap, SerializeStruct},
};
use serde_json::Value;
use ts_rs::TS;

#[derive(Clone, Debug, PartialEq, Eq, TS)]
#[ts(rename_all = "camelCase")]
pub struct InsertData {
    pub word_index: usize,
    pub char_index: usize,
    pub input_value: Text,
    pub data: Text,
    pub correct: bool,
    #[ts(optional)]
    pub automatic: Option<bool>,
    #[ts(optional)]
    pub is_composition_ending: Option<bool>,
    #[ts(optional)]
    pub input_stopped: Option<bool>,
    #[ts(optional)]
    pub commits_word: Option<bool>,
    #[ts(optional)]
    pub last_word: Option<bool>,
}

#[derive(Clone, Debug, PartialEq, Eq, TS)]
#[ts(rename_all = "camelCase")]
pub struct DeleteData {
    pub word_index: usize,
    pub char_index: usize,
    pub input_value: Text,
    #[ts(optional)]
    pub automatic: Option<bool>,
    #[ts(optional)]
    pub cleared_next_word: Option<bool>,
}

#[derive(Clone, Debug, PartialEq, Eq, TS)]
#[ts(tag = "inputType")]
pub enum InputData {
    #[ts(rename = "insertText")]
    InsertText {
        #[ts(flatten)]
        data: InsertData,
    },
    #[ts(rename = "insertCompositionText")]
    InsertCompositionText {
        #[ts(flatten)]
        data: InsertData,
    },
    #[ts(rename = "deleteContentBackward")]
    DeleteContentBackward {
        #[ts(flatten)]
        data: DeleteData,
    },
    #[ts(rename = "deleteWordBackward")]
    DeleteWordBackward {
        #[ts(flatten)]
        data: DeleteData,
    },
}

impl InputData {
    pub fn word_index(&self) -> usize {
        match self {
            Self::InsertText { data } | Self::InsertCompositionText { data } => data.word_index,
            Self::DeleteContentBackward { data } | Self::DeleteWordBackward { data } => {
                data.word_index
            }
        }
    }

    pub fn char_index(&self) -> usize {
        match self {
            Self::InsertText { data } | Self::InsertCompositionText { data } => data.char_index,
            Self::DeleteContentBackward { data } | Self::DeleteWordBackward { data } => {
                data.char_index
            }
        }
    }

    pub fn input_value(&self) -> &Text {
        match self {
            Self::InsertText { data } | Self::InsertCompositionText { data } => &data.input_value,
            Self::DeleteContentBackward { data } | Self::DeleteWordBackward { data } => {
                &data.input_value
            }
        }
    }

    pub fn is_insert(&self) -> bool {
        matches!(
            self,
            Self::InsertText { .. } | Self::InsertCompositionText { .. }
        )
    }

    pub fn is_space_insert(&self) -> bool {
        matches!(self, Self::InsertText { data } if data.data.0 == [32])
    }

    pub fn cleared_next_word(&self) -> bool {
        matches!(
            self,
            Self::DeleteContentBackward { data } | Self::DeleteWordBackward { data }
                if data.cleared_next_word == Some(true)
        )
    }

    pub fn effective_input_value(&self) -> Text {
        let mut value = self.input_value().clone();
        if let Self::InsertText { data } = self
            && data.data.0 == [32]
            && data.last_word == Some(true)
            && data.commits_word == Some(true)
            && !data.correct
        {
            while value.0.last().is_some_and(|c| js_whitespace(*c)) {
                value.0.pop();
            }
        }
        value
    }
}

fn opt_flag<S: SerializeMap>(map: &mut S, key: &str, value: Option<bool>) -> Result<(), S::Error> {
    if let Some(v) = value {
        map.serialize_entry(key, &v)?;
    }
    Ok(())
}

impl Serialize for InputData {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut map = serializer.serialize_map(None)?;
        let kind = match self {
            Self::InsertText { .. } => "insertText",
            Self::InsertCompositionText { .. } => "insertCompositionText",
            Self::DeleteContentBackward { .. } => "deleteContentBackward",
            Self::DeleteWordBackward { .. } => "deleteWordBackward",
        };
        map.serialize_entry("inputType", kind)?;
        map.serialize_entry("wordIndex", &self.word_index())?;
        map.serialize_entry("charIndex", &self.char_index())?;
        map.serialize_entry("inputValue", self.input_value())?;
        match self {
            Self::InsertText { data } | Self::InsertCompositionText { data } => {
                map.serialize_entry("data", &data.data)?;
                map.serialize_entry("correct", &data.correct)?;
                opt_flag(&mut map, "automatic", data.automatic)?;
                opt_flag(&mut map, "isCompositionEnding", data.is_composition_ending)?;
                opt_flag(&mut map, "inputStopped", data.input_stopped)?;
                opt_flag(&mut map, "commitsWord", data.commits_word)?;
                opt_flag(&mut map, "lastWord", data.last_word)?;
            }
            Self::DeleteContentBackward { data } | Self::DeleteWordBackward { data } => {
                opt_flag(&mut map, "automatic", data.automatic)?;
                opt_flag(&mut map, "clearedNextWord", data.cleared_next_word)?;
            }
        }
        map.end()
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct KeyData {
    pub code: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub ctrl: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub shift: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub alt: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub meta: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub estimated: Option<bool>,
}

#[derive(Clone, Debug, PartialEq, TS)]
#[ts(tag = "event", rename_all = "camelCase")]
pub enum TimerData {
    Start {
        timer: f64,
        date: f64,
    },
    End {
        timer: f64,
        date: f64,
    },
    #[ts(rename_all = "camelCase")]
    Step {
        timer: f64,
        #[ts(optional)]
        drift: Option<f64>,
        #[ts(optional)]
        slow_timer: Option<bool>,
        #[ts(optional)]
        catchup: Option<bool>,
    },
}

impl Serialize for TimerData {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut map = serializer.serialize_map(None)?;
        match self {
            Self::Start { timer, date } => {
                map.serialize_entry("event", "start")?;
                map.serialize_entry("timer", timer)?;
                map.serialize_entry("date", date)?;
            }
            Self::End { timer, date } => {
                map.serialize_entry("event", "end")?;
                map.serialize_entry("timer", timer)?;
                map.serialize_entry("date", date)?;
            }
            Self::Step {
                timer,
                drift,
                slow_timer,
                catchup,
            } => {
                map.serialize_entry("event", "step")?;
                map.serialize_entry("timer", timer)?;
                if let Some(v) = drift {
                    map.serialize_entry("drift", v)?;
                }
                if let Some(v) = slow_timer {
                    map.serialize_entry("slowTimer", v)?;
                }
                if let Some(v) = catchup {
                    map.serialize_entry("catchup", v)?;
                }
            }
        }
        map.end()
    }
}

#[derive(Clone, Debug, PartialEq, Eq, TS)]
#[ts(
    tag = "event",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum CompositionData {
    Start { word_index: usize },
    Update { word_index: usize, data: Text },
    End { word_index: usize, data: Text },
}

impl CompositionData {
    pub fn word_index(&self) -> usize {
        match self {
            Self::Start { word_index }
            | Self::Update { word_index, .. }
            | Self::End { word_index, .. } => *word_index,
        }
    }

    pub fn set_word_index(&mut self, index: usize) {
        match self {
            Self::Start { word_index }
            | Self::Update { word_index, .. }
            | Self::End { word_index, .. } => *word_index = index,
        }
    }
}

impl Serialize for CompositionData {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut map = serializer.serialize_map(None)?;
        match self {
            Self::Start { word_index } => {
                map.serialize_entry("event", "start")?;
                map.serialize_entry("wordIndex", word_index)?;
            }
            Self::Update { word_index, data } => {
                map.serialize_entry("event", "update")?;
                map.serialize_entry("wordIndex", word_index)?;
                map.serialize_entry("data", data)?;
            }
            Self::End { word_index, data } => {
                map.serialize_entry("event", "end")?;
                map.serialize_entry("wordIndex", word_index)?;
                map.serialize_entry("data", data)?;
            }
        }
        map.end()
    }
}

#[derive(Clone, Debug, PartialEq, TS)]
#[ts(
    tag = "type",
    rename_all = "lowercase",
    rename_all_fields = "camelCase"
)]
pub enum Event {
    Input { test_ms: f64, data: InputData },
    Keydown { test_ms: f64, data: KeyData },
    Keyup { test_ms: f64, data: KeyData },
    Timer { test_ms: f64, data: TimerData },
    Composition { test_ms: f64, data: CompositionData },
}

impl Event {
    pub(crate) fn rank(&self) -> u8 {
        match self {
            Self::Keyup { .. } => 0,
            Self::Keydown { .. } => 1,
            Self::Input { .. } => 2,
            Self::Composition { .. } => 3,
            Self::Timer { .. } => 4,
        }
    }

    pub(crate) fn shifted(&self, origin: f64) -> Self {
        let mut copy = self.clone();
        *copy.test_ms_mut() = crate::round2(copy.test_ms() - origin);
        copy
    }

    pub fn test_ms(&self) -> f64 {
        match self {
            Self::Input { test_ms, .. }
            | Self::Keydown { test_ms, .. }
            | Self::Keyup { test_ms, .. }
            | Self::Timer { test_ms, .. }
            | Self::Composition { test_ms, .. } => *test_ms,
        }
    }

    pub fn test_ms_mut(&mut self) -> &mut f64 {
        match self {
            Self::Input { test_ms, .. }
            | Self::Keydown { test_ms, .. }
            | Self::Keyup { test_ms, .. }
            | Self::Timer { test_ms, .. }
            | Self::Composition { test_ms, .. } => test_ms,
        }
    }

    pub fn word_index(&self) -> Option<usize> {
        match self {
            Self::Input { data, .. } => Some(data.word_index()),
            Self::Composition { data, .. } => Some(data.word_index()),
            Self::Keydown { .. } | Self::Keyup { .. } | Self::Timer { .. } => None,
        }
    }

    pub fn input_data(&self) -> Option<&InputData> {
        match self {
            Self::Input { data, .. } => Some(data),
            _ => None,
        }
    }
}

impl Serialize for Event {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut s = serializer.serialize_struct("Event", 3)?;
        let kind = match self {
            Self::Input { .. } => "input",
            Self::Keydown { .. } => "keydown",
            Self::Keyup { .. } => "keyup",
            Self::Timer { .. } => "timer",
            Self::Composition { .. } => "composition",
        };
        s.serialize_field("type", kind)?;
        s.serialize_field("testMs", &self.test_ms())?;
        match self {
            Self::Input { data, .. } => s.serialize_field("data", data)?,
            Self::Keydown { data, .. } | Self::Keyup { data, .. } => {
                s.serialize_field("data", data)?
            }
            Self::Timer { data, .. } => s.serialize_field("data", data)?,
            Self::Composition { data, .. } => s.serialize_field("data", data)?,
        }
        s.end()
    }
}

const INVALID_EVENT: &str = "Invalid event";

#[inline(never)]
fn parse_text_value(value: &Value) -> Result<Text, &'static str> {
    match value {
        Value::String(s) => Ok(Text::from(s.as_str())),
        Value::Array(items) => {
            let mut units = Vec::with_capacity(items.len());
            for item in items {
                let n = item.as_u64().ok_or(INVALID_EVENT)?;
                let unit = u16::try_from(n).map_err(|_| INVALID_EVENT)?;
                units.push(unit);
            }
            Ok(Text(units))
        }
        _ => Err(INVALID_EVENT),
    }
}

#[inline(never)]
fn opt_bool(obj: &serde_json::Map<String, Value>, key: &str) -> Result<Option<bool>, &'static str> {
    match obj.get(key) {
        None => Ok(None),
        Some(Value::Bool(v)) => Ok(Some(*v)),
        _ => Err(INVALID_EVENT),
    }
}

#[inline(never)]
fn req_usize(obj: &serde_json::Map<String, Value>, key: &str) -> Result<usize, &'static str> {
    let n = obj.get(key).and_then(Value::as_u64).ok_or(INVALID_EVENT)?;
    usize::try_from(n).map_err(|_| INVALID_EVENT)
}

#[inline(never)]
pub(crate) fn parse_key_value(value: &Value) -> Result<KeyData, &'static str> {
    let obj = value.as_object().ok_or(INVALID_EVENT)?;
    let code = obj
        .get("code")
        .and_then(Value::as_str)
        .ok_or(INVALID_EVENT)?
        .to_owned();
    Ok(KeyData {
        code,
        ctrl: opt_bool(obj, "ctrl")?,
        shift: opt_bool(obj, "shift")?,
        alt: opt_bool(obj, "alt")?,
        meta: opt_bool(obj, "meta")?,
        estimated: opt_bool(obj, "estimated")?,
    })
}

#[inline(never)]
pub(crate) fn parse_timer_value(value: &Value) -> Result<TimerData, &'static str> {
    let obj = value.as_object().ok_or(INVALID_EVENT)?;
    let event = obj
        .get("event")
        .and_then(Value::as_str)
        .ok_or(INVALID_EVENT)?;
    let timer = obj
        .get("timer")
        .and_then(Value::as_f64)
        .ok_or(INVALID_EVENT)?;
    match event {
        "start" => Ok(TimerData::Start {
            timer,
            date: obj
                .get("date")
                .and_then(Value::as_f64)
                .ok_or(INVALID_EVENT)?,
        }),
        "end" => Ok(TimerData::End {
            timer,
            date: obj
                .get("date")
                .and_then(Value::as_f64)
                .ok_or(INVALID_EVENT)?,
        }),
        "step" => {
            let drift = match obj.get("drift") {
                None => None,
                Some(v) => Some(v.as_f64().ok_or(INVALID_EVENT)?),
            };
            Ok(TimerData::Step {
                timer,
                drift,
                slow_timer: opt_bool(obj, "slowTimer")?,
                catchup: opt_bool(obj, "catchup")?,
            })
        }
        _ => Err(INVALID_EVENT),
    }
}

#[inline(never)]
pub(crate) fn parse_composition_value(
    value: &Value,
    require_word_index: bool,
) -> Result<CompositionData, &'static str> {
    let obj = value.as_object().ok_or(INVALID_EVENT)?;
    let event = obj
        .get("event")
        .and_then(Value::as_str)
        .ok_or(INVALID_EVENT)?;
    let word_index = if require_word_index {
        req_usize(obj, "wordIndex")?
    } else {
        match obj.get("wordIndex") {
            None => 0,
            Some(v) => {
                let n = v.as_u64().ok_or(INVALID_EVENT)?;
                usize::try_from(n).map_err(|_| INVALID_EVENT)?
            }
        }
    };
    match event {
        "start" => Ok(CompositionData::Start { word_index }),
        "update" => Ok(CompositionData::Update {
            word_index,
            data: parse_text_value(obj.get("data").ok_or(INVALID_EVENT)?)?,
        }),
        "end" => Ok(CompositionData::End {
            word_index,
            data: parse_text_value(obj.get("data").ok_or(INVALID_EVENT)?)?,
        }),
        _ => Err(INVALID_EVENT),
    }
}

#[inline(never)]
fn parse_input_value(value: &Value) -> Result<InputData, &'static str> {
    let obj = value.as_object().ok_or(INVALID_EVENT)?;
    let kind = obj
        .get("inputType")
        .and_then(Value::as_str)
        .ok_or(INVALID_EVENT)?;
    let word_index = req_usize(obj, "wordIndex")?;
    let char_index = req_usize(obj, "charIndex")?;
    let input_value = parse_text_value(obj.get("inputValue").ok_or(INVALID_EVENT)?)?;
    match kind {
        "insertText" | "insertCompositionText" => {
            let insert = InsertData {
                word_index,
                char_index,
                input_value,
                data: parse_text_value(obj.get("data").ok_or(INVALID_EVENT)?)?,
                correct: obj
                    .get("correct")
                    .and_then(Value::as_bool)
                    .ok_or(INVALID_EVENT)?,
                automatic: opt_bool(obj, "automatic")?,
                is_composition_ending: opt_bool(obj, "isCompositionEnding")?,
                input_stopped: opt_bool(obj, "inputStopped")?,
                commits_word: opt_bool(obj, "commitsWord")?,
                last_word: opt_bool(obj, "lastWord")?,
            };
            if kind == "insertText" {
                Ok(InputData::InsertText { data: insert })
            } else {
                Ok(InputData::InsertCompositionText { data: insert })
            }
        }
        "deleteContentBackward" | "deleteWordBackward" => {
            let delete = DeleteData {
                word_index,
                char_index,
                input_value,
                automatic: opt_bool(obj, "automatic")?,
                cleared_next_word: opt_bool(obj, "clearedNextWord")?,
            };
            if kind == "deleteContentBackward" {
                Ok(InputData::DeleteContentBackward { data: delete })
            } else {
                Ok(InputData::DeleteWordBackward { data: delete })
            }
        }
        _ => Err(INVALID_EVENT),
    }
}

#[inline(never)]
fn parse_event(kind: &str, test_ms: f64, raw: &Value) -> Result<Event, &'static str> {
    match kind {
        "input" => Ok(Event::Input {
            test_ms,
            data: parse_input_value(raw)?,
        }),
        "keydown" => Ok(Event::Keydown {
            test_ms,
            data: parse_key_value(raw)?,
        }),
        "keyup" => Ok(Event::Keyup {
            test_ms,
            data: parse_key_value(raw)?,
        }),
        "timer" => Ok(Event::Timer {
            test_ms,
            data: parse_timer_value(raw)?,
        }),
        "composition" => Ok(Event::Composition {
            test_ms,
            data: parse_composition_value(raw, true)?,
        }),
        _ => Err(INVALID_EVENT),
    }
}

impl<'de> Deserialize<'de> for Event {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        #[derive(Deserialize)]
        struct RawEvent {
            #[serde(rename = "type")]
            kind: String,
            #[serde(rename = "testMs")]
            test_ms: f64,
            data: Value,
        }
        let raw = RawEvent::deserialize(deserializer)?;
        parse_event(&raw.kind, raw.test_ms, &raw.data).map_err(de::Error::custom)
    }
}
