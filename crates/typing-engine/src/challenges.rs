//! Challenge requirement checks against a completed result. Catalog data and
//! setup stay with hosts; these rules decide pass/fail and the reasons shown.
use crate::js_round;
use serde::{
    Deserialize, Deserializer, Serialize,
    de::{IgnoredAny, MapAccess, Visitor},
};
use serde_json::{Map, Value};
use std::fmt;
use ts_rs::TS;

#[derive(Clone, Debug, Deserialize, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ChallengeResult {
    pub wpm: f64,
    pub acc: f64,
    pub raw_wpm: f64,
    pub consistency: f64,
    pub afk_duration: f64,
    pub test_duration: f64,
    pub funbox: Vec<String>,
}

#[derive(Clone, Debug, Default, Deserialize, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct MinOrExactRequirement {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub min: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub exact: Option<f64>,
}

#[derive(Clone, Debug, Default, Deserialize, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ExactNumberRequirement {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub exact: Option<f64>,
}

#[derive(Clone, Debug, Default, Deserialize, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct MaxNumberRequirement {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub max: Option<f64>,
}

#[derive(Clone, Debug, Default, Deserialize, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct MinNumberRequirement {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub min: Option<f64>,
}

#[derive(Clone, Debug, Default, Deserialize, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ExactFunboxRequirement {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub exact: Option<Vec<String>>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum RequirementKind {
    Wpm,
    Acc,
    Raw,
    Con,
    Afk,
    Time,
    Funbox,
    Config,
}

const DEFAULT_ORDER: [RequirementKind; 8] = [
    RequirementKind::Wpm,
    RequirementKind::Acc,
    RequirementKind::Raw,
    RequirementKind::Con,
    RequirementKind::Afk,
    RequirementKind::Time,
    RequirementKind::Funbox,
    RequirementKind::Config,
];

#[derive(Clone, Debug, Default, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ChallengeRequirements {
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub wpm: Option<MinOrExactRequirement>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub acc: Option<MinOrExactRequirement>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub raw: Option<ExactNumberRequirement>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub con: Option<ExactNumberRequirement>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub afk: Option<MaxNumberRequirement>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub time: Option<MinNumberRequirement>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub funbox: Option<ExactFunboxRequirement>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional, type = "Record<string, unknown>")]
    pub config: Option<Map<String, Value>>,
    #[serde(skip)]
    #[ts(skip)]
    order: Vec<RequirementKind>,
}

impl<'de> Deserialize<'de> for ChallengeRequirements {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct RequirementsVisitor;

        impl<'de> Visitor<'de> for RequirementsVisitor {
            type Value = ChallengeRequirements;

            fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                f.write_str("challenge requirements object")
            }

            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
                let mut req = ChallengeRequirements::default();
                let mut push_kind = |kind: RequirementKind| {
                    if !req.order.contains(&kind) {
                        req.order.push(kind);
                    }
                };
                while let Some(key) = map.next_key::<String>()? {
                    match key.as_str() {
                        "wpm" => {
                            let val: Option<MinOrExactRequirement> = map.next_value()?;
                            req.wpm = Some(val.ok_or_else(|| {
                                serde::de::Error::custom("Requirement value is undefined")
                            })?);
                            push_kind(RequirementKind::Wpm);
                        }
                        "acc" => {
                            let val: Option<MinOrExactRequirement> = map.next_value()?;
                            req.acc = Some(val.ok_or_else(|| {
                                serde::de::Error::custom("Requirement value is undefined")
                            })?);
                            push_kind(RequirementKind::Acc);
                        }
                        "raw" => {
                            let val: Option<ExactNumberRequirement> = map.next_value()?;
                            req.raw = Some(val.ok_or_else(|| {
                                serde::de::Error::custom("Requirement value is undefined")
                            })?);
                            push_kind(RequirementKind::Raw);
                        }
                        "con" => {
                            let val: Option<ExactNumberRequirement> = map.next_value()?;
                            req.con = Some(val.ok_or_else(|| {
                                serde::de::Error::custom("Requirement value is undefined")
                            })?);
                            push_kind(RequirementKind::Con);
                        }
                        "afk" => {
                            let val: Option<MaxNumberRequirement> = map.next_value()?;
                            req.afk = Some(val.ok_or_else(|| {
                                serde::de::Error::custom("Requirement value is undefined")
                            })?);
                            push_kind(RequirementKind::Afk);
                        }
                        "time" => {
                            let val: Option<MinNumberRequirement> = map.next_value()?;
                            req.time = Some(val.ok_or_else(|| {
                                serde::de::Error::custom("Requirement value is undefined")
                            })?);
                            push_kind(RequirementKind::Time);
                        }
                        "funbox" => {
                            let val: Option<ExactFunboxRequirement> = map.next_value()?;
                            req.funbox = Some(val.ok_or_else(|| {
                                serde::de::Error::custom("Requirement value is undefined")
                            })?);
                            push_kind(RequirementKind::Funbox);
                        }
                        "config" => {
                            let val: Option<Map<String, Value>> = map.next_value()?;
                            req.config = Some(val.ok_or_else(|| {
                                serde::de::Error::custom("Requirement value is undefined")
                            })?);
                            push_kind(RequirementKind::Config);
                        }
                        _ => {
                            let val: Option<IgnoredAny> = map.next_value()?;
                            if val.is_none() {
                                return Err(serde::de::Error::custom(
                                    "Requirement value is undefined",
                                ));
                            }
                        }
                    }
                }
                Ok(req)
            }
        }

        deserializer.deserialize_map(RequirementsVisitor)
    }
}

/// JavaScript Number#toString for the finite magnitudes requirements use.
fn js_number(value: f64) -> String {
    if value.fract() == 0.0 && value.abs() < 1e21 {
        // adding zero turns -0 into 0, which JavaScript prints without a sign
        format!("{:.0}", value + 0.0)
    } else {
        value.to_string()
    }
}
/// JavaScript template-literal rendering of a JSON value.
fn display(value: &Value) -> String {
    match value {
        Value::String(text) => text.clone(),
        Value::Number(number) => number
            .as_f64()
            .map_or_else(|| number.to_string(), js_number),
        Value::Array(items) => items.iter().map(display).collect::<Vec<_>>().join(","),
        Value::Object(_) => "[object Object]".into(),
        other => other.to_string(),
    }
}
/// JavaScript `===` for JSON primitives; containers never compare equal.
fn strict_eq(a: Option<&Value>, b: &Value) -> bool {
    match (a, b) {
        (Some(Value::Number(a)), Value::Number(b)) => a.as_f64() == b.as_f64(),
        (Some(Value::Object(_) | Value::Array(_)), _) | (_, Value::Object(_) | Value::Array(_)) => {
            false
        }
        (Some(a), b) => a == b,
        (None, _) => false,
    }
}

fn check_min_or_exact(
    rounded_or_acc: f64,
    actual: f64,
    label: &str,
    req: &MinOrExactRequirement,
    reasons: &mut Vec<String>,
) {
    if let Some(exact) = req.exact {
        if rounded_or_acc != exact {
            reasons.push(format!("{label} not {}", js_number(exact)));
        }
    } else if let Some(min) = req.min
        && actual < min
    {
        reasons.push(format!("{label} below {}", js_number(min)));
    }
}

fn check_kind(
    result: &ChallengeResult,
    config: &Map<String, Value>,
    requirements: &ChallengeRequirements,
    kind: RequirementKind,
    reasons: &mut Vec<String>,
) -> Result<(), String> {
    let afk = (result.afk_duration / result.test_duration) * 100.0;
    match kind {
        RequirementKind::Wpm => {
            if let Some(req) = &requirements.wpm {
                check_min_or_exact(js_round(result.wpm), result.wpm, "WPM", req, reasons);
            }
        }
        RequirementKind::Acc => {
            if let Some(req) = &requirements.acc {
                check_min_or_exact(result.acc, result.acc, "Accuracy", req, reasons);
            }
        }
        RequirementKind::Afk => {
            if let Some(max) = requirements
                .afk
                .as_ref()
                .and_then(|req| req.max)
                .filter(|&n| n != 0.0)
                && js_round(afk) > max
            {
                reasons.push(format!("AFK percentage above {}", js_number(max)));
            }
        }
        RequirementKind::Time => {
            if let Some(min) = requirements
                .time
                .as_ref()
                .and_then(|req| req.min)
                .filter(|&n| n != 0.0)
                && js_round(result.test_duration) < min
            {
                reasons.push(format!("Test time below {}", js_number(min)));
            }
        }
        RequirementKind::Funbox => {
            if let Some(req) = &requirements.funbox {
                let required = req.exact.as_ref().ok_or("Funbox mode is undefined")?;
                if required.len() != result.funbox.len()
                    || required.iter().any(|name| !result.funbox.contains(name))
                {
                    for name in required {
                        if !result.funbox.contains(name) {
                            reasons.push(format!("{name} funbox not active"));
                        }
                    }
                    for name in &result.funbox {
                        if !required.contains(name) {
                            reasons.push(format!("{name} funbox active"));
                        }
                    }
                }
            }
        }
        RequirementKind::Raw => {
            if let Some(exact) = requirements
                .raw
                .as_ref()
                .and_then(|req| req.exact)
                .filter(|&n| n != 0.0)
                && js_round(result.raw_wpm) != exact
            {
                reasons.push(format!("Raw WPM not {}", js_number(exact)));
            }
        }
        RequirementKind::Con => {
            if let Some(exact) = requirements
                .con
                .as_ref()
                .and_then(|req| req.exact)
                .filter(|&n| n != 0.0)
                && js_round(result.consistency) != exact
            {
                reasons.push(format!("Consistency not {}", js_number(exact)));
            }
        }
        RequirementKind::Config => {
            if let Some(expected_config) = &requirements.config {
                for (key, expected) in expected_config {
                    if !strict_eq(config.get(key), expected) {
                        reasons.push(format!("{key} not set to {}", display(expected)));
                    }
                }
            }
        }
    }
    Ok(())
}

/// Reasons a result fails a challenge, in requirement order; empty when it passes.
pub fn verify(
    result: &ChallengeResult,
    config: &Map<String, Value>,
    requirements: Option<&ChallengeRequirements>,
) -> Result<Vec<String>, String> {
    if (result.afk_duration / result.test_duration) * 100.0 > 10.0 {
        return Ok(vec!["AFK time is greater than 10%".into()]);
    }
    let mut reasons = vec![];
    if let Some(requirements) = requirements {
        let order: &[RequirementKind] = if requirements.order.is_empty() {
            &DEFAULT_ORDER
        } else {
            &requirements.order
        };
        for &kind in order {
            check_kind(result, config, requirements, kind, &mut reasons)?;
        }
    }
    Ok(reasons)
}
