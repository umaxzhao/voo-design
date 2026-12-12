//! Private transport to the already supervised CLI bridge. The pipe belongs to
//! this child, never to whichever process happens to own a loopback port.
use serde::Serialize;
use std::io::{BufRead, BufReader, Read, Write};
use std::process::{ChildStdin, ChildStdout};
use std::sync::{mpsc, Mutex};
use tauri::{ipc::Channel, State, WebviewWindow};

const DISCONNECTED: &str = "cli.bridgeDisconnected";
const MAX_FRAME: usize = 16 * 1024 * 1024;

#[derive(Default)]
pub struct CliPipe(Mutex<Connection>);

#[derive(Default)]
struct Connection {
    sender: Option<mpsc::SyncSender<String>>,
    channel: Option<Channel<PipePacket>>,
    generation: u32,
    next_index: u32,
}

/// One WebView callback payload. Tauri may deliver large payloads out of
/// order, so the renderer drains by `index`, and `end` closes the pipe.
#[derive(Serialize)]
pub struct PipePacket {
    index: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    message: Option<String>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    end: bool,
}

fn authorize(window: &WebviewWindow) -> Result<(), &'static str> {
    let url = window.url().map_err(|_| "cli.unauthorizedSender")?;
    let local = matches!(
        (url.scheme(), url.host_str(), url.port()),
        ("tauri", Some("localhost"), None) | ("http" | "https", Some("tauri.localhost"), None)
    );
    let dev =
        cfg!(debug_assertions) && url.origin().ascii_serialization() == "http://localhost:5173";
    if window.label() == "main" && (local || dev) {
        Ok(())
    } else {
        Err("cli.unauthorizedSender")
    }
}

#[tauri::command]
pub async fn cli_pipe_open(
    window: WebviewWindow,
    state: State<'_, CliPipe>,
    channel: Channel<PipePacket>,
) -> Result<u32, &'static str> {
    authorize(&window)?;
    let mut pipe = state.0.lock().map_err(|_| DISCONNECTED)?;
    let generation = pipe.generation.wrapping_add(1);
    pipe.sender
        .as_ref()
        .ok_or(DISCONNECTED)?
        .try_send(format!("{generation} open"))
        .map_err(|_| DISCONNECTED)?;
    pipe.generation = generation;
    pipe.next_index = 0;
    pipe.channel = Some(channel);
    Ok(pipe.generation)
}

#[tauri::command]
pub async fn cli_pipe_send(
    window: WebviewWindow,
    state: State<'_, CliPipe>,
    generation: u32,
    frame: String,
) -> Result<(), &'static str> {
    authorize(&window)?;
    if !frame.starts_with('{') || frame.len() > MAX_FRAME || frame.contains(['\n', '\r']) {
        return Err("cli.invalidRequest");
    }
    let pipe = state.0.lock().map_err(|_| DISCONNECTED)?;
    if pipe.generation != generation || pipe.channel.is_none() {
        return Err(DISCONNECTED);
    }
    pipe.sender
        .as_ref()
        .ok_or(DISCONNECTED)?
        .try_send(format!("{generation} {frame}"))
        .map_err(|_| DISCONNECTED)
}

impl CliPipe {
    /// Serves one bridge child until it exits. Returns false when the child did
    /// not speak the pipe protocol, so the supervisor can reap it instead of
    /// waiting on a bridge that will never connect.
    pub fn serve(&self, mut input: ChildStdin, output: ChildStdout) -> bool {
        let mut reader = BufReader::new(output);
        let mut line = String::new();
        if reader.by_ref().take(64).read_line(&mut line).is_err()
            || line.trim_end() != "voo-cli-pipe-v1"
        {
            return false;
        }
        let (sender, receiver) = mpsc::sync_channel::<String>(16);
        std::thread::spawn(move || {
            for frame in receiver {
                if writeln!(input, "{frame}").is_err() {
                    break;
                }
            }
        });
        if let Ok(mut pipe) = self.0.lock() {
            pipe.sender = Some(sender);
        }
        loop {
            line.clear();
            if !matches!(reader.by_ref().take(MAX_FRAME as u64 + 1).read_line(&mut line), Ok(n) if n > 0 && n <= MAX_FRAME)
            {
                break;
            }
            let Some((id, frame)) = line.split_once(' ') else {
                break;
            };
            let Ok(generation) = id.parse::<u32>() else {
                break;
            };
            let (channel, index) = {
                let Ok(pipe) = self.0.lock() else { break };
                if pipe.generation != generation {
                    continue;
                }
                let Some(channel) = pipe.channel.clone() else {
                    continue;
                };
                (channel, pipe.next_index)
            };
            if channel
                .send(PipePacket {
                    index,
                    message: Some(frame.trim_end().to_owned()),
                    end: false,
                })
                .is_err()
            {
                break;
            }
            if let Ok(mut pipe) = self.0.lock() {
                if pipe.generation == generation && pipe.next_index == index {
                    pipe.next_index = index.wrapping_add(1);
                }
            }
        }
        if let Ok(mut pipe) = self.0.lock() {
            if let Some(channel) = pipe.channel.take() {
                let _ = channel.send(PipePacket {
                    index: pipe.next_index,
                    message: None,
                    end: true,
                });
            }
            pipe.sender = None;
        }
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::{Command, Stdio};
    use std::sync::Arc;
    use std::time::{Duration, Instant};
    use tauri::ipc::InvokeResponseBody;

    /// A protocol peer over the child's real stdin/stdout: greets, then echoes
    /// every line back with the same generation prefix.
    const PEER: &str = r#"
const rl = require('node:readline').createInterface({ input: process.stdin });
process.stdout.write('voo-cli-pipe-v1\n');
rl.on('line', line => { process.stdout.write(line + '\n'); });
"#;

    fn wait_for<T>(mut read: impl FnMut() -> Option<T>) -> Option<T> {
        let deadline = Instant::now() + Duration::from_secs(10);
        while Instant::now() < deadline {
            if let Some(value) = read() {
                return Some(value);
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        None
    }

    fn peer(script: &str) -> Option<std::process::Child> {
        Command::new("node")
            .arg("-e")
            .arg(script)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .ok()
    }

    #[test]
    fn serves_indexed_frames_over_real_anonymous_pipes_and_ends_on_disconnect() {
        let Some(mut child) = peer(PEER) else {
            eprintln!("skipping pipe test: node is not available");
            return;
        };
        let seen = Arc::new(Mutex::new(Vec::<String>::new()));
        let sink = seen.clone();
        let channel = Channel::<PipePacket>::new(move |body| {
            let json = match body {
                InvokeResponseBody::Json(json) => json,
                InvokeResponseBody::Raw(bytes) => String::from_utf8_lossy(&bytes).into_owned(),
            };
            sink.lock().unwrap().push(json);
            Ok(())
        });
        let pipe = Arc::new(CliPipe::default());
        {
            let mut connection = pipe.0.lock().unwrap();
            connection.generation = 7;
            connection.channel = Some(channel);
        }
        let input = child.stdin.take().unwrap();
        let output = child.stdout.take().unwrap();
        let serving = pipe.clone();
        let join = std::thread::spawn(move || serving.serve(input, output));

        let sender = wait_for(|| pipe.0.lock().unwrap().sender.clone()).expect("pipe handshake");
        sender.send(r#"7 {"type":"invoke","id":"1"}"#.into()).unwrap();
        sender.send(r#"6 {"type":"invoke","id":"stale"}"#.into()).unwrap();
        sender.send(r#"7 {"type":"invoke","id":"2"}"#.into()).unwrap();
        let two = wait_for(|| {
            let frames = seen.lock().unwrap();
            (frames.len() >= 2).then(|| frames.clone())
        })
        .expect("two frames over the pipe");
        let packet = |raw: &str| serde_json::from_str::<serde_json::Value>(raw).unwrap();
        let message = |value: &serde_json::Value| {
            serde_json::from_str::<serde_json::Value>(value["message"].as_str().unwrap()).unwrap()
        };
        assert_eq!(packet(&two[0])["index"], 0);
        assert_eq!(message(&packet(&two[0]))["id"], "1");
        assert_eq!(packet(&two[1])["index"], 1);
        assert_eq!(message(&packet(&two[1]))["id"], "2");
        assert!(!two.iter().any(|raw| raw.contains("stale")), "{two:?}");

        // Closing the host side drops the writer and the child's stdin, so the
        // peer exits and serve() emits one final end packet.
        drop(sender);
        pipe.0.lock().unwrap().sender = None;
        join.join().unwrap();
        let _ = child.wait();
        let all = seen.lock().unwrap().clone();
        assert_eq!(all.len(), 3, "{all:?}");
        let end = serde_json::from_str::<serde_json::Value>(&all[2]).unwrap();
        assert_eq!(end["end"], true);
        assert_eq!(end["index"], 2);
        assert!(end["message"].is_null());
        let connection = pipe.0.lock().unwrap();
        assert!(connection.sender.is_none());
        assert!(connection.channel.is_none());
    }

    #[test]
    fn rejects_a_peer_without_the_protocol_handshake() {
        let Some(mut child) = peer("process.stdout.write('not-the-bridge\\n');") else {
            eprintln!("skipping pipe test: node is not available");
            return;
        };
        let pipe = Arc::new(CliPipe::default());
        let input = child.stdin.take().unwrap();
        let output = child.stdout.take().unwrap();
        assert!(!pipe.serve(input, output));
        let _ = child.wait();
        assert!(pipe.0.lock().unwrap().sender.is_none());
    }
}
