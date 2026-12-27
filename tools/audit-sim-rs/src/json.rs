//! Minimal pure-std JSON parser/writer plus JS-compatible value coercions
//! (`String(v || '')`, `parseInt(v, 10)`, `Number(v)`).
//!
//! No third-party crates: the audit simulator must build offline with only a Rust toolchain.

use std::fmt::Write as _;

#[derive(Debug, Clone, PartialEq)]
pub enum Json {
    Null,
    Bool(bool),
    Num(f64),
    Str(String),
    Arr(Vec<Json>),
    Obj(Vec<(String, Json)>),
}

impl Json {
    pub fn get(&self, key: &str) -> Option<&Json> {
        match self {
            Json::Obj(entries) => entries.iter().find(|(k, _)| k == key).map(|(_, v)| v),
            _ => None,
        }
    }

    pub fn as_str(&self) -> Option<&str> {
        match self {
            Json::Str(s) => Some(s),
            _ => None,
        }
    }

    pub fn as_f64(&self) -> Option<f64> {
        match self {
            Json::Num(n) => Some(*n),
            _ => None,
        }
    }

    pub fn as_arr(&self) -> Option<&[Json]> {
        match self {
            Json::Arr(a) => Some(a),
            _ => None,
        }
    }

    pub fn as_obj(&self) -> Option<&[(String, Json)]> {
        match self {
            Json::Obj(o) => Some(o),
            _ => None,
        }
    }

    pub fn is_null(&self) -> bool {
        matches!(self, Json::Null)
    }

    /// JS truthiness for the subset of values present in event rows.
    pub fn truthy(&self) -> bool {
        match self {
            Json::Null => false,
            Json::Bool(b) => *b,
            Json::Num(n) => *n != 0.0 && !n.is_nan(),
            Json::Str(s) => !s.is_empty(),
            Json::Arr(_) | Json::Obj(_) => true,
        }
    }

    /// JS `String(v || '')`.
    pub fn or_empty_string(&self) -> String {
        if self.truthy() {
            self.js_to_string()
        } else {
            String::new()
        }
    }

    /// JS `String(v)`.
    pub fn js_to_string(&self) -> String {
        match self {
            Json::Null => "null".to_string(),
            Json::Bool(b) => if *b { "true" } else { "false" }.to_string(),
            Json::Num(n) => format_js_number(*n),
            Json::Str(s) => s.clone(),
            Json::Arr(items) => items.iter().map(|x| match x {
                Json::Null => String::new(),
                other => other.js_to_string(),
            }).collect::<Vec<_>>().join(","),
            Json::Obj(_) => "[object Object]".to_string(),
        }
    }

    /// JS `String(raw).trim() === ''`.
    pub fn is_blank(&self) -> bool {
        match self {
            Json::Null => true,
            Json::Str(s) => s.trim().is_empty(),
            other => other.js_to_string().trim().is_empty(),
        }
    }

    /// JS `toInt(v, def)`: null/undefined/'' -> def, else parseInt(String(v), 10) or def on NaN.
    pub fn to_int(&self, def: i64) -> i64 {
        match self {
            Json::Null => def,
            Json::Str(s) => js_parse_int(s).unwrap_or(def),
            Json::Num(n) => js_parse_int(&format_js_number(*n)).unwrap_or(def),
            Json::Bool(_) => def,
            _ => def,
        }
    }

    pub fn to_int_opt(&self, def: i64) -> Option<i64> {
        match self {
            Json::Null => Some(def),
            Json::Str(s) => js_parse_int(s),
            Json::Num(n) => js_parse_int(&format_js_number(*n)),
            Json::Bool(_) => None,
            _ => None,
        }
    }

    /// Compact JSON serialization.
    pub fn to_json_string(&self) -> String {
        let mut out = String::new();
        write_json(self, &mut out);
        out
    }
}

pub fn obj(entries: Vec<(&str, Json)>) -> Json {
    Json::Obj(entries.into_iter().map(|(k, v)| (k.to_string(), v)).collect())
}

pub fn arr(items: Vec<Json>) -> Json {
    Json::Arr(items)
}

pub fn num(n: i64) -> Json {
    Json::Num(n as f64)
}

pub fn s(v: &str) -> Json {
    Json::Str(v.to_string())
}

pub fn opt_num(n: Option<i64>) -> Json {
    match n {
        Some(v) => Json::Num(v as f64),
        None => Json::Null,
    }
}

fn write_escaped(out: &mut String, text: &str) {
    out.push('"');
    for ch in text.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            '\u{08}' => out.push_str("\\b"),
            '\u{0c}' => out.push_str("\\f"),
            c if (c as u32) < 0x20 => {
                let _ = write!(out, "\\u{:04x}", c as u32);
            }
            c => out.push(c),
        }
    }
    out.push('"');
}

fn write_json(v: &Json, out: &mut String) {
    match v {
        Json::Null => out.push_str("null"),
        Json::Bool(b) => out.push_str(if *b { "true" } else { "false" }),
        Json::Num(n) => {
            if n.is_finite() && n.fract() == 0.0 && n.abs() < 9.0e15 {
                let _ = write!(out, "{}", *n as i64);
            } else if n.is_finite() {
                let _ = write!(out, "{}", n);
            } else {
                out.push_str("null");
            }
        }
        Json::Str(text) => write_escaped(out, text),
        Json::Arr(items) => {
            out.push('[');
            for (i, item) in items.iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                write_json(item, out);
            }
            out.push(']');
        }
        Json::Obj(entries) => {
            out.push('{');
            for (i, (k, val)) in entries.iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                write_escaped(out, k);
                out.push(':');
                write_json(val, out);
            }
            out.push('}');
        }
    }
}

/// Structural JSON equality: object key order is ignored, numbers compare numerically.
pub fn json_eq(a: &Json, b: &Json) -> bool {
    match (a, b) {
        (Json::Null, Json::Null) => true,
        (Json::Bool(x), Json::Bool(y)) => x == y,
        (Json::Num(x), Json::Num(y)) => x == y,
        (Json::Str(x), Json::Str(y)) => x == y,
        (Json::Arr(x), Json::Arr(y)) => x.len() == y.len() && x.iter().zip(y.iter()).all(|(p, q)| json_eq(p, q)),
        (Json::Obj(x), Json::Obj(y)) => {
            if x.len() != y.len() {
                return false;
            }
            x.iter().all(|(k, v)| y.iter().find(|(k2, _)| k2 == k).map_or(false, |(_, v2)| json_eq(v, v2)))
        }
        _ => false,
    }
}

/// JS `Number(str)`: trimmed empty -> 0, otherwise full numeric literal or None (NaN).
pub fn js_to_number(text: &str) -> Option<f64> {
    let t = text.trim();
    if t.is_empty() {
        return Some(0.0);
    }
    if t == "Infinity" || t == "+Infinity" {
        return Some(f64::INFINITY);
    }
    if t == "-Infinity" {
        return Some(f64::NEG_INFINITY);
    }
    t.parse::<f64>().ok()
}

/// JS `parseInt(text, 10)`: optional leading whitespace, optional sign, decimal digits; stops at first non-digit.
pub fn js_parse_int(text: &str) -> Option<i64> {
    let chars: Vec<char> = text.chars().collect();
    let mut i = 0;
    while i < chars.len() && is_js_ws(chars[i]) {
        i += 1;
    }
    let mut neg = false;
    if i < chars.len() && (chars[i] == '+' || chars[i] == '-') {
        neg = chars[i] == '-';
        i += 1;
    }
    let start = i;
    let mut acc: i64 = 0;
    let mut overflow = false;
    while i < chars.len() && chars[i].is_ascii_digit() {
        let d = (chars[i] as u8 - b'0') as i64;
        match acc.checked_mul(10).and_then(|v| v.checked_add(d)) {
            Some(v) => acc = v,
            None => overflow = true,
        }
        i += 1;
    }
    if i == start {
        return None;
    }
    if overflow {
        // parseInt would return a huge double; callers only use small integers. Saturate.
        return Some(if neg { i64::MIN } else { i64::MAX });
    }
    Some(if neg { -acc } else { acc })
}

fn is_js_ws(c: char) -> bool {
    c.is_whitespace() || c == '\u{feff}'
}

/// JS `String(number)` for the values we emit (integers print without a trailing `.0`).
pub fn format_js_number(n: f64) -> String {
    if n.is_nan() {
        return "NaN".to_string();
    }
    if n.is_infinite() {
        return if n > 0.0 { "Infinity" } else { "-Infinity" }.to_string();
    }
    if n == 0.0 {
        return "0".to_string();
    }
    if n.fract() == 0.0 && n.abs() < 1.0e21 {
        if n.abs() < 9.0e15 {
            return format!("{}", n as i64);
        }
        return format!("{:.0}", n);
    }
    let s = format!("{}", n);
    s
}

// ---- Parser ----

struct Parser<'a> {
    chars: Vec<char>,
    pos: usize,
    _src: &'a str,
}

pub fn parse(input: &str) -> Result<Json, String> {
    let mut p = Parser {
        chars: input.chars().collect(),
        pos: 0,
        _src: input,
    };
    p.skip_ws();
    let v = p.parse_value()?;
    p.skip_ws();
    if p.pos != p.chars.len() {
        return Err(format!("trailing characters at offset {}", p.pos));
    }
    Ok(v)
}

impl<'a> Parser<'a> {
    fn skip_ws(&mut self) {
        while self.pos < self.chars.len() && matches!(self.chars[self.pos], ' ' | '\t' | '\n' | '\r' | '\u{feff}') {
            self.pos += 1;
        }
    }

    fn peek(&self) -> Option<char> {
        self.chars.get(self.pos).copied()
    }

    fn parse_value(&mut self) -> Result<Json, String> {
        self.skip_ws();
        match self.peek() {
            Some('{') => self.parse_object(),
            Some('[') => self.parse_array(),
            Some('"') => Ok(Json::Str(self.parse_string()?)),
            Some('t') => {
                self.expect_word("true")?;
                Ok(Json::Bool(true))
            }
            Some('f') => {
                self.expect_word("false")?;
                Ok(Json::Bool(false))
            }
            Some('n') => {
                self.expect_word("null")?;
                Ok(Json::Null)
            }
            Some(c) if c == '-' || c.is_ascii_digit() => self.parse_number(),
            Some(c) => Err(format!("unexpected character '{}' at offset {}", c, self.pos)),
            None => Err("unexpected end of JSON".to_string()),
        }
    }

    fn expect_word(&mut self, word: &str) -> Result<(), String> {
        for expected in word.chars() {
            if self.peek() != Some(expected) {
                return Err(format!("invalid literal at offset {}", self.pos));
            }
            self.pos += 1;
        }
        Ok(())
    }

    fn parse_object(&mut self) -> Result<Json, String> {
        self.pos += 1; // {
        let mut entries = Vec::new();
        self.skip_ws();
        if self.peek() == Some('}') {
            self.pos += 1;
            return Ok(Json::Obj(entries));
        }
        loop {
            self.skip_ws();
            if self.peek() != Some('"') {
                return Err(format!("expected object key at offset {}", self.pos));
            }
            let key = self.parse_string()?;
            self.skip_ws();
            if self.peek() != Some(':') {
                return Err(format!("expected ':' at offset {}", self.pos));
            }
            self.pos += 1;
            let value = self.parse_value()?;
            entries.push((key, value));
            self.skip_ws();
            match self.peek() {
                Some(',') => {
                    self.pos += 1;
                }
                Some('}') => {
                    self.pos += 1;
                    return Ok(Json::Obj(entries));
                }
                _ => return Err(format!("expected ',' or '}}' at offset {}", self.pos)),
            }
        }
    }

    fn parse_array(&mut self) -> Result<Json, String> {
        self.pos += 1; // [
        let mut items = Vec::new();
        self.skip_ws();
        if self.peek() == Some(']') {
            self.pos += 1;
            return Ok(Json::Arr(items));
        }
        loop {
            let value = self.parse_value()?;
            items.push(value);
            self.skip_ws();
            match self.peek() {
                Some(',') => {
                    self.pos += 1;
                }
                Some(']') => {
                    self.pos += 1;
                    return Ok(Json::Arr(items));
                }
                _ => return Err(format!("expected ',' or ']' at offset {}", self.pos)),
            }
        }
    }

    fn parse_string(&mut self) -> Result<String, String> {
        self.pos += 1; // opening quote
        let mut out = String::new();
        loop {
            let c = match self.peek() {
                Some(c) => c,
                None => return Err("unterminated string".to_string()),
            };
            self.pos += 1;
            match c {
                '"' => return Ok(out),
                '\\' => {
                    let esc = self.peek().ok_or_else(|| "unterminated escape".to_string())?;
                    self.pos += 1;
                    match esc {
                        '"' => out.push('"'),
                        '\\' => out.push('\\'),
                        '/' => out.push('/'),
                        'b' => out.push('\u{08}'),
                        'f' => out.push('\u{0c}'),
                        'n' => out.push('\n'),
                        'r' => out.push('\r'),
                        't' => out.push('\t'),
                        'u' => {
                            let code = self.parse_hex4()?;
                            if (0xD800..=0xDBFF).contains(&code) {
                                // Surrogate pair.
                                if self.peek() == Some('\\') {
                                    self.pos += 1;
                                    if self.peek() == Some('u') {
                                        self.pos += 1;
                                        let low = self.parse_hex4()?;
                                        if (0xDC00..=0xDFFF).contains(&low) {
                                            let combined = 0x10000 + ((code - 0xD800) << 10) + (low - 0xDC00);
                                            out.push(char::from_u32(combined).unwrap_or('\u{FFFD}'));
                                        } else {
                                            out.push('\u{FFFD}');
                                        }
                                    } else {
                                        out.push('\u{FFFD}');
                                    }
                                } else {
                                    out.push('\u{FFFD}');
                                }
                            } else {
                                out.push(char::from_u32(code).unwrap_or('\u{FFFD}'));
                            }
                        }
                        other => return Err(format!("invalid escape '\\{}'", other)),
                    }
                }
                other => out.push(other),
            }
        }
    }

    fn parse_hex4(&mut self) -> Result<u32, String> {
        let mut v = 0u32;
        for _ in 0..4 {
            let c = self.peek().ok_or_else(|| "unterminated \\u escape".to_string())?;
            let d = c.to_digit(16).ok_or_else(|| format!("invalid hex digit '{}'", c))?;
            v = v * 16 + d;
            self.pos += 1;
        }
        Ok(v)
    }

    fn parse_number(&mut self) -> Result<Json, String> {
        let start = self.pos;
        if self.peek() == Some('-') {
            self.pos += 1;
        }
        while let Some(c) = self.peek() {
            if c.is_ascii_digit() || matches!(c, '.' | 'e' | 'E' | '+' | '-') {
                self.pos += 1;
            } else {
                break;
            }
        }
        let text: String = self.chars[start..self.pos].iter().collect();
        text.parse::<f64>()
            .map(Json::Num)
            .map_err(|_| format!("invalid number '{}' at offset {}", text, start))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_and_coerces() {
        let v = parse(r#"{"a":[1,"x",null,true],"b":"\u4f60\u597d\ud83d\ude00"}"#).unwrap();
        assert_eq!(v.get("b").unwrap().as_str().unwrap(), "你好😀");
        let a = v.get("a").unwrap().as_arr().unwrap();
        assert_eq!(a[0].to_int(9), 1);
        assert_eq!(a[2].to_int(9), 9);
        assert!(a[2].is_blank());
        assert_eq!(Json::Str(" 12abc".into()).to_int(0), 12);
        assert_eq!(Json::Str("abc".into()).to_int(7), 7);
        assert_eq!(Json::Num(0.0).or_empty_string(), "");
        assert_eq!(Json::Num(5.0).or_empty_string(), "5");
        assert_eq!(js_to_number(" 12 "), Some(12.0));
        assert_eq!(js_to_number(""), Some(0.0));
        assert_eq!(js_to_number("12x"), None);
    }

    #[test]
    fn roundtrips_writer() {
        let v = obj(vec![("k", arr(vec![num(1), s("a\"b\n"), Json::Null]))]);
        let text = v.to_json_string();
        assert_eq!(text, r#"{"k":[1,"a\"b\n",null]}"#);
        assert!(json_eq(&v, &parse(&text).unwrap()));
    }
}
