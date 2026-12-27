use std::path::PathBuf;
#[cfg(not(target_os = "linux"))]
use tauri::Manager;

fn decode_base64(input: &str) -> Result<Vec<u8>, String> {
    let mut out = Vec::with_capacity((input.len() * 3) / 4);
    let mut buf: u32 = 0;
    let mut bits: u8 = 0;

    for b in input.bytes() {
        if b == b'=' || b == b'\r' || b == b'\n' || b == b' ' {
            continue;
        }
        let val: u32 = match b {
            b'A'..=b'Z' => (b - b'A') as u32,
            b'a'..=b'z' => (b - b'a' + 26) as u32,
            b'0'..=b'9' => (b - b'0' + 52) as u32,
            b'+' => 62,
            b'/' => 63,
            _ => return Err("Base64データのデコードに失敗しました。".to_string()),
        };
        buf = (buf << 6) | val;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push(((buf >> bits) & 0xFF) as u8);
        }
    }
    Ok(out)
}

#[cfg(target_os = "linux")]
fn ensure_extension(mut path: PathBuf, ext: &str) -> PathBuf {
    let trimmed = ext.trim_start_matches('.');
    if !trimmed.is_empty() && path.extension().is_none() {
        path.set_extension(trimmed);
    }
    path
}

#[cfg(target_os = "linux")]
fn save_bytes_linux(
    app: &tauri::AppHandle,
    window: &tauri::WebviewWindow,
    default_name: String,
    filter_name: String,
    extension: String,
    bytes: &[u8],
) -> Result<Option<String>, String> {
    use gtk::prelude::*;
    use std::sync::mpsc;

    let (tx, rx) = mpsc::channel::<Result<Option<PathBuf>, String>>();
    let win = window.clone();
    let ext_clean = extension.trim_start_matches('.').to_string();

    app.run_on_main_thread(move || {
        let gtk_parent = win.gtk_window().ok();
        let dialog = gtk::FileChooserNative::new(
            Some("名前を付けて保存"),
            gtk_parent.as_ref(),
            gtk::FileChooserAction::Save,
            Some("保存"),
            Some("キャンセル"),
        );
        dialog.set_do_overwrite_confirmation(true);
        dialog.set_current_name(&default_name);

        if !ext_clean.is_empty() {
            let filter = gtk::FileFilter::new();
            filter.set_name(Some(&format!("{} (*.{})", filter_name, ext_clean)));
            filter.add_pattern(&format!("*.{}", ext_clean));
            dialog.add_filter(filter);

            let all_filter = gtk::FileFilter::new();
            all_filter.set_name(Some("すべてのファイル (*)"));
            all_filter.add_pattern("*");
            dialog.add_filter(all_filter);
        }

        let response = dialog.run();
        let selected = if response == gtk::ResponseType::Accept {
            dialog.filename()
        } else {
            None
        };
        dialog.destroy();
        let _ = tx.send(Ok(selected));
    })
    .map_err(|e| format!("保存ダイアログの起動に失敗しました: {}", e))?;

    let selected = rx
        .recv()
        .map_err(|e| format!("保存ダイアログの応答待機に失敗しました: {}", e))??;

    match selected {
        Some(raw_path) => {
            let final_path = ensure_extension(raw_path, &extension);
            std::fs::write(&final_path, bytes)
                .map_err(|e| format!("ファイルの書き込みに失敗しました: {}", e))?;
            Ok(Some(final_path.to_string_lossy().into_owned()))
        }
        None => Ok(None),
    }
}

#[cfg(not(target_os = "linux"))]
fn save_bytes_fallback(
    app: &tauri::AppHandle,
    default_name: String,
    extension: String,
    bytes: &[u8],
) -> Result<Option<String>, String> {
    let dir = app
        .path()
        .download_dir()
        .or_else(|_| app.path().document_dir())
        .map_err(|e| format!("保存先ディレクトリの解決に失敗しました: {}", e))?;

    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("保存先ディレクトリの作成に失敗しました: {}", e))?;

    let ext_clean = extension.trim_start_matches('.');
    let stem = default_name
        .strip_suffix(&format!(".{}", ext_clean))
        .unwrap_or(&default_name);

    let mut candidate = dir.join(&default_name);
    let mut counter = 1u32;
    while candidate.exists() {
        let next_name = if ext_clean.is_empty() {
            format!("{} ({})", stem, counter)
        } else {
            format!("{} ({}).{}", stem, counter, ext_clean)
        };
        candidate = dir.join(next_name);
        counter += 1;
    }

    std::fs::write(&candidate, bytes)
        .map_err(|e| format!("ファイルの書き込みに失敗しました: {}", e))?;
    Ok(Some(candidate.to_string_lossy().into_owned()))
}

fn dispatch_save_bytes(
    app: &tauri::AppHandle,
    window: &tauri::WebviewWindow,
    default_name: String,
    filter_name: String,
    extension: String,
    bytes: &[u8],
) -> Result<Option<String>, String> {
    #[cfg(target_os = "linux")]
    {
        save_bytes_linux(app, window, default_name, filter_name, extension, bytes)
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = window;
        let _ = filter_name;
        save_bytes_fallback(app, default_name, extension, bytes)
    }
}

/// Tauriデスクトップ環境でテキストファイル（GPX等）をネイティブ保存するコマンド。
#[tauri::command]
async fn save_text_file(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    default_name: String,
    filter_name: String,
    extension: String,
    content: String,
) -> Result<Option<String>, String> {
    dispatch_save_bytes(&app, &window, default_name, filter_name, extension, content.as_bytes())
}

/// Tauriデスクトップ環境でバイナリファイル（ZIPバックアップ等）をネイティブ保存するコマンド。
#[tauri::command]
async fn save_binary_file(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    default_name: String,
    filter_name: String,
    extension: String,
    data_base64: String,
) -> Result<Option<String>, String> {
    let bytes = decode_base64(&data_base64)?;
    dispatch_save_bytes(&app, &window, default_name, filter_name, extension, &bytes)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![save_text_file, save_binary_file])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
