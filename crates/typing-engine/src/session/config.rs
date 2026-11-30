use serde::{Deserialize, Deserializer, Serialize, Serializer, de};
use std::fmt;
use ts_rs::TS;

#[inline(never)]
fn deserialize_index<'de, D: Deserializer<'de>>(
    deserializer: D,
    names: &[&'static str],
    invalid: &'static str,
) -> Result<usize, D::Error> {
    struct StrIndex<'a>(&'a [&'static str], &'static str);
    impl<'de> de::Visitor<'de> for StrIndex<'_> {
        type Value = usize;
        fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
            f.write_str("a valid config option")
        }
        fn visit_str<E: de::Error>(self, value: &str) -> Result<usize, E> {
            self.0
                .iter()
                .position(|&name| name == value)
                .ok_or_else(|| de::Error::custom(self.1))
        }
    }
    deserializer.deserialize_str(StrIndex(names, invalid))
}

macro_rules! string_enum {
    (
        $(#[$meta:meta])*
        pub enum $name:ident ($invalid:literal) {
            $($variant:ident => $wire:literal),+ $(,)?
        }
    ) => {
        #[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, TS)]
        $(#[$meta])*
        pub enum $name {
            $($variant),+
        }

        impl $name {
            pub const ALL: &'static [Self] = &[$(Self::$variant),+];
            const NAMES: &'static [&'static str] = &[$($wire),+];

            pub const fn as_str(self) -> &'static str {
                match self {
                    $(Self::$variant => $wire),+
                }
            }

            pub fn parse(value: &str) -> Option<Self> {
                Self::NAMES
                    .iter()
                    .position(|&name| name == value)
                    .map(|idx| Self::ALL[idx])
            }
        }

        impl fmt::Display for $name {
            fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                f.write_str(self.as_str())
            }
        }

        impl PartialEq<&str> for $name {
            fn eq(&self, other: &&str) -> bool {
                self.as_str() == *other
            }
        }

        impl PartialEq<str> for $name {
            fn eq(&self, other: &str) -> bool {
                self.as_str() == other
            }
        }

        impl Serialize for $name {
            fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
                serializer.serialize_str(self.as_str())
            }
        }

        impl<'de> Deserialize<'de> for $name {
            fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
                Ok(Self::ALL[deserialize_index(deserializer, Self::NAMES, $invalid)?])
            }
        }
    };
}

string_enum! {
    #[ts(rename_all = "lowercase")]
    pub enum Mode ("Invalid mode") {
        Time => "time",
        Words => "words",
        Quote => "quote",
        Custom => "custom",
        Zen => "zen",
    }
}

string_enum! {
    #[ts(rename_all = "lowercase")]
    pub enum Difficulty ("Invalid difficulty") {
        Normal => "normal",
        Expert => "expert",
        Master => "master",
    }
}

string_enum! {
    #[ts(rename_all = "lowercase")]
    pub enum StopOnError ("Invalid stopOnError") {
        Off => "off",
        Word => "word",
        Letter => "letter",
    }
}

string_enum! {
    #[ts(rename_all = "snake_case")]
    pub enum DeleteOnError ("Invalid deleteOnError") {
        Off => "off",
        Word => "word",
        Letter => "letter",
        WordHard => "word_hard",
        LetterHard => "letter_hard",
    }
}

impl DeleteOnError {
    pub const fn is_hard(self) -> bool {
        matches!(self, Self::WordHard | Self::LetterHard)
    }

    pub const fn is_word(self) -> bool {
        matches!(self, Self::Word | Self::WordHard)
    }
}

string_enum! {
    #[ts(rename_all = "lowercase")]
    pub enum ConfidenceMode ("Invalid confidenceMode") {
        Off => "off",
        On => "on",
        Max => "max",
    }
}

string_enum! {
    #[ts(rename_all = "lowercase")]
    pub enum MinBurst ("Invalid minBurst") {
        Off => "off",
        Fixed => "fixed",
        Flex => "flex",
    }
}

string_enum! {
    #[ts(rename_all = "lowercase")]
    pub enum MinThreshold ("Invalid threshold") {
        Off => "off",
        Custom => "custom",
    }
}

string_enum! {
    #[ts(rename_all = "lowercase")]
    pub enum RepeatQuotes ("Invalid repeatQuotes") {
        Off => "off",
        Typing => "typing",
    }
}

#[derive(Clone, Debug, Deserialize, Serialize, TS)]
#[serde(default, rename_all = "camelCase")]
pub struct Config {
    pub mode: Mode,
    pub words: u32,
    pub time: f64,
    pub language: String,
    pub difficulty: Difficulty,
    pub strict_space: bool,
    pub stop_on_error: StopOnError,
    pub delete_on_error: DeleteOnError,
    pub quick_end: bool,
    pub repeat_quotes: RepeatQuotes,
    pub result_saving: bool,
    pub repeated_pace: bool,
    pub freedom_mode: bool,
    pub confidence_mode: ConfidenceMode,
    pub blind_mode: bool,
    pub hide_extra_letters: bool,
    pub code_unindent_on_backspace: bool,
    pub funbox: Vec<String>,
    pub show_all_lines: bool,
    pub punctuation: bool,
    pub numbers: bool,
    pub lazy_mode: bool,
    pub british_english: bool,
    pub quote_length: Vec<i32>,
    pub custom_polyglot: Vec<String>,
    pub min_burst: MinBurst,
    pub min_burst_custom_speed: f64,
    pub min_wpm: MinThreshold,
    pub min_wpm_custom_speed: f64,
    pub min_acc: MinThreshold,
    pub min_acc_custom: f64,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            mode: Mode::Time,
            words: 50,
            time: 30.0,
            language: "english".into(),
            difficulty: Difficulty::Normal,
            strict_space: false,
            stop_on_error: StopOnError::Off,
            delete_on_error: DeleteOnError::Off,
            quick_end: false,
            repeat_quotes: RepeatQuotes::Off,
            result_saving: true,
            repeated_pace: true,
            freedom_mode: false,
            confidence_mode: ConfidenceMode::Off,
            blind_mode: false,
            hide_extra_letters: false,
            code_unindent_on_backspace: false,
            funbox: vec![],
            show_all_lines: false,
            punctuation: false,
            numbers: false,
            lazy_mode: false,
            british_english: false,
            quote_length: vec![1],
            custom_polyglot: vec![
                "english".into(),
                "spanish".into(),
                "french".into(),
                "german".into(),
            ],
            min_burst: MinBurst::Off,
            min_burst_custom_speed: 100.0,
            min_wpm: MinThreshold::Off,
            min_wpm_custom_speed: 100.0,
            min_acc: MinThreshold::Off,
            min_acc_custom: 90.0,
        }
    }
}

impl Config {
    pub fn validate(&self) -> Result<(), String> {
        if self.words > crate::validation::MAX_WORDS as u32
            || self
                .quote_length
                .iter()
                .any(|length| ![-3, -2, 0, 1, 2, 3].contains(length))
            || self
                .custom_polyglot
                .iter()
                .any(|language| language.len() > 128)
        {
            return Err("Invalid content selection bound".into());
        }
        if !self.time.is_finite() || self.time < 0.0 {
            return Err("Invalid time limit".into());
        }
        if [
            self.min_burst_custom_speed,
            self.min_wpm_custom_speed,
            self.min_acc_custom,
        ]
        .iter()
        .any(|value| !value.is_finite() || *value < 0.0)
            || self.min_acc_custom > 100.0
        {
            return Err("Invalid minimum threshold".into());
        }
        if self.language.is_empty()
            || self.language.len() > 128
            || !self
                .language
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || c == b'_')
        {
            return Err("Invalid language".into());
        }
        if self.funbox.len() > 64
            || self
                .funbox
                .iter()
                .any(|name| crate::funboxes::get(name).is_none())
        {
            return Err("Invalid funbox list".into());
        }
        if self.quote_length.len() > 64 || self.custom_polyglot.len() > 64 {
            return Err("Content selection exceeds bound".into());
        }
        Ok(())
    }

    pub(super) fn nospace(&self) -> bool {
        crate::funboxes::has_property(&self.funbox, "nospace")
    }

    pub(super) fn all_words_generated_initially(&self) -> bool {
        !matches!(self.mode, Mode::Time | Mode::Zen)
            && !(self.mode == Mode::Words && self.words == 0)
    }

    pub(super) fn expansion(&self, unit: u16, target: Option<u16>) -> Option<&'static str> {
        if unit == 0x2026 && target != Some(unit) {
            Some("...")
        } else if unit == 0x0133
            && crate::text::base_language(&self.language) == "dutch"
            && target != Some(unit)
        {
            Some("ij")
        } else {
            None
        }
    }

    pub(super) fn monitors_drift(&self) -> bool {
        (self.mode == Mode::Time && self.time > 0.0 && self.time < 130.0)
            || (self.mode == Mode::Words && self.words > 0 && self.words < 250)
    }

    pub(super) fn is_code_language(&self) -> bool {
        self.language.starts_with("code")
    }
}

#[cfg(test)]
mod tests {
    use super::{Config, DeleteOnError, Mode};

    #[test]
    fn default_config_is_valid() {
        assert!(Config::default().validate().is_ok());
    }

    #[test]
    fn serde_rejects_invalid_enum_variants() {
        assert!(serde_json::from_str::<Config>(r#"{"mode":"invalid"}"#).is_err());
        assert!(serde_json::from_str::<Config>(r#"{"difficulty":"impossible"}"#).is_err());
        assert!(serde_json::from_str::<Config>(r#"{"deleteOnError":"super_hard"}"#).is_err());
    }

    #[test]
    fn delete_on_error_helpers_match_variants() {
        assert!(!DeleteOnError::Off.is_hard());
        assert!(!DeleteOnError::Word.is_hard());
        assert!(!DeleteOnError::Letter.is_hard());
        assert!(DeleteOnError::WordHard.is_hard());
        assert!(DeleteOnError::LetterHard.is_hard());
        assert!(DeleteOnError::Word.is_word());
        assert!(DeleteOnError::WordHard.is_word());
        assert!(!DeleteOnError::Letter.is_word());
        assert!(!DeleteOnError::LetterHard.is_word());
    }

    #[test]
    fn validate_rejects_invalid_fields() {
        let mut config = Config {
            time: -1.0,
            ..Config::default()
        };
        assert_eq!(config.validate(), Err("Invalid time limit".into()));

        config = Config {
            min_acc_custom: 101.0,
            ..Config::default()
        };
        assert_eq!(config.validate(), Err("Invalid minimum threshold".into()));

        config = Config {
            language: "bad-lang!".into(),
            ..Config::default()
        };
        assert_eq!(config.validate(), Err("Invalid language".into()));

        config = Config {
            funbox: vec!["nonexistent_funbox".into()],
            ..Config::default()
        };
        assert_eq!(config.validate(), Err("Invalid funbox list".into()));

        config = Config {
            quote_length: vec![99],
            ..Config::default()
        };
        assert_eq!(
            config.validate(),
            Err("Invalid content selection bound".into())
        );
    }

    #[test]
    fn helpers_reflect_mode_language_and_expansions() {
        let mut config = Config::default();
        assert!(!config.all_words_generated_initially());
        assert!(config.monitors_drift());
        assert!(!config.is_code_language());
        assert_eq!(config.expansion(0x2026, Some(b'.' as u16)), Some("..."));
        assert_eq!(config.expansion(0x2026, Some(0x2026)), None);
        assert_eq!(config.expansion(0x0133, Some(b'i' as u16)), None);

        config.mode = Mode::Words;
        config.words = 50;
        assert!(config.all_words_generated_initially());
        assert!(config.monitors_drift());

        config.words = 0;
        assert!(!config.all_words_generated_initially());
        assert!(!config.monitors_drift());

        config.language = "dutch_1k".into();
        assert_eq!(config.expansion(0x0133, Some(b'i' as u16)), Some("ij"));
        assert_eq!(config.expansion(0x0133, Some(0x0133)), None);

        config.language = "code_rust".into();
        assert!(config.is_code_language());
    }
}
