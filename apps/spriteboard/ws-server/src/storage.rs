use flate2::{write::ZlibEncoder, Compression};
use serde::Serialize;
use std::{
    collections::HashSet,
    fs::{self, File, OpenOptions},
    io::{self, Write},
    path::{Path, PathBuf},
};

pub const CHUNK_SIZE: u32 = 64;

#[derive(Clone, Serialize)]
pub struct PixelEventRecord {
    pub x: u32,
    pub y: u32,
    pub color: String,
    pub user_id: u64,
    pub timestamp: u64,
}

#[derive(Serialize)]
struct CanvasStorageMeta<'a> {
    uuid: &'a str,
    width: u32,
    height: u32,
    chunk_size: u32,
    format: &'static str,
}

pub fn parse_hex_rgb(hex: &str) -> Option<[u8; 3]> {
    let clean = hex.trim().strip_prefix('#')?;
    if clean.len() == 6 {
        let r = u8::from_str_radix(&clean[0..2], 16).ok()?;
        let g = u8::from_str_radix(&clean[2..4], 16).ok()?;
        let b = u8::from_str_radix(&clean[4..6], 16).ok()?;
        Some([r, g, b])
    } else if clean.len() == 3 {
        let r = u8::from_str_radix(&clean[0..1], 16).ok()?;
        let g = u8::from_str_radix(&clean[1..2], 16).ok()?;
        let b = u8::from_str_radix(&clean[2..3], 16).ok()?;
        Some([r * 17, g * 17, b * 17])
    } else {
        None
    }
}

pub fn normalize_hex_color(hex: &str) -> Option<String> {
    let [r, g, b] = parse_hex_rgb(hex)?;
    Some(format!("#{:02X}{:02X}{:02X}", r, g, b))
}

fn canvas_root_dir(data_dir: &Path, uuid: &str) -> PathBuf {
    data_dir.join("canvases").join(uuid)
}

fn chunks_dir(data_dir: &Path, uuid: &str) -> PathBuf {
    canvas_root_dir(data_dir, uuid).join("chunks")
}

pub fn load_canvas_buffer(data_dir: &Path, uuid: &str, width: u32, height: u32) -> Vec<u8> {
    let total_bytes = (width as usize) * (height as usize) * 3;
    let mut buffer = vec![255u8; total_bytes];

    let dir = chunks_dir(data_dir, uuid);
    let entries = match fs::read_dir(&dir) {
        Ok(list) => list,
        Err(_) => return buffer,
    };

    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("bin") {
            continue;
        }
        let stem = match path.file_stem().and_then(|s| s.to_str()) {
            Some(s) => s,
            None => continue,
        };
        let Some((cx_str, cy_str)) = stem.split_once('_') else {
            continue;
        };
        let (Ok(cx), Ok(cy)) = (cx_str.parse::<u32>(), cy_str.parse::<u32>()) else {
            continue;
        };

        let start_x = cx.saturating_mul(CHUNK_SIZE);
        let start_y = cy.saturating_mul(CHUNK_SIZE);
        if start_x >= width || start_y >= height {
            continue;
        }

        let chunk_w = CHUNK_SIZE.min(width - start_x) as usize;
        let chunk_h = CHUNK_SIZE.min(height - start_y) as usize;
        let expected_len = chunk_w * chunk_h * 3;

        let Ok(chunk_bytes) = fs::read(&path) else {
            continue;
        };
        if chunk_bytes.len() != expected_len {
            continue;
        }

        let row_bytes = chunk_w * 3;
        for row in 0..chunk_h {
            let src_start = row * row_bytes;
            let dst_y = (start_y as usize) + row;
            let dst_start = (dst_y * (width as usize) + (start_x as usize)) * 3;
            buffer[dst_start..dst_start + row_bytes]
                .copy_from_slice(&chunk_bytes[src_start..src_start + row_bytes]);
        }
    }

    buffer
}

pub fn encode_snapshot_frame(width: u32, height: u32, rgb_buffer: &[u8]) -> io::Result<Vec<u8>> {
    let mut encoder = ZlibEncoder::new(Vec::with_capacity(9 + rgb_buffer.len() / 8), Compression::fast());
    encoder.write_all(rgb_buffer)?;
    let compressed = encoder.finish()?;

    let mut frame = Vec::with_capacity(9 + compressed.len());
    frame.push(0x01u8);
    frame.extend_from_slice(&width.to_le_bytes());
    frame.extend_from_slice(&height.to_le_bytes());
    frame.extend_from_slice(&compressed);
    Ok(frame)
}

pub fn persist_batch(
    data_dir: &Path,
    uuid: &str,
    width: u32,
    height: u32,
    rgb_buffer: &[u8],
    events: &[PixelEventRecord],
) -> io::Result<()> {
    let root = canvas_root_dir(data_dir, uuid);
    let chunk_folder = root.join("chunks");
    fs::create_dir_all(&chunk_folder)?;

    let meta_path = root.join("meta.json");
    if !meta_path.exists() {
        let meta = CanvasStorageMeta {
            uuid,
            width,
            height,
            chunk_size: CHUNK_SIZE,
            format: "rgb24",
        };
        let meta_bytes = serde_json::to_vec_pretty(&meta)
            .map_err(|e| io::Error::new(io::ErrorKind::Other, e))?;
        fs::write(&meta_path, meta_bytes)?;
    }

    let mut dirty_chunks = HashSet::new();
    for ev in events {
        dirty_chunks.insert((ev.x / CHUNK_SIZE, ev.y / CHUNK_SIZE));
    }

    for (cx, cy) in dirty_chunks {
        let start_x = cx * CHUNK_SIZE;
        let start_y = cy * CHUNK_SIZE;
        if start_x >= width || start_y >= height {
            continue;
        }
        let chunk_w = CHUNK_SIZE.min(width - start_x) as usize;
        let chunk_h = CHUNK_SIZE.min(height - start_y) as usize;
        let row_bytes = chunk_w * 3;
        let mut chunk_bytes = Vec::with_capacity(chunk_h * row_bytes);

        for row in 0..chunk_h {
            let src_y = (start_y as usize) + row;
            let src_start = (src_y * (width as usize) + (start_x as usize)) * 3;
            chunk_bytes.extend_from_slice(&rgb_buffer[src_start..src_start + row_bytes]);
        }

        let tmp_path = chunk_folder.join(format!("{}_{}.bin.tmp", cx, cy));
        let final_path = chunk_folder.join(format!("{}_{}.bin", cx, cy));
        {
            let mut file = File::create(&tmp_path)?;
            file.write_all(&chunk_bytes)?;
            file.flush()?;
        }
        fs::rename(&tmp_path, &final_path)?;
    }

    let events_path = root.join("events.jsonl");
    let mut events_file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&events_path)?;

    for ev in events {
        let line = serde_json::to_string(ev)
            .map_err(|e| io::Error::new(io::ErrorKind::Other, e))?;
        writeln!(events_file, "{}", line)?;
    }
    events_file.flush()?;

    Ok(())
}
