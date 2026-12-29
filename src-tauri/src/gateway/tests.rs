use super::*;

#[test]
fn ollama_plans_against_the_window_it_is_sent() {
    // 5.12 (CHAT-07): the Speed preset's num_ctx, minus its answer length.
    let ollama = |speed: &str, chosen: u64, limit: u64| providers::tuning::ollama_num_ctx(speed, chosen, Some(limit));
    assert_eq!(plan_window(providers::Api::Ollama, 8_192, 0, "fast", ollama("fast", 0, 8_192)), (2_048, 512));
    assert_eq!(plan_window(providers::Api::Ollama, 8_192, 0, "balanced", ollama("balanced", 0, 8_192)), (4_096, 1_024));
    assert_eq!(plan_window(providers::Api::Ollama, 2_000, 0, "quality", ollama("quality", 0, 2_000)), (2_000, 2_048), "never above the model's own window");
    // N179: the chosen context, capped by the model's limit.
    assert_eq!(plan_window(providers::Api::Ollama, 8_192, 0, "balanced", ollama("balanced", 32_768, 131_072)), (32_768, 1_024));
    assert_eq!(plan_window(providers::Api::Anthropic, 200_000, 64_000, "fast", 0), (200_000, 50_000));
}

#[test]
fn local_servers_use_their_real_window() {
    // 5.13: a 128K server keeps 8K for the answer; an 8K server keeps 2K.
    assert_eq!(local_answer_cap(131_072, "balanced"), 8_192);
    assert_eq!(local_answer_cap(8_192, "balanced"), 2_048);
    assert_eq!(local_answer_cap(131_072, "quality"), 16_384);
    assert_eq!(plan_window(providers::Api::OpenAiCompat, 131_072, 8_192, "balanced", 0), (131_072, 16_384));
}

#[test]
fn output_caps_follow_the_model() {
    // 5.12 (CHAT-08): local servers leave the answer length to the Speed preset.
    let ollama = providers::def("ollama").unwrap();
    let lmstudio = providers::def("lmstudio").unwrap();
    assert_eq!((max_output(ollama, "llama3"), max_output(lmstudio, "x")), (0, 0));
    // 5.12 (CHAT-17): Claude caps per model.
    assert_eq!(anthropic_max_output("claude-opus-4-1-20250805"), 32_000);
    assert_eq!(anthropic_max_output("claude-opus-4"), 32_000);
    assert_eq!(anthropic_max_output("claude-opus-4-5"), 64_000);
    assert_eq!(anthropic_max_output("claude-sonnet-4-20250514"), 64_000);
    assert_eq!(anthropic_max_output("claude-opus-5-5"), 64_000);
    assert_eq!(anthropic_max_output("claude-3-5-sonnet-latest"), 8_192);
    assert_eq!(anthropic_max_output("claude-3-opus-20240229"), 4_096);
    assert_eq!(anthropic_max_output("claude-3-7-sonnet-20250219"), 64_000);
    assert_eq!(anthropic_max_output("some-new-name"), 32_000, "unknown ids get a safe cap");
}

#[test]
fn missing_usage_is_estimated_only_when_something_streamed() {
    // 5.12 (CHAT-13, CHAT-14)
    let none = Usage::default();
    let (u, est) = fill_usage(none, 1_000, "twelve chars");
    assert_eq!((u.input_tokens, u.output_tokens, est), (Some(1_000), Some(3), true));
    let (u, est) = fill_usage(none, 1_000, "  ");
    assert_eq!((u.input_tokens, est), (None, false), "refused before generating: nothing to count");
    let reported = Usage { input_tokens: Some(5), output_tokens: Some(7) };
    assert!(!fill_usage(reported, 1_000, "text").1);
    let input_only = Usage { input_tokens: Some(5), output_tokens: None };
    let (u, est) = fill_usage(input_only, 1_000, "abcdefgh");
    assert_eq!((u.input_tokens, u.output_tokens, est), (Some(5), Some(2), true));
}

#[test]
fn offline_switch_stops_only_cloud_streams() {
    // 5.12 (CHAT-38)
    let s = Streams::default();
    let cloud = s.register_kind("a", "c1", true);
    let local = s.register_kind("b", "c2", false);
    assert_eq!(s.cancel_cloud(), 1);
    assert!(cloud.load(Ordering::SeqCst) && !local.load(Ordering::SeqCst));
}

#[tokio::test]
async fn research_can_be_stopped() {
    // 5.12 (CHAT-21)
    let flag = AtomicBool::new(true);
    let r: AppResult<()> = or_stopped(&flag, async {
        tokio::time::sleep(Duration::from_secs(30)).await;
        Ok(())
    })
    .await;
    assert!(r.unwrap_err().to_string().contains("STOPPED"));
    let go = AtomicBool::new(false);
    assert_eq!(or_stopped(&go, async { Ok(7) }).await.unwrap(), 7);
}

#[test]
fn oversize_messages_say_how_much_is_over() {
    // 5.12 (CHAT-23)
    let m = over_window_message(10_000, 6_000);
    assert!(m.contains("10000") && m.contains("4000 over"), "{m}");
    // 5.12 (CHAT-25): an on-the-fly summary keeps its newest lines.
    let long: String = (0..2_000).map(|i| format!("- User asked: line {i}\n")).collect();
    let c = cap_summary(&long);
    assert!(c.len() <= 6_000 && c.ends_with("line 1999"));
}
