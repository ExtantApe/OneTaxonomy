use classroom_server::{is_local, Assets, Classroom, Config, LiveState, OpenQuestion};
use serde_json::{json, Value};
use std::io::{Read, Write};
use std::net::{IpAddr, Ipv4Addr, SocketAddr, TcpStream};
use std::time::Duration;

const ASSETS: Assets = Assets {
    index_html: "<!doctype html>join",
    student_js: "/*js*/",
    student_css: "/*css*/",
};

fn config() -> Config {
    Config {
        bind: IpAddr::V4(Ipv4Addr::LOCALHOST),
        port: 0,
        max_students: 4,
        max_joins_per_ip: 3,
    }
}

fn question(open: bool) -> OpenQuestion {
    OpenQuestion {
        id: "q1".into(),
        open,
        choices: vec!["yes".into(), "no".into(), "cant-tell".into()],
    }
}

fn state(q: Option<OpenQuestion>) -> LiveState {
    LiveState {
        scene: 0,
        step: 0,
        explore: false,
        question: q,
    }
}

fn start(cfg: Config) -> Classroom {
    Classroom::start(
        cfg,
        r#"{"title":"Reptiles"}"#.into(),
        state(Some(question(true))),
        ASSETS,
    )
    .unwrap()
}

fn raw(addr: SocketAddr, request: &str) -> (u16, String, String) {
    let mut s = TcpStream::connect(addr).unwrap();
    s.set_read_timeout(Some(Duration::from_secs(10))).unwrap();
    s.write_all(request.as_bytes()).unwrap();
    let mut out = String::new();
    let _ = s.read_to_string(&mut out);
    let (head, body) = out.split_once("\r\n\r\n").unwrap_or((out.as_str(), ""));
    let status = head
        .split(' ')
        .nth(1)
        .and_then(|c| c.parse().ok())
        .unwrap_or(0);
    (status, head.to_ascii_lowercase(), body.to_string())
}

fn get(c: &Classroom, path: &str, token: Option<&str>) -> (u16, String, String) {
    let auth = token
        .map(|t| format!("Authorization: Bearer {t}\r\n"))
        .unwrap_or_default();
    raw(
        c.addr(),
        &format!("GET {path} HTTP/1.1\r\nHost: {}\r\n{auth}\r\n", c.addr()),
    )
}

fn post(c: &Classroom, path: &str, token: Option<&str>, body: Value) -> (u16, Value) {
    let auth = token
        .map(|t| format!("Authorization: Bearer {t}\r\n"))
        .unwrap_or_default();
    let body = body.to_string();
    let (status, _, out) = raw(c.addr(), &format!("POST {path} HTTP/1.1\r\nHost: {}\r\nContent-Type: application/json\r\n{auth}Content-Length: {}\r\n\r\n{body}", c.addr(), body.len()));
    (status, serde_json::from_str(&out).unwrap_or(Value::Null))
}

fn join(c: &Classroom) -> String {
    let (status, body) = post(c, "/api/join", None, json!({ "code": c.code() }));
    assert_eq!(status, 200, "{body}");
    body["token"].as_str().unwrap().to_string()
}

#[test]
fn only_local_addresses_count_as_local() {
    for ip in [
        "127.0.0.1",
        "10.1.2.3",
        "172.16.0.9",
        "192.168.1.20",
        "169.254.3.3",
        "::1",
        "fd00::1",
        "fe80::1",
        "::ffff:192.168.0.2",
    ] {
        assert!(is_local(ip.parse().unwrap()), "{ip}");
    }
    for ip in [
        "8.8.8.8",
        "172.32.0.1",
        "100.64.0.1",
        "0.0.0.0",
        "::",
        "2001:db8::1",
        "::ffff:8.8.8.8",
    ] {
        assert!(!is_local(ip.parse().unwrap()), "{ip}");
    }
}

#[test]
fn refuses_to_listen_on_a_public_or_wildcard_address() {
    for ip in ["0.0.0.0", "8.8.8.8", "::"] {
        let cfg = Config {
            bind: ip.parse().unwrap(),
            ..config()
        };
        assert!(
            Classroom::start(cfg, "{}".into(), state(None), ASSETS).is_err(),
            "{ip}"
        );
    }
}

#[test]
fn serves_the_student_page_with_strict_headers_and_nothing_else() {
    let c = start(config());
    let (status, head, body) = get(&c, "/", None);
    assert_eq!((status, body.as_str()), (200, "<!doctype html>join"));
    assert!(head.contains("content-security-policy: default-src 'self'"));
    assert!(head.contains("cache-control: no-store"));
    assert!(head.contains("referrer-policy: no-referrer"));
    assert!(!head.contains("set-cookie"));
    assert_eq!(get(&c, "/student.js", None).2, "/*js*/");
    assert_eq!(get(&c, "/student.css", None).2, "/*css*/");
    assert_eq!(get(&c, "/../Cargo.toml", None).0, 404);
}

#[test]
fn refuses_another_host_name() {
    let c = start(config());
    let (status, _, _) = raw(c.addr(), "GET / HTTP/1.1\r\nHost: rebound.example\r\n\r\n");
    assert_eq!(status, 403);
}

#[test]
fn a_student_joins_with_the_code_and_reads_the_lesson() {
    let c = start(config());
    assert_eq!(c.code().len(), 6);
    assert_eq!(get(&c, "/api/pack", None).0, 401);
    assert_eq!(get(&c, "/api/state", Some("nope")).0, 401);
    let token = join(&c);
    assert_eq!(
        get(&c, "/api/pack", Some(&token)).2,
        r#"{"title":"Reptiles"}"#
    );
    let s: Value = serde_json::from_str(&get(&c, "/api/state", Some(&token)).2).unwrap();
    assert_eq!(s["question"]["id"], "q1");
    assert_eq!(s["answered"], Value::Null);
    // A large tree has thousands of choices, and the page builds its own: they are not sent out every second.
    assert_eq!(s["question"]["choices"], Value::Null);
    assert_eq!(c.status().joined, 1);
}

#[test]
fn the_code_is_not_case_sensitive_and_wrong_codes_run_out() {
    let c = start(config());
    assert_eq!(
        post(
            &c,
            "/api/join",
            None,
            json!({ "code": c.code().to_lowercase() })
        )
        .0,
        200
    );
    for _ in 0..10 {
        assert_eq!(
            post(&c, "/api/join", None, json!({ "code": "000000" })).0,
            403
        );
    }
    assert_eq!(
        post(&c, "/api/join", None, json!({ "code": c.code() })).0,
        429
    );
}

#[test]
fn a_locked_room_takes_no_new_students_but_keeps_the_ones_inside() {
    let c = start(config());
    let token = join(&c);
    c.set_locked(true);
    assert_eq!(
        post(&c, "/api/join", None, json!({ "code": c.code() })).0,
        423
    );
    assert_eq!(get(&c, "/api/state", Some(&token)).0, 200);
    assert!(c.status().locked);
}

#[test]
fn one_device_and_one_room_have_limits() {
    let c = start(config());
    for _ in 0..3 {
        join(&c);
    }
    assert_eq!(
        post(&c, "/api/join", None, json!({ "code": c.code() })).0,
        429
    );
    let c = start(Config {
        max_students: 1,
        ..config()
    });
    join(&c);
    assert_eq!(
        post(&c, "/api/join", None, json!({ "code": c.code() })).0,
        503
    );
}

#[test]
fn answers_are_counted_once_per_student_and_only_as_offered_choices() {
    let c = start(config());
    let a = join(&c);
    let b = join(&c);
    assert_eq!(
        post(
            &c,
            "/api/answer",
            Some(&a),
            json!({ "question": "q1", "value": "no" })
        )
        .0,
        200
    );
    assert_eq!(
        post(
            &c,
            "/api/answer",
            Some(&a),
            json!({ "question": "q1", "value": "yes" })
        )
        .0,
        200
    );
    assert_eq!(
        post(
            &c,
            "/api/answer",
            Some(&b),
            json!({ "question": "q1", "value": "yes" })
        )
        .0,
        200
    );
    // No free text, no extra fields, no other question, no missing token.
    assert_eq!(
        post(
            &c,
            "/api/answer",
            Some(&a),
            json!({ "question": "q1", "value": "my name is..." })
        )
        .0,
        400
    );
    assert_eq!(
        post(
            &c,
            "/api/answer",
            Some(&a),
            json!({ "question": "q1", "value": "yes", "name": "x" })
        )
        .0,
        400
    );
    assert_eq!(
        post(
            &c,
            "/api/answer",
            Some(&a),
            json!({ "question": "q2", "value": "yes" })
        )
        .0,
        409
    );
    assert_eq!(
        post(
            &c,
            "/api/answer",
            None,
            json!({ "question": "q1", "value": "yes" })
        )
        .0,
        401
    );
    let tallies = c.status().tallies;
    assert_eq!(tallies["q1"].len(), 1);
    assert_eq!(tallies["q1"]["yes"], 2);
    let s: Value = serde_json::from_str(&get(&c, "/api/state", Some(&a)).2).unwrap();
    assert_eq!(s["answered"], "yes");
}

#[test]
fn a_closed_question_takes_no_answers_and_keeps_its_counts() {
    let c = start(config());
    let a = join(&c);
    post(
        &c,
        "/api/answer",
        Some(&a),
        json!({ "question": "q1", "value": "no" }),
    );
    c.set_state(state(Some(question(false))));
    assert_eq!(
        post(
            &c,
            "/api/answer",
            Some(&a),
            json!({ "question": "q1", "value": "yes" })
        )
        .0,
        409
    );
    c.set_state(state(None));
    assert_eq!(c.status().tallies["q1"]["no"], 1);
}

#[test]
fn oversized_and_stalled_requests_are_dropped() {
    let c = start(config());
    let big = format!(
        "GET / HTTP/1.1\r\nHost: {}\r\nX-Pad: {}\r\n\r\n",
        c.addr(),
        "a".repeat(20_000)
    );
    assert_ne!(raw(c.addr(), &big).0, 200);
    let body = format!("POST /api/join HTTP/1.1\r\nHost: {}\r\nContent-Type: application/json\r\nContent-Length: 999999\r\n\r\n", c.addr());
    assert_eq!(raw(c.addr(), &body).0, 413);
    let started = std::time::Instant::now();
    raw(c.addr(), "GET / HTTP/1.1\r\n");
    assert!(started.elapsed() < Duration::from_secs(8));
}

#[test]
fn ending_the_session_closes_the_door_and_forgets_everyone() {
    let c = start(config());
    join(&c);
    let addr = c.addr();
    c.end();
    std::thread::sleep(Duration::from_millis(100));
    assert!(TcpStream::connect_timeout(&addr, Duration::from_secs(1)).is_err());
}

#[test]
fn each_session_gets_a_new_code_and_new_tags() {
    let (a, b) = (start(config()), start(config()));
    assert_ne!(a.code(), b.code());
    let t = join(&a);
    assert_eq!(get(&b, "/api/state", Some(&t)).0, 401);
}
