//! The classroom server: students on the same network join with a short code, read the lesson and send choice
//! answers. Students may be children, so the rules are enforced here, not in the page:
//! - it listens only on a private, link-local or loopback address, and answers only such peers;
//! - an answer is one of the choices the instructor offered, never free text, and no name is ever asked for;
//! - the instructor gets counts, never who sent what;
//! - everything is in memory and is dropped when the session ends.
//!
//! HTTP is handled here, in a few lines with hard limits, rather than by a general server.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap};
use std::io::{self, Read, Write};
use std::net::{IpAddr, SocketAddr, TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::thread;
use std::time::{Duration, Instant};

/// No 0/O, 1/I/L: the code is read off a screen and typed.
const ALPHABET: &[u8] = b"23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const CODE_LENGTH: usize = 6;
const WRONG_CODES: usize = 10;
const WRONG_CODE_WINDOW: Duration = Duration::from_secs(60);
const MAX_HEAD: usize = 8 * 1024;
const MAX_BODY: usize = 2 * 1024;
const REQUEST_TIME: Duration = Duration::from_secs(5);
const MAX_CONNECTIONS: usize = 128;
const MAX_CONNECTIONS_PER_IP: usize = 8;

#[derive(Clone, Copy)]
pub struct Config {
    pub bind: IpAddr,
    /// 0 picks a free port.
    pub port: u16,
    pub max_students: usize,
    /// Stops one device from filling the room or stuffing a tally.
    pub max_joins_per_ip: usize,
}

/// The built student page. Only these three files are ever served.
#[derive(Clone, Copy)]
pub struct Assets {
    pub index_html: &'static str,
    pub student_js: &'static str,
    pub student_css: &'static str,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct OpenQuestion {
    pub id: String,
    pub open: bool,
    /// Every value a student may send.
    pub choices: Vec<String>,
}

/// What the class follows.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct LiveState {
    pub scene: usize,
    pub step: usize,
    /// Students may explore the tree on their own.
    pub explore: bool,
    pub question: Option<OpenQuestion>,
}

#[derive(Debug, Serialize)]
pub struct Status {
    pub joined: usize,
    pub locked: bool,
    /// question id -> choice -> how many students.
    pub tallies: BTreeMap<String, BTreeMap<String, usize>>,
}

pub fn is_local(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => v4.is_loopback() || v4.is_private() || v4.is_link_local(),
        IpAddr::V6(v6) => match v6.to_ipv4_mapped() {
            Some(v4) => is_local(IpAddr::V4(v4)),
            // ::1, unique local fc00::/7 and link-local fe80::/10.
            None => {
                v6.is_loopback()
                    || (v6.segments()[0] & 0xfe00) == 0xfc00
                    || (v6.segments()[0] & 0xffc0) == 0xfe80
            }
        },
    }
}

struct Room {
    state: LiveState,
    locked: bool,
    /// token -> question id -> the choice sent.
    students: HashMap<String, HashMap<String, String>>,
    joins: HashMap<IpAddr, usize>,
    wrong: HashMap<IpAddr, Vec<Instant>>,
    connections: HashMap<IpAddr, usize>,
    /// question id -> the choices offered, so a tally never counts anything else.
    offered: HashMap<String, Vec<String>>,
}

struct Shared {
    config: Config,
    code: String,
    host: String,
    pack: String,
    assets: Assets,
    ended: AtomicBool,
    room: Mutex<Room>,
}

impl Shared {
    fn room(&self) -> MutexGuard<'_, Room> {
        self.room.lock().unwrap_or_else(|e| e.into_inner())
    }
}

pub struct Classroom {
    shared: Arc<Shared>,
    addr: SocketAddr,
    accepting: Option<thread::JoinHandle<()>>,
}

fn random_bytes<const N: usize>() -> io::Result<[u8; N]> {
    let mut bytes = [0u8; N];
    getrandom::fill(&mut bytes).map_err(|e| io::Error::other(e.to_string()))?;
    Ok(bytes)
}

fn random_code() -> io::Result<String> {
    let mut code = String::new();
    // Rejection sampling keeps every character equally likely.
    let limit = 256 - (256 % ALPHABET.len());
    while code.len() < CODE_LENGTH {
        for b in random_bytes::<16>()? {
            if (b as usize) < limit && code.len() < CODE_LENGTH {
                code.push(ALPHABET[b as usize % ALPHABET.len()] as char);
            }
        }
    }
    Ok(code)
}

fn random_token() -> io::Result<String> {
    Ok(random_bytes::<16>()?
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect())
}

fn offer(offered: &mut HashMap<String, Vec<String>>, state: &LiveState) {
    if let Some(q) = &state.question {
        offered.insert(q.id.clone(), q.choices.clone());
    }
}

impl Classroom {
    /// `pack` is the lesson as the students get it: the caller leaves out teacher notes and model answers.
    pub fn start(
        config: Config,
        pack: String,
        state: LiveState,
        assets: Assets,
    ) -> io::Result<Classroom> {
        if !is_local(config.bind) {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "The classroom only runs on a local network address",
            ));
        }
        let listener = TcpListener::bind((config.bind, config.port))?;
        let addr = listener.local_addr()?;
        let mut offered = HashMap::new();
        offer(&mut offered, &state);
        let shared = Arc::new(Shared {
            config,
            code: random_code()?,
            host: addr.to_string(),
            pack,
            assets,
            ended: AtomicBool::new(false),
            room: Mutex::new(Room {
                state,
                locked: false,
                students: HashMap::new(),
                joins: HashMap::new(),
                wrong: HashMap::new(),
                connections: HashMap::new(),
                offered,
            }),
        });
        let serving = shared.clone();
        let accepting = thread::spawn(move || accept(listener, serving));
        Ok(Classroom {
            shared,
            addr,
            accepting: Some(accepting),
        })
    }

    pub fn addr(&self) -> SocketAddr {
        self.addr
    }

    pub fn code(&self) -> &str {
        &self.shared.code
    }

    pub fn set_state(&self, state: LiveState) {
        let mut room = self.shared.room();
        offer(&mut room.offered, &state);
        room.state = state;
    }

    pub fn set_locked(&self, locked: bool) {
        self.shared.room().locked = locked;
    }

    pub fn status(&self) -> Status {
        let room = self.shared.room();
        let mut tallies: BTreeMap<String, BTreeMap<String, usize>> = BTreeMap::new();
        for answers in room.students.values() {
            for (question, value) in answers {
                if room
                    .offered
                    .get(question)
                    .is_some_and(|c| c.contains(value))
                {
                    *tallies
                        .entry(question.clone())
                        .or_default()
                        .entry(value.clone())
                        .or_default() += 1;
                }
            }
        }
        Status {
            joined: room.students.len(),
            locked: room.locked,
            tallies,
        }
    }

    /// Stops listening and drops every tag and answer.
    pub fn end(mut self) {
        self.stop();
    }

    fn stop(&mut self) {
        let Some(accepting) = self.accepting.take() else {
            return;
        };
        self.shared.ended.store(true, Ordering::SeqCst);
        // Wakes the accept loop so it can see the flag and close the socket.
        let _ = TcpStream::connect_timeout(&self.addr, Duration::from_secs(1));
        let _ = accepting.join();
        let mut room = self.shared.room();
        room.students.clear();
        room.joins.clear();
        room.wrong.clear();
        room.offered.clear();
        room.state.question = None;
    }
}

impl Drop for Classroom {
    fn drop(&mut self) {
        self.stop();
    }
}

fn accept(listener: TcpListener, shared: Arc<Shared>) {
    for stream in listener.incoming() {
        if shared.ended.load(Ordering::SeqCst) {
            break;
        }
        let Ok(stream) = stream else {
            thread::sleep(Duration::from_millis(50));
            continue;
        };
        let Ok(peer) = stream.peer_addr() else {
            continue;
        };
        let ip = peer.ip();
        if !is_local(ip) {
            continue;
        }
        {
            let mut room = shared.room();
            let total: usize = room.connections.values().sum();
            let mine = room.connections.entry(ip).or_default();
            if total >= MAX_CONNECTIONS || *mine >= MAX_CONNECTIONS_PER_IP {
                continue;
            }
            *mine += 1;
        }
        let shared = shared.clone();
        thread::spawn(move || {
            serve(stream, ip, &shared);
            if let Some(n) = shared.room().connections.get_mut(&ip) {
                *n = n.saturating_sub(1);
            }
        });
    }
}

struct Request {
    method: String,
    path: String,
    host: Option<String>,
    token: Option<String>,
    json: bool,
    body: Vec<u8>,
}

/// Reads one request within the size and time limits. `Err` is the status to refuse it with.
fn read_request(stream: &mut TcpStream) -> Result<Request, u16> {
    let deadline = Instant::now() + REQUEST_TIME;
    let mut data = Vec::new();
    let mut chunk = [0u8; 1024];
    let mut read_more = |data: &mut Vec<u8>| -> Result<(), u16> {
        let left = deadline.saturating_duration_since(Instant::now());
        if left.is_zero() || stream.set_read_timeout(Some(left)).is_err() {
            return Err(408);
        }
        match stream.read(&mut chunk) {
            Ok(0) | Err(_) => Err(408),
            Ok(n) => {
                data.extend_from_slice(&chunk[..n]);
                Ok(())
            }
        }
    };
    let end = loop {
        if let Some(i) = data.windows(4).position(|w| w == b"\r\n\r\n") {
            break i;
        }
        if data.len() > MAX_HEAD {
            return Err(431);
        }
        read_more(&mut data)?;
    };
    if end > MAX_HEAD {
        return Err(431);
    }
    let head = std::str::from_utf8(&data[..end])
        .map_err(|_| 400u16)?
        .to_string();
    let mut lines = head.split("\r\n");
    let mut first = lines.next().unwrap_or("").split(' ');
    let (method, path) = (
        first.next().unwrap_or("").to_string(),
        first.next().unwrap_or("").to_string(),
    );
    let (mut host, mut token, mut length, mut is_json) = (None, None, 0usize, false);
    for line in lines {
        let Some((name, value)) = line.split_once(':') else {
            continue;
        };
        let value = value.trim();
        match name.to_ascii_lowercase().as_str() {
            "host" => host = Some(value.to_string()),
            "authorization" => token = value.strip_prefix("Bearer ").map(str::to_string),
            "content-length" => length = value.parse().map_err(|_| 400u16)?,
            "content-type" => is_json = value.starts_with("application/json"),
            "transfer-encoding" => return Err(400),
            _ => {}
        }
    }
    if length > MAX_BODY {
        return Err(413);
    }
    let mut body = data.split_off(end + 4);
    while body.len() < length {
        read_more(&mut body)?;
    }
    body.truncate(length);
    Ok(Request {
        method,
        path,
        host,
        token,
        json: is_json,
        body,
    })
}

struct Response {
    status: u16,
    kind: &'static str,
    body: String,
}

fn reply(status: u16, body: Value) -> Response {
    Response {
        status,
        kind: "application/json",
        body: body.to_string(),
    }
}

fn refuse(status: u16, why: &str) -> Response {
    reply(status, json!({ "error": why }))
}

fn serve(mut stream: TcpStream, ip: IpAddr, shared: &Shared) {
    let response = match read_request(&mut stream) {
        Ok(request) => route(request, ip, shared),
        Err(status) => refuse(status, "Bad request"),
    };
    let head = format!(
        "HTTP/1.1 {} -\r\nContent-Type: {}; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\
         Cache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\n\
         Content-Security-Policy: default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; \
         base-uri 'none'; form-action 'none'; frame-ancestors 'none'\r\n\r\n",
        response.status,
        response.kind,
        response.body.len()
    );
    let _ = stream.set_write_timeout(Some(REQUEST_TIME));
    let _ = stream
        .write_all(head.as_bytes())
        .and_then(|_| stream.write_all(response.body.as_bytes()));
}

fn file(kind: &'static str, body: &str) -> Response {
    Response {
        status: 200,
        kind,
        body: body.to_string(),
    }
}

fn route(request: Request, ip: IpAddr, shared: &Shared) -> Response {
    // A page on the internet that points its own host name at this address (DNS rebinding) is turned away.
    if request.host.as_deref() != Some(shared.host.as_str()) {
        return refuse(403, "Wrong address");
    }
    if shared.ended.load(Ordering::SeqCst) {
        return refuse(410, "The session has ended");
    }
    let body = || -> Option<&[u8]> { request.json.then_some(request.body.as_slice()) };
    match (request.method.as_str(), request.path.as_str()) {
        ("GET", "/") => file("text/html", shared.assets.index_html),
        ("GET", "/student.js") => file("text/javascript", shared.assets.student_js),
        ("GET", "/student.css") => file("text/css", shared.assets.student_css),
        ("POST", "/api/join") => join(body(), ip, shared),
        ("GET", "/api/pack") | ("GET", "/api/state") | ("POST", "/api/answer") => {
            let mut room = shared.room();
            let Some(token) = request
                .token
                .as_deref()
                .filter(|t| room.students.contains_key(*t))
            else {
                return refuse(401, "Join first");
            };
            match request.path.as_str() {
                "/api/pack" => file("application/json", &shared.pack),
                "/api/state" => {
                    let answered = room
                        .state
                        .question
                        .as_ref()
                        .and_then(|q| room.students[token].get(&q.id));
                    let mut state = json!(room.state);
                    state["answered"] = json!(answered);
                    if let Some(question) = state["question"].as_object_mut() {
                        question.remove("choices");
                    }
                    reply(200, state)
                }
                _ => answer(body(), token, &mut room),
            }
        }
        _ => refuse(404, "Not found"),
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Join {
    code: String,
}

fn join(body: Option<&[u8]>, ip: IpAddr, shared: &Shared) -> Response {
    let Some(sent) = body.and_then(|b| serde_json::from_slice::<Join>(b).ok()) else {
        return refuse(400, "Send the code");
    };
    let mut room = shared.room();
    let now = Instant::now();
    let wrong = room.wrong.entry(ip).or_default();
    wrong.retain(|t| now.duration_since(*t) < WRONG_CODE_WINDOW);
    if wrong.len() >= WRONG_CODES {
        return refuse(429, "Too many tries. Wait a minute.");
    }
    if !sent.code.trim().eq_ignore_ascii_case(&shared.code) {
        wrong.push(now);
        return refuse(403, "That code isn't right");
    }
    if room.locked {
        return refuse(423, "The room is locked");
    }
    if room.students.len() >= shared.config.max_students {
        return refuse(503, "The room is full");
    }
    if room.joins.get(&ip).copied().unwrap_or(0) >= shared.config.max_joins_per_ip {
        return refuse(429, "This device has joined too many times");
    }
    let Ok(token) = random_token() else {
        return refuse(500, "Couldn't join");
    };
    *room.joins.entry(ip).or_default() += 1;
    room.students.insert(token.clone(), HashMap::new());
    reply(200, json!({ "token": token }))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Answer {
    question: String,
    value: String,
}

fn answer(body: Option<&[u8]>, token: &str, room: &mut Room) -> Response {
    let Some(sent) = body.and_then(|b| serde_json::from_slice::<Answer>(b).ok()) else {
        return refuse(400, "Send a choice");
    };
    let Some(question) = room
        .state
        .question
        .as_ref()
        .filter(|q| q.open && q.id == sent.question)
    else {
        return refuse(409, "That question isn't open");
    };
    if !question.choices.contains(&sent.value) {
        return refuse(400, "That isn't one of the choices");
    }
    if let Some(answers) = room.students.get_mut(token) {
        answers.insert(sent.question, sent.value);
    }
    reply(200, json!({ "ok": true }))
}
