use std::io;
use std::process::{Command, ExitStatus};

// There is no editor-ready handshake. After spawn, even an immediate failure
// could be a session crash. Never reopen the document in the hidden WebView.
pub(crate) fn exit_code(result: io::Result<ExitStatus>, report: impl FnOnce(&str)) -> i32 {
    match result {
        Ok(status) if status.success() => 0,
        Ok(status) => {
            report(&format!(
                "The VOO editor stopped unexpectedly ({status}). Check for unsaved work before reopening. If this repeats, start VOO with VOO_LEGACY_EDITOR=1."
            ));
            // Keep portable exit codes and avoid Tauri's reserved restart code.
            status.code().filter(|n| (1..=255).contains(n)).unwrap_or(1)
        }
        Err(error) => {
            report(&format!(
                "VOO could not monitor the editor ({:?}). It may still be running. Check for an open editor and save your work before restarting VOO.",
                error.kind()
            ));
            1
        }
    }
}

#[cfg(target_os = "linux")]
fn helper_status(
    command: &mut Command,
    limit: std::time::Duration,
) -> io::Result<Option<ExitStatus>> {
    use std::time::{Duration, Instant};
    let mut child = command.stdin(std::process::Stdio::null()).spawn()?;
    let deadline = Instant::now() + limit;
    loop {
        if let Some(status) = child.try_wait()? {
            return Ok(Some(status));
        }
        let remaining = deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            child.kill()?;
            child.wait()?;
            return Ok(None);
        }
        std::thread::sleep(remaining.min(Duration::from_millis(50)));
    }
}

#[cfg(target_os = "linux")]
fn zenity_failed(result: io::Result<Option<ExitStatus>>, has_display: bool) -> bool {
    match result {
        // A timed-out dialog may already have been seen. Don't notify twice.
        Ok(None) => false,
        Ok(Some(status)) => match status.code() {
            Some(0 | 5) => false, // OK or Zenity timeout
            // GTK also exits 1 when it cannot open a display. With a display
            // configured, 1 could be a normal dismissal, so don't repeat it.
            Some(1) => !has_display,
            _ => true,
        },
        Err(_) => true,
    }
}

pub(crate) fn report_failure(message: &str) {
    // Run synchronously on the waiter thread so the host exits after dismissal.
    // Keep a diagnostic for terminal launches even without desktop helpers.
    use std::io::Write;
    let _ = writeln!(io::stderr(), "{message}");
    #[cfg(target_os = "linux")]
    {
        use std::time::Duration;
        let has_display = ["DISPLAY", "WAYLAND_DISPLAY", "WAYLAND_SOCKET"]
            .iter()
            .any(|key| std::env::var_os(key).is_some_and(|v| !v.is_empty()));
        let mut dialog = Command::new("zenity");
        dialog.args([
            "--error",
            "--no-markup",
            "--title=VOO Create",
            "--text",
            message,
        ]);
        if zenity_failed(
            helper_status(&mut dialog, Duration::from_secs(30)),
            has_display,
        ) {
            let _ = helper_status(
                Command::new("notify-send").args(["VOO Create", message]),
                Duration::from_secs(5),
            );
        }
    }
    #[cfg(target_os = "macos")]
    let _ = Command::new("/usr/bin/osascript")
        .args([
            "-e",
            "on run argv",
            "-e",
            "display alert \"VOO Create\" message (item 1 of argv) as critical",
            "-e",
            "end run",
            message,
        ])
        .status();
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let Some(root) = std::env::var_os("SystemRoot") else {
            return;
        };
        let powershell =
            std::path::PathBuf::from(root).join(r"System32\WindowsPowerShell\v1.0\powershell.exe");
        let _ = Command::new(powershell)
            .creation_flags(CREATE_NO_WINDOW)
            .env("VOO_EDITOR_ERROR", message)
            .args(["-NoProfile", "-STA", "-Command", concat!(
                "Add-Type -AssemblyName System.Windows.Forms; ",
                "[System.Windows.Forms.MessageBox]::Show($env:VOO_EDITOR_ERROR, 'VOO Create', 'OK', 'Error')"
            )])
            .status();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn status(code: u8) -> ExitStatus {
        #[cfg(unix)]
        {
            use std::os::unix::process::ExitStatusExt;
            ExitStatus::from_raw(i32::from(code) << 8)
        }
        #[cfg(windows)]
        {
            use std::os::windows::process::ExitStatusExt;
            ExitStatus::from_raw(u32::from(code))
        }
    }

    #[test]
    fn clean_close_is_silent() {
        assert_eq!(exit_code(Ok(status(0)), |_| panic!("unexpected dialog")), 0);
    }

    #[test]
    fn panic_is_reported_before_exit() {
        let mut message = String::new();
        assert_eq!(exit_code(Ok(status(101)), |m| message.push_str(m)), 101);
        assert!(message.contains("101"));
        assert!(message.contains("VOO_LEGACY_EDITOR=1"));
    }

    #[test]
    fn wait_error_warns_about_live_editor_without_exposing_details() {
        let mut message = String::new();
        let error = io::Error::other("private.voo");
        assert_eq!(exit_code(Err(error), |m| message.push_str(m)), 1);
        assert!(message.contains("still be running"));
        assert!(!message.contains("private.voo"));
    }

    #[cfg(unix)]
    #[test]
    fn signal_is_a_failure() {
        use std::os::unix::process::ExitStatusExt;
        let mut reported = false;
        assert_eq!(
            exit_code(Ok(ExitStatus::from_raw(15)), |_| reported = true),
            1
        );
        assert!(reported);
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn zenity_failure_is_distinct_from_dismissal() {
        use std::os::unix::process::ExitStatusExt;
        for code in [0, 1, 5] {
            assert!(!zenity_failed(Ok(Some(status(code))), true));
        }
        assert!(zenity_failed(Ok(Some(status(1))), false));
        for code in [2, 255] {
            assert!(zenity_failed(Ok(Some(status(code))), true));
        }
        assert!(zenity_failed(Ok(Some(ExitStatus::from_raw(15))), true));
        assert!(zenity_failed(Err(io::ErrorKind::NotFound.into()), true));
        assert!(!zenity_failed(Ok(None), true));
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn notification_helper_wait_is_bounded() {
        use std::time::Duration;
        let result = helper_status(Command::new("/bin/sleep").arg("60"), Duration::ZERO);
        assert!(result.unwrap().is_none());
    }

    #[cfg(windows)]
    #[test]
    fn child_cannot_request_a_tauri_restart() {
        use std::os::windows::process::ExitStatusExt;
        assert_eq!(
            exit_code(Ok(ExitStatus::from_raw(i32::MAX as u32)), |_| {}),
            1
        );
    }
}
