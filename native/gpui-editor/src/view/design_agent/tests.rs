use super::*;
use crate::voo::Project;
use futures_lite::future::block_on;

fn document() -> Document {
    let mut doc = Document::new(800., 600.);
    for (i, id) in ["A", "B", "locked"].iter().enumerate() {
        let mut node = Node::text(40., 40. + i as f32 * 100., &format!("标题{id}"));
        node.id = id.to_string();
        doc.add(node);
    }
    doc.set_locked("locked", true).unwrap();
    let mut other = doc.clone();
    other.nodes[0]
        .extra
        .insert("text".into(), json!("第二页标题"));
    doc.extra.insert(
        "pages".into(),
        json!([{"id":"one","sceneDoc":doc},{"id":"two","sceneDoc":other}]),
    );
    doc.extra.insert("editingNodeId".into(), json!("one"));
    doc
}

fn call(name: &str, id: &str, patch: Value) -> Value {
    json!({"type":"function","function":{"name":name,"arguments":json!({"layerId":id,"patch":patch}).to_string()}})
}
fn title(id: &str) -> Value {
    call("mutate_layer_text", id, json!({"text":"春季新品"}))
}
fn response(calls: Vec<Value>) -> Value {
    json!({"choices":[{"finish_reason":"tool_calls","message":{"tool_calls":calls}}]})
}

// Only the HTTP exchange is substituted. Exercise production discovery,
// handshake, context, tool parsing, guards, reflow, history and file codec.
struct Fixture {
    reply: Value,
    expected: Value,
}
impl engine::Engine for Fixture {
    async fn request(
        &self,
        path: &str,
        body: Option<Value>,
        token: Option<&str>,
    ) -> Result<Value, String> {
        match path {
            "/health" => Ok(json!({"ok":true,"service":"voo-local-engine"})),
            "/models/planned" => Ok(json!({"modelId":"fixture-llm"})),
            "/auth/handshake" => {
                Ok(json!({"ok":true,"service":"voo-local-engine","token":"synthetic"}))
            }
            "/v1/chat/completions" => {
                let body = body.unwrap();
                assert_eq!(token, Some("synthetic"));
                assert_eq!(body["model"], "fixture-llm");
                assert_eq!(body["tools"].as_array().unwrap().len(), 2);
                assert_eq!(
                    serde_json::from_str::<Value>(body["messages"][1]["content"].as_str().unwrap())
                        .unwrap(),
                    self.expected
                );
                Ok(self.reply.clone())
            }
            _ => panic!("unexpected route"),
        }
    }
}
fn result(context: Value, reply: Value) -> Result<Vec<Call>, String> {
    block_on(engine::complete(
        &Fixture {
            reply,
            expected: context.clone(),
        },
        context,
    ))
}
fn submit(agent: &mut Agent, h: &mut History, id: &str, instruction: &str, reply: Value) {
    agent.draft = instruction.into();
    let selection = [id.to_owned()];
    let (serial, context, _cancel) = agent.begin(h.document(), &selection).unwrap();
    agent.finish(serial, h, &selection, result(context, reply));
}

#[test]
fn two_turns_are_scoped_verified_undoable_and_persistent() {
    let mut h = History::new(document());
    let mut agent = Agent::default();
    let initial = h.document().nodes.clone();
    submit(
        &mut agent,
        &mut h,
        "A",
        "标题改为春季新品",
        response(vec![title("A")]),
    );
    assert_eq!(h.document().nodes[0].extra["text"], "春季新品");
    assert_eq!(&h.document().nodes[1..], &initial[1..]);
    let first = h.document().nodes.clone();
    agent.draft = "再把文本框宽高设为 320 × 64，字号 32".into();
    let selected = ["A".into()];
    let (serial, context, _cancel) = agent.begin(h.document(), &selected).unwrap();
    assert_eq!(context["selection"]["text"], "春季新品");
    assert_eq!(context["selection"].as_object().unwrap().len(), 5);
    assert!(!context.to_string().contains("标题B"));
    let reply = response(vec![
        call("mutate_layer_layout", "A", json!({"width":320,"height":64})),
        call("mutate_layer_text", "A", json!({"fontSize":32})),
    ]);
    agent.finish(serial, &mut h, &selected, result(context, reply));
    let second = h.document().nodes.clone();
    assert_eq!((second[0].width, second[0].height), (320., 64.));
    assert_eq!(second[0].extra["text"], "春季新品");
    assert_eq!(second[0].extra["fontSize"], 32.);
    assert_eq!(&second[1..], &initial[1..]);
    assert!(h.undo());
    assert_eq!(h.document().nodes, first);
    assert!(h.undo());
    assert_eq!(h.document().nodes, initial);
    assert!(!h.undo());
    assert!(h.redo());
    assert!(h.redo());
    assert_eq!(h.document().nodes, second);
    let path = std::env::temp_dir().join(format!("{}.voo", uuid::Uuid::new_v4()));
    Project {
        path: path.clone(),
        document: h.document().clone(),
        assets: vec![],
    }
    .save()
    .unwrap();
    let mut reopened = Project::open(&path).unwrap().document;
    std::fs::remove_file(path).unwrap();
    assert_eq!(reopened.nodes, second);
    assert!(reopened.activate_page("two"));
    assert_eq!(reopened.nodes[0].extra["text"], "第二页标题");
}

#[test]
fn late_responses_cannot_follow_ids_between_documents_pages_or_selections() {
    let mut agent = Agent {
        draft: "标题改为春季新品".into(),
        ..Default::default()
    };
    let a = ["A".into()];
    let b = ["B".into()];
    let source = History::new(document());
    let mut h = History::new(source.document().clone());
    for (doc, selected) in [(source.document().clone(), &a), (h.document().clone(), &b)] {
        let (n, c, _) = agent.begin(&doc, &a).unwrap();
        agent.finish(n, &mut h, selected, result(c, response(vec![title("A")])));
        assert_eq!(agent.status, STALE);
        assert!(!h.undo());
    }
    let (n, c, _) = agent.begin(h.document(), &a).unwrap();
    assert!(h.document_mut().activate_page("two"));
    agent.finish(n, &mut h, &a, result(c, response(vec![title("A")])));
    assert_eq!(agent.status, STALE);
    assert_eq!(h.document().nodes[0].extra["text"], "第二页标题");
    assert!(h.document_mut().activate_page("one"));
    assert_eq!(h.document().nodes, source.document().nodes);
    submit(
        &mut agent,
        &mut h,
        "B",
        "标题改为春季新品",
        response(vec![title("B")]),
    );
    assert_eq!(h.document().nodes[1].extra["text"], "春季新品");
    assert_eq!(h.document().nodes[0], source.document().nodes[0]);
}

#[test]
fn cancel_retry_and_external_lock_invalidate_in_flight_work() {
    let mut h = History::new(document());
    let a = ["A".into()];
    let mut agent = Agent {
        draft: "修改标题".into(),
        ..Default::default()
    };
    let (old, context, cancel) = agent.begin(h.document(), &a).unwrap();
    agent.cancel("已取消");
    assert!(block_on(cancel).is_err());
    let (new, next, _) = agent.begin(h.document(), &a).unwrap();
    agent.finish(old, &mut h, &a, result(context, response(vec![title("A")])));
    assert!(agent.pending.is_some());
    assert!(!h.undo());
    agent.finish(new, &mut h, &a, result(next, response(vec![title("A")])));
    assert_eq!(h.document().nodes[0].extra["text"], "春季新品");
    agent.draft = "字号 32".into();
    let (serial, c, _) = agent.begin(h.document(), &a).unwrap();
    h.commit(|d| d.set_locked("A", true)).unwrap();
    agent.finish(
        serial,
        &mut h,
        &a,
        result(
            c,
            response(vec![call("mutate_layer_text", "A", json!({"fontSize":32}))]),
        ),
    );
    assert_eq!(agent.status, STALE);
    assert!(agent.begin(h.document(), &a).is_err());
    assert_eq!(h.document().nodes[0].extra["fontSize"], 24.);
}

#[test]
fn invalid_batches_never_enter_history() {
    let mut agent = Agent::default();
    let mut h = History::new(document());
    let revision = h.document().revision();
    for reply in [
        json!({"choices":[]}),
        response(vec![]),
        response(vec![
            json!({"type":"function","function":{"name":"mutate_layer_text","arguments":"{"}}),
        ]),
        response(vec![
            title("A"),
            call("mutate_layer_layout", "B", json!({"width":20})),
        ]),
        response(vec![
            title("A"),
            call("mutate_layer_layout", "locked", json!({"width":40})),
        ]),
        response(vec![
            title("A"),
            call("mutate_layer_layout", "A", json!({"width":-1})),
        ]),
        response(vec![title("A"), title("A")]),
        response(vec![call(
            "mutate_layer_text",
            "A",
            json!({"text":"ok","fontSize":null}),
        )]),
        response(vec![call(
            "mutate_layer_text",
            "A",
            json!({"text":"ok","x":34}),
        )]),
        response(vec![call("other", "A", json!({"text":"no"}))]),
    ] {
        submit(&mut agent, &mut h, "A", "修改标题", reply);
        assert_eq!(h.document().revision(), revision);
        assert!(!h.undo());
        assert!(!agent.draft.is_empty());
    }
}

#[test]
fn reflow_moving_a_sibling_is_rejected_before_commit() {
    let mut doc = Document::new(800., 600.);
    let mut frame = Node::frame(0., 0., 800., 600.);
    frame.extra.insert(
        "autoLayout".into(),
        json!({"direction":"horizontal","gap":10}),
    );
    let parent = doc.add(frame);
    let id = doc.add_to(Node::text(0., 0., "A"), &parent).unwrap();
    doc.add_to(Node::text(0., 0., "B"), &parent).unwrap();
    // Locked layers already refuse movement in Document::move_nodes. This one
    // is movable, so only the Agent's post-reflow check prevents collateral edits.
    doc.reflow();
    let mut h = History::new(doc.clone());
    let mut agent = Agent::default();
    submit(
        &mut agent,
        &mut h,
        &id,
        "宽度设为 320",
        response(vec![call("mutate_layer_layout", &id, json!({"width":320}))]),
    );
    assert_eq!(h.document().nodes, doc.nodes);
    assert!(!h.undo());
    assert!(agent.status.contains("自动布局"));
}

#[test]
#[ignore = "writes two synthetic .voo files for manual desktop acceptance"]
fn export_agent_fixtures() {
    // VOO_AGENT_FIXTURES_DIR keeps the samples across runs; by default they go
    // to a fresh temp directory printed below.
    let dir = std::env::var_os("VOO_AGENT_FIXTURES_DIR")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|| std::env::temp_dir().join(format!("voo-agent-{}", uuid::Uuid::new_v4())));
    std::fs::create_dir_all(&dir).unwrap();
    // Same layer IDs in both files, different content: a write meant for the
    // first document is visible in the second if isolation breaks.
    let mut second = document();
    second.nodes[0].extra.insert("text".into(), json!("第二文档标题"));
    for (name, document) in [("first.voo", document()), ("second.voo", second)] {
        let project = Project {
            path: dir.join(name),
            document,
            assets: vec![],
        };
        project.save().unwrap();
        assert_eq!(
            Project::open(&project.path).unwrap().document.nodes,
            project.document.nodes
        );
        println!("{}", project.path.display());
    }
}

/// Two project files share layer IDs. Opening the other file while a request
/// is in flight, then editing A across two turns, must stay scoped to one
/// document through undo, redo, save and reopen. Page round trips and a retry
/// on B use the same history the page strip and selection use.
#[test]
fn dual_documents_with_shared_ids_stay_isolated_across_reopen_and_page_switches() {
    let dir = std::env::temp_dir().join(format!("voo-agent-dual-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir(&dir).unwrap();
    let first_path = dir.join("first.voo");
    let second_path = dir.join("second.voo");
    let mut second = document();
    second.nodes[0].extra.insert("text".into(), json!("第二文档标题"));
    for (path, document) in [(&first_path, document()), (&second_path, second)] {
        Project { path: path.clone(), document, assets: vec![] }.save().unwrap();
    }
    let first = Project::open(&first_path).unwrap().document;
    let other = Project::open(&second_path).unwrap().document;
    assert_eq!(first.nodes[0].id, other.nodes[0].id);

    let mut agent = Agent { draft: "标题改为春季新品".into(), ..Default::default() };
    let a = ["A".into()];
    let mut h = History::new(first.clone());
    let (serial, context, _cancel) = agent.begin(h.document(), &a).unwrap();
    // The user opens the second project before the reply arrives: IDs, page
    // and selection all match, so only the document revision can catch it.
    h = History::new(Project::open(&second_path).unwrap().document);
    agent.finish(serial, &mut h, &a, result(context, response(vec![title("A")])));
    assert_eq!(agent.status, STALE);
    assert!(!h.undo());
    assert_eq!(h.document().nodes, other.nodes);

    // First document: title, then size, keeping the first turn's result.
    let mut h = History::new(Project::open(&first_path).unwrap().document);
    let initial = h.document().nodes.clone();
    submit(&mut agent, &mut h, "A", "标题改为春季新品", response(vec![title("A")]));
    let after_title = h.document().nodes.clone();
    assert_eq!(after_title[0].extra["text"], "春季新品");
    assert_eq!(&after_title[1..], &initial[1..]);
    agent.draft = "宽度 320、高度 64".into();
    let (serial, context, _cancel) = agent.begin(h.document(), &a).unwrap();
    assert_eq!(context["selection"]["text"], "春季新品");
    agent.finish(
        serial,
        &mut h,
        &a,
        result(
            context,
            response(vec![call(
                "mutate_layer_layout",
                "A",
                json!({"width":320,"height":64}),
            )]),
        ),
    );
    assert_eq!((h.document().nodes[0].width, h.document().nodes[0].height), (320., 64.));
    assert_eq!(h.document().nodes[0].extra["text"], "春季新品");
    let edited = h.document().nodes.clone();
    assert!(h.undo());
    assert_eq!(h.document().nodes, after_title);
    assert!(h.undo());
    assert_eq!(h.document().nodes, initial);
    assert!(h.redo());
    assert!(h.redo());
    assert_eq!(h.document().nodes, edited);
    Project { path: first_path.clone(), document: h.document().clone(), assets: vec![] }
        .save()
        .unwrap();
    assert_eq!(Project::open(&first_path).unwrap().document.nodes, edited);
    assert_eq!(Project::open(&second_path).unwrap().document.nodes, other.nodes);

    // Page switches in the editor go through History::commit. Returning to
    // the original page must still reject the reply frozen on the old page.
    let mut h = History::new(Project::open(&first_path).unwrap().document);
    agent.draft = "标题改为夏季新品".into();
    let (serial, context, _cancel) = agent.begin(h.document(), &a).unwrap();
    for page in ["two", "one"] {
        h.commit(|document| {
            if document.activate_page(page) { Ok(()) } else { Err(format!("unknown page {page}")) }
        })
        .unwrap();
    }
    let page_one = h.document().nodes.clone();
    agent.finish(serial, &mut h, &a, result(context, response(vec![title("A")])));
    assert_eq!(agent.status, STALE);
    assert_eq!(h.document().nodes, page_one);

    // A retry on B is accepted and leaves A untouched.
    submit(
        &mut agent,
        &mut h,
        "B",
        "标题改为夏季新品",
        response(vec![call("mutate_layer_text", "B", json!({"text":"夏季新品"}))]),
    );
    assert_eq!(h.document().nodes[1].extra["text"], "夏季新品");
    assert_eq!(h.document().nodes[0], page_one[0]);
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn invalid_selection_oversized_context_and_edit_then_undo_are_rejected() {
    let mut agent = Agent {
        draft: "修改标题".into(),
        ..Default::default()
    };
    let mut h = History::new(document());
    let a = ["A".into()];
    for ids in [vec![], vec!["locked".into()], vec!["A".into(), "B".into()]] {
        assert!(agent.begin(h.document(), &ids).is_err());
    }
    let mut oversized = document();
    oversized.nodes[0]
        .extra
        .insert("text".into(), json!("新".repeat(700)));
    assert!(agent.begin(&oversized, &a).is_err());
    let (serial, c, _) = agent.begin(h.document(), &a).unwrap();
    h.commit(|d| d.set_font_size("B", 32.)).unwrap();
    assert!(h.undo());
    agent.finish(serial, &mut h, &a, result(c, response(vec![title("A")])));
    assert_eq!(agent.status, STALE);
    assert!(h.redo());
    assert_eq!(h.document().nodes[0].extra["text"], "标题A");
}

#[test]
fn no_model_or_pairing_required_stops_before_sending_context() {
    struct Missing(bool);
    impl engine::Engine for Missing {
        async fn request(
            &self,
            path: &str,
            body: Option<Value>,
            _: Option<&str>,
        ) -> Result<Value, String> {
            assert!(body.is_none());
            match path {
                "/health" => {
                    Ok(json!({"ok":true,"service":"voo-local-engine","requirePairCode":self.0}))
                }
                "/models/planned" if !self.0 => Ok(json!({"modelId":null})),
                _ => panic!("unexpected request"),
            }
        }
    }
    for (paired, error) in [(true, "配对"), (false, "未配置")] {
        let reason = block_on(engine::complete(&Missing(paired), json!({})))
            .err()
            .unwrap();
        assert!(reason.contains(error));
    }
}
