use std::sync::Arc;
use std::time::Duration;

use axum::{routing::post, Json, Router};
use npc_core::{msg, topic, Bus, BusMessage, Config, ModelRef, ModuleCtx, ProviderConfig};
use rosc::{OscMessage, OscPacket, OscType};
use serde_json::{json, Value};
use tokio::net::{TcpListener, UdpSocket};
use tokio::sync::{broadcast, mpsc, Semaphore};
use tokio::time::{interval, timeout};

const WAIT: Duration = Duration::from_secs(5);
const ACTION_REPLY: &str = "Moving forward.";
const TALK_REPLY: &str = "Hello there.";

async fn next_message(
    rx: &mut broadcast::Receiver<BusMessage>,
    matches: impl Fn(&BusMessage) -> bool,
) -> BusMessage {
    timeout(WAIT, async {
        loop {
            let message = rx.recv().await.unwrap();
            if matches(&message) {
                return message;
            }
        }
    })
    .await
    .expect("expected bus message")
}

async fn receive_osc(socket: &UdpSocket) -> OscMessage {
    let mut bytes = [0; 256];
    let size = timeout(WAIT, socket.recv(&mut bytes))
        .await
        .unwrap()
        .unwrap();
    match rosc::decoder::decode_udp(&bytes[..size]).unwrap().1 {
        OscPacket::Message(message) => message,
        packet => panic!("unexpected OSC packet: {packet:?}"),
    }
}

async fn check_delayed_reply(interrupt: Option<&str>) {
    let osc = UdpSocket::bind("127.0.0.1:0").await.unwrap();
    let http = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let (requested, mut requests) = mpsc::channel(2);
    let release = Arc::new(Semaphore::new(0));
    let reply_gate = release.clone();
    let app = Router::new().route(
        "/v1/chat/completions",
        post(move |Json(request): Json<Value>| {
            let requested = requested.clone();
            let reply_gate = reply_gate.clone();
            async move {
                let model = request["model"].as_str().unwrap();
                requested.send(model.to_string()).await.unwrap();
                // Keep both HTTP replies pending until the test sends the stop.
                reply_gate.acquire().await.unwrap().forget();
                let content = if model == "action" {
                    json!({ "message": ACTION_REPLY, "actions": [{ "name": "w", "args": [] }] })
                        .to_string()
                } else {
                    TALK_REPLY.to_string()
                };
                Json(json!({ "choices": [{ "message": { "role": "assistant", "content": content } }] }))
            }
        }),
    );

    let model_ref = |model: &str| ModelRef {
        provider_id: "mock".into(),
        model: model.into(),
    };
    let mut config = Config::default();
    config.providers.push(ProviderConfig {
        id: "mock".into(),
        base_url: format!("http://{}/v1", http.local_addr().unwrap()),
        ..ProviderConfig::default()
    });
    config.talk.model_ref = Some(model_ref("talk"));
    config.talk.affect.enabled = false;
    config.action.model_ref = Some(model_ref("action"));
    config.action.enabled = true;
    config.action.osc_address = osc.local_addr().unwrap().to_string();

    let ctx = ModuleCtx {
        bus: Bus::new(),
        config: Arc::new(config),
        config_path: Default::default(),
        data_dir: Default::default(),
        shutdown: Default::default(),
    };
    let server = tokio::spawn(async move { axum::serve(http, app).await.unwrap() });
    let talk = tokio::spawn(npc_talk::module(&ctx).unwrap().run(ctx.clone()));
    let action = tokio::spawn(npc_action::module(&ctx).unwrap().run(ctx.clone()));

    let mut rx = ctx.bus.subscribe();
    // Wait for the action input subscription without sending any movement.
    let mut poll_ready = interval(Duration::from_millis(25));
    let ready = next_message(&mut rx, |message| {
        message.topic == topic::UI
            && message.env.payload["text"]
                .as_str()
                .is_some_and(|s| s.starts_with("Position:"))
    });
    tokio::pin!(ready);
    loop {
        tokio::select! {
            _ = &mut ready => break,
            _ = poll_ready.tick() => ctx.bus.publish(topic::ACTION, msg::COMMAND, json!({ "text": "pos" })),
        }
    }

    ctx.bus
        .publish(topic::SENSE, msg::SPEECH, json!({ "content": "Hello" }));
    if interrupt == Some(msg::COMMAND) {
        ctx.bus.publish(
            topic::ACTION,
            msg::COMMAND,
            json!({ "text": "Please move forward" }),
        );
    } else {
        ctx.bus.publish(
            topic::ACTION,
            msg::ACTION,
            json!({ "content": "Please move forward" }),
        );
    }
    let mut models = [
        timeout(WAIT, requests.recv()).await.unwrap().unwrap(),
        timeout(WAIT, requests.recv()).await.unwrap().unwrap(),
    ];
    models.sort();
    assert_eq!(models, ["action", "talk"]);

    let mut rx = ctx.bus.subscribe();
    match interrupt {
        Some(msg::COMMAND) => {
            ctx.bus
                .publish(topic::ACTION, msg::COMMAND, json!({ "text": "stop" }));
            // The stop itself sends three neutral axes before any late reply.
            for address in [
                "/input/Vertical",
                "/input/Horizontal",
                "/input/LookHorizontal",
            ] {
                let packet = receive_osc(&osc).await;
                assert_eq!(packet.addr, address);
                assert_eq!(packet.args, [OscType::Float(0.0)]);
            }
        }
        Some(kind) => {
            ctx.bus.publish(topic::INTERRUPT, kind, json!({}));
            if kind == msg::SUSPEND {
                ctx.bus.publish(topic::INTERRUPT, msg::RESUME, json!({}));
            }
        }
        None => {}
    }
    release.add_permits(2);

    if interrupt.is_none() {
        let packet = receive_osc(&osc).await;
        assert_eq!(packet.addr, "/input/Vertical");
        assert_eq!(packet.args, [OscType::Float(1.0)]);
        next_message(&mut rx, |message| {
            message.topic == topic::CHAT
                && message.env.r#type == msg::CHAT_RESPONSE
                && message.env.payload["content"] == TALK_REPLY
        })
        .await;
    } else {
        let mut bytes = [0; 256];
        assert!(timeout(Duration::from_millis(300), osc.recv(&mut bytes))
            .await
            .is_err());
        loop {
            let message = match rx.try_recv() {
                Ok(message) => message,
                Err(broadcast::error::TryRecvError::Empty) => break,
                Err(err) => panic!("could not read bus messages: {err}"),
            };
            assert_ne!(message.env.r#type, msg::CHAT_RESPONSE);
            assert_ne!(message.env.r#type, msg::ACTION);
            if message.env.r#type == "action_log" {
                let text = message.env.payload["text"].as_str().unwrap();
                assert_ne!(text, ACTION_REPLY);
                assert!(!text.starts_with("[Action] Executing:"), "{text}");
            }
        }
    }

    ctx.shutdown.cancel();
    talk.await.unwrap().unwrap();
    action.await.unwrap().unwrap();
    server.abort();
}

#[tokio::test]
async fn delayed_reply_moves_avatar_when_uninterrupted() {
    check_delayed_reply(None).await;
}

#[tokio::test]
async fn movement_stop_discards_delayed_replies() {
    check_delayed_reply(Some(msg::COMMAND)).await;
}

#[tokio::test]
async fn suspend_discards_delayed_replies_even_after_resume() {
    check_delayed_reply(Some(msg::SUSPEND)).await;
}

#[tokio::test]
async fn voice_stop_discards_delayed_replies() {
    check_delayed_reply(Some(msg::VOICE_STOP)).await;
}
