#![cfg_attr(windows, windows_subsystem = "windows")]

use std::env;
use std::path::PathBuf;
use std::process::{Command, Stdio};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

fn main() {
    if let Err(message) = run() {
        show_error(&message);
    }
}

fn run() -> Result<(), String> {
    let executable = env::current_exe().map_err(|error| format!("无法定位启动器：{error}"))?;
    let root = executable
        .parent()
        .ok_or_else(|| "无法定位启动器目录".to_string())?
        .to_path_buf();

    let bundled_node = root.join("runtime").join("node.exe");
    let node = if bundled_node.is_file() {
        bundled_node
    } else {
        PathBuf::from("node")
    };

    let installed_entry = root.join("app").join("src").join("launcher.ts");
    let source_entry = root.join("src").join("launcher.ts");
    let entry = if installed_entry.is_file() {
        installed_entry
    } else if source_entry.is_file() {
        source_entry
    } else {
        return Err(format!(
            "找不到汉化入口：{}",
            installed_entry.display()
        ));
    };

    let mut command = Command::new(&node);
    command
        .arg(&entry)
        .current_dir(&root)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());

    #[cfg(windows)]
    command.creation_flags(CREATE_NO_WINDOW);

    command
        .spawn()
        .map_err(|error| format!("无法启动 Node：{error}"))?;

    Ok(())
}

fn show_error(message: &str) {
    #[cfg(windows)]
    unsafe {
        let text: Vec<u16> = message.encode_utf16().chain(Some(0)).collect();
        let title: Vec<u16> = "GitHub Copilot 中文版"
            .encode_utf16()
            .chain(Some(0))
            .collect();
        MessageBoxW(
            std::ptr::null_mut(),
            text.as_ptr(),
            title.as_ptr(),
            0x0000_0010,
        );
    }

    #[cfg(not(windows))]
    eprintln!("{message}");
}

#[cfg(windows)]
#[link(name = "user32")]
extern "system" {
    fn MessageBoxW(
        hwnd: *mut core::ffi::c_void,
        text: *const u16,
        caption: *const u16,
        u_type: u32,
    ) -> i32;
}