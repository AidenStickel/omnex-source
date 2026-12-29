//! Tests for the live link (moved out of link.rs to keep it under the N200 size limit).
use super::*;

#[test]
fn only_private_networks_may_connect() {
    for ok in ["100.101.102.103", "100.64.0.1", "192.168.1.20", "10.0.0.5", "172.20.1.1", "127.0.0.1", "169.254.3.4", "::1", "fd7a:115c:a1e0::1", "fe80::1", "::ffff:192.168.1.2"] {
        assert!(allowed_peer(ok.parse().unwrap()), "{ok}");
    }
    for bad in ["8.8.8.8", "100.128.0.1", "100.63.255.255", "172.32.0.1", "2001:4860:4860::8888", "::ffff:8.8.8.8", "203.0.113.9"] {
        assert!(!allowed_peer(bad.parse().unwrap()), "{bad}");
    }
}

#[test]
fn bearer_tokens_are_parsed_strictly() {
    let mut h = HeaderMap::new();
    assert!(bearer(&h).is_none());
    h.insert("authorization", "Basic abc".parse().unwrap());
    assert!(bearer(&h).is_none());
    h.insert("authorization", "Bearer   ".parse().unwrap());
    assert!(bearer(&h).is_none());
    h.insert("authorization", "Bearer eyJ.abc.def".parse().unwrap());
    assert_eq!(bearer(&h).as_deref(), Some("eyJ.abc.def"));
}

#[tokio::test]
async fn serves_https_with_the_generated_certificate() {
    let _ = rustls::crypto::ring::default_provider().install_default();
    let ck = rcgen::generate_simple_self_signed(vec!["omnex-pc".to_string()]).unwrap();
    let (cert, key) = (ck.cert.pem(), ck.key_pair.serialize_pem());
    let expected = fingerprint(ck.cert.der());
    let config = axum_server::tls_rustls::RustlsConfig::from_pem(cert.into_bytes(), key.into_bytes()).await.unwrap();
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = listener.local_addr().unwrap();
    let router: Router = Router::new().route("/v1/ping", get(|| async { "pong" }));
    let handle = axum_server::Handle::new();
    let h2 = handle.clone();
    tokio::spawn(async move { axum_server::from_tcp_rustls(listener, config).handle(h2).serve(router.into_make_service()).await });
    handle.listening().await;
    // The phone pins the fingerprint; here we only check TLS works end to end.
    let client = reqwest::Client::builder().danger_accept_invalid_certs(true).tls_info(true).build().unwrap();
    let res = client.get(format!("https://{addr}/v1/ping")).send().await.unwrap();
    let info = res.extensions().get::<reqwest::tls::TlsInfo>().and_then(|t| t.peer_certificate().map(fingerprint));
    assert_eq!(res.text().await.unwrap(), "pong");
    assert_eq!(info.as_deref(), Some(expected.as_str()), "served certificate matches the published fingerprint");
    handle.shutdown();
}

/// 5.12 (MOB-03): a chat with several phone photos is far over axum's 2 MB default.
#[tokio::test]
async fn photo_sized_bodies_fit_under_the_link_limit() {
    // 4 photos of 6 MB, base64, plus text (checked when compiling).
    const _: () = assert!(BODY_LIMIT >= 4 * 6 * 1024 * 1024 * 4 / 3 + 64 * 1024);
    async fn serve(router: Router) -> (SocketAddr, axum_server::Handle) {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let handle = axum_server::Handle::new();
        let h2 = handle.clone();
        tokio::spawn(async move { axum_server::from_tcp(listener).handle(h2).serve(router.into_make_service()).await });
        handle.listening().await;
        (addr, handle)
    }
    let echo = |limit: Option<usize>| {
        let r = Router::new().route("/v1/chat", post(|Json(v): Json<Value>| async move { v["images"][0]["data"].as_str().map(str::len).unwrap_or(0).to_string() }));
        match limit {
            Some(l) => r.layer(DefaultBodyLimit::max(l)),
            None => r,
        }
    };
    // About 8 MB of base64, like two or three camera photos.
    let body = json!({ "text": "what is this?", "images": [{ "name": "a.jpg", "data": "A".repeat(8 * 1024 * 1024) }] });
    let client = reqwest::Client::new();
    let (plain, h1) = serve(echo(None)).await;
    // axum's default refuses it: a 413, or the connection closes before the upload ends.
    if let Ok(res) = client.post(format!("http://{plain}/v1/chat")).json(&body).send().await {
        assert_eq!(res.status(), reqwest::StatusCode::PAYLOAD_TOO_LARGE);
    }
    let (limited, h2) = serve(echo(Some(BODY_LIMIT))).await;
    let res = client.post(format!("http://{limited}/v1/chat")).json(&body).send().await.unwrap();
    assert_eq!(res.status(), reqwest::StatusCode::OK);
    assert_eq!(res.text().await.unwrap(), (8 * 1024 * 1024).to_string());
    h1.shutdown();
    h2.shutdown();
}

/// 5.12 (MOB-23): the phone learns why its token was refused.
#[test]
fn refused_tokens_say_why() {
    assert!(verdict(Some(200), true).is_ok());
    assert_eq!(verdict(Some(200), false).unwrap_err().1, "This phone is signed in to a different Omnex account.");
    let (code, why) = verdict(Some(401), false).unwrap_err();
    assert_eq!(code, StatusCode::UNAUTHORIZED);
    assert!(why.contains("expired"));
    assert_eq!(verdict(None, false).unwrap_err().0, StatusCode::SERVICE_UNAVAILABLE, "an unreachable sync server isn't a wrong account");
    assert_eq!(verdict(Some(502), false).unwrap_err().0, StatusCode::SERVICE_UNAVAILABLE);
}

/// Phone voice update: pairing needs no sign-in, paired tokens skip the sync server, and only
/// private networks get in at all.
#[test]
fn paired_phones_and_pairing_are_admitted_only_from_private_networks() {
    let paired = |t: &str| t == "paired-token";
    assert_eq!(admit("/v1/pair", true, None, paired), Admit::Pass, "pairing needs no token");
    assert_eq!(admit("/v1/pair", false, None, paired).unwrap_refuse(), StatusCode::FORBIDDEN, "but only from a private network");
    assert_eq!(admit("/v1/voice", true, Some("paired-token".into()), paired), Admit::Pass);
    assert_eq!(admit("/v1/voice", false, Some("paired-token".into()), paired).unwrap_refuse(), StatusCode::FORBIDDEN);
    assert_eq!(admit("/v1/voice", true, None, paired).unwrap_refuse(), StatusCode::UNAUTHORIZED);
    assert_eq!(admit("/v1/voice", true, Some("revoked".into()), paired), Admit::CheckAccount("revoked".into()), "an unknown token goes to the account check");
    // A real paired list: removing the phone stops its token at once.
    let db = Db::open_in_memory().unwrap();
    let mut slot = Some(crate::phone_pair::Code { code: "222222".into(), expires: i64::MAX, tries: 0 });
    let crate::phone_pair::Redeem::Ok { token, phone } = crate::phone_pair::redeem(&mut slot, "222222", "P", 1) else { panic!() };
    db.setting_set(crate::phone_pair::PAIRS_SETTING, &serde_json::to_string(&vec![phone]).unwrap()).unwrap();
    assert_eq!(admit("/v1/voice", true, Some(token.clone()), |t| crate::phone_pair::check_token(&db, t)), Admit::Pass);
    db.setting_set(crate::phone_pair::PAIRS_SETTING, "[]").unwrap();
    assert!(matches!(admit("/v1/voice", true, Some(token), |t| crate::phone_pair::check_token(&db, t)), Admit::CheckAccount(_)));
}

impl Admit {
    fn unwrap_refuse(self) -> StatusCode {
        match self {
            Admit::Refuse(c, _) => c,
            other => panic!("expected a refusal, got {other:?}"),
        }
    }
}

#[test]
fn certificate_fingerprints_are_sha256_hex_pairs() {
    let ck = rcgen::generate_simple_self_signed(vec!["omnex-pc".to_string()]).unwrap();
    let fp = fingerprint(ck.cert.der());
    assert_eq!(fp.len(), 32 * 3 - 1);
    assert_eq!(pem_der(&ck.cert.pem()).map(|d| fingerprint(&d)), Some(fp));
}

/// Phone companion: the check-in, pokes and camera routes need a paired or signed-in phone on a private network.
#[test]
fn phone_companion_and_camera_routes_need_a_paired_or_signed_in_phone() {
    let paired = |t: &str| t == "paired-token";
    for path in ["/v1/companion", "/v1/camera", "/v1/camera/frame"] {
        assert_eq!(admit(path, true, None, paired).unwrap_refuse(), StatusCode::UNAUTHORIZED, "{path}");
        assert_eq!(admit(path, false, Some("paired-token".into()), paired).unwrap_refuse(), StatusCode::FORBIDDEN, "{path}");
        assert_eq!(admit(path, true, Some("paired-token".into()), paired), Admit::Pass, "{path}");
        assert!(matches!(admit(path, true, Some("someone".into()), paired), Admit::CheckAccount(_)), "{path}");
    }
}

/// Phone camera: a JPEG picture is answered (here nothing wants it, so "stop"), anything else is refused, and the
/// route's own limit stops oversized bodies.
#[tokio::test]
async fn camera_frames_are_checked_and_size_limited() {
    use crate::camera::phone_cam::MAX_FRAME;
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = listener.local_addr().unwrap();
    let router: Router = Router::new().route("/v1/camera/frame", post(phone_routes::camera_frame).layer(DefaultBodyLimit::max(MAX_FRAME + 4096)));
    let handle = axum_server::Handle::new();
    let h2 = handle.clone();
    tokio::spawn(async move { axum_server::from_tcp(listener).handle(h2).serve(router.into_make_service()).await });
    handle.listening().await;
    let client = reqwest::Client::new();
    let url = format!("http://{addr}/v1/camera/frame");
    let mut jpeg = vec![0xFF, 0xD8, 0xFF, 0xE0];
    jpeg.resize(50_000, 7);
    let res = client.post(&url).header("content-type", "image/jpeg").body(jpeg).send().await.unwrap();
    assert_eq!(res.status(), reqwest::StatusCode::OK);
    let v: Value = res.json().await.unwrap();
    assert_eq!(v["want"], false, "the PC isn't asking for the phone camera");
    let res = client.post(&url).body(b"not a picture".to_vec()).send().await.unwrap();
    assert_eq!(res.status(), reqwest::StatusCode::BAD_REQUEST);
    let mut big = vec![0xFF, 0xD8];
    big.resize(MAX_FRAME + 64 * 1024, 1);
    if let Ok(res) = client.post(&url).body(big).send().await {
        assert_eq!(res.status(), reqwest::StatusCode::PAYLOAD_TOO_LARGE);
    }
    handle.shutdown();
}
