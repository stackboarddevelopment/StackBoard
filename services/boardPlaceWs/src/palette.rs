use std::collections::HashSet;

pub const DEFAULT_PALETTE_COLORS: [&str; 16] = [
    "#000000",
    "#52525B",
    "#A1A1AA",
    "#FFFFFF",
    "#991B1B",
    "#EF4444",
    "#F97316",
    "#FACC15",
    "#15803D",
    "#22C55E",
    "#06B6D4",
    "#1D4ED8",
    "#3B82F6",
    "#7C3AED",
    "#EC4899",
    "#92400E",
];
pub const MAX_PALETTE_COLORS: usize = 32;
pub const MIN_PALETTE_COLORS: usize = 2;

pub fn default_palette() -> Vec<String> {
    DEFAULT_PALETTE_COLORS
        .iter()
        .map(|&color| color.to_string())
        .collect()
}

pub fn normalize_hex_color(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    let bytes = trimmed.as_bytes();
    if bytes.len() != 7 || bytes[0] != b'#' || !bytes[1..].iter().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    Some(trimmed.to_ascii_uppercase())
}

pub fn parse_palette_slice(raw_colors: &[String]) -> Option<Vec<String>> {
    let mut seen: HashSet<String> = HashSet::with_capacity(raw_colors.len());
    let mut result: Vec<String> = Vec::with_capacity(raw_colors.len());

    for raw in raw_colors {
        let hex = normalize_hex_color(raw)?;
        if seen.insert(hex.clone()) {
            result.push(hex);
        }
    }

    if result.len() < MIN_PALETTE_COLORS || result.len() > MAX_PALETTE_COLORS {
        return None;
    }

    Some(result)
}

pub fn parse_palette_json(raw_json: Option<&str>) -> Vec<String> {
    if let Some(raw) = raw_json {
        let trimmed = raw.trim();
        if !trimmed.is_empty() {
            if let Ok(parsed) = serde_json::from_str::<Vec<String>>(trimmed) {
                if let Some(valid) = parse_palette_slice(&parsed) {
                    return valid;
                }
            }
        }
    }
    default_palette()
}

pub fn build_palette_set(palette: &[String]) -> HashSet<String> {
    palette.iter().cloned().collect()
}

pub fn validate_color_in_palette(raw: &str, allowed: &HashSet<String>) -> Option<String> {
    let hex = normalize_hex_color(raw)?;
    if allowed.contains(&hex) {
        Some(hex)
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_palette_has_16_unique_colors() {
        let palette = default_palette();
        assert_eq!(palette.len(), 16);
        let set = build_palette_set(&palette);
        assert_eq!(set.len(), 16);
        assert_eq!(
            validate_color_in_palette("  #ef4444 ", &set),
            Some("#EF4444".to_string())
        );
        assert_eq!(validate_color_in_palette("#123456", &set), None);
    }

    #[test]
    fn parses_custom_palette_and_rejects_unauthorized_colors() {
        let parsed = parse_palette_json(Some(r##"["#aa11bb", "#AA11BB", "#112233"]"##));
        assert_eq!(parsed, vec!["#AA11BB".to_string(), "#112233".to_string()]);
        let set = build_palette_set(&parsed);
        assert_eq!(
            validate_color_in_palette("#aa11bb", &set),
            Some("#AA11BB".to_string())
        );
        assert_eq!(validate_color_in_palette("#EF4444", &set), None);
        assert_eq!(validate_color_in_palette("not-a-color", &set), None);
    }

    #[test]
    fn invalid_palette_json_falls_back_to_default() {
        let too_short = parse_palette_json(Some(r##"["#000000"]"##));
        assert_eq!(too_short.len(), 16);

        let invalid_hex = parse_palette_json(Some(r##"["#000000", "javascript:alert(1)"]"##));
        assert_eq!(invalid_hex.len(), 16);
    }
}
