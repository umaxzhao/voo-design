import { acquireAuthoring, createAuthoringTimeline } from "../authoring-timeline.js";
import { setAgentGeneratingFrame, clearAgentGeneratingFrame } from "../../editor/chrome-agent-feedback.js";
import { createLayoutNode } from "../canvas_tools_build_layout.js";
import { HtmlRenderer } from "./render_html.js";
import { htmlToNodes } from "./html_to_nodes.js";
import { validateAndRepairNodes } from "./node_integrity.js";
export class CanvasStreamer {
  constructor({ editor, frame, signal, renderer = new HtmlRenderer(), convert = htmlToNodes, create = createLayoutNode, authoring, targetFrameId, commitName = "AI: Generate page" }) {
    Object.assign(this, { editor, frame, signal, renderer, convert, create });
    this.authoring = authoring ?? createAuthoringTimeline(editor, { signal });
    this.canvasId = (editor.getDocument?.() ?? editor.getDoc?.())?.canvasId;
    this.targetFrameId = targetFrameId; this.commitName = commitName;
    this.previous = new Map(); this.queue = Promise.resolve(); this.pending = null;
  }
  start() {
    this.release = acquireAuthoring(this.editor);
    this.started = true;
    this.originalSelection = this.editor.getSelectedIds?.();
    try {
      this.restores = [];
      this.editor.beginBatch?.();
      for (const key of ["commit", "commitEditorDocument"]) {
        const original = this.editor[key];
        if (typeof original === "function") { this.editor[key] = () => {}; this.restores.push(() => { this.editor[key] = original; }); }
      }
      // Keep document bounds wide/tall enough to cover the generated artboard so side-by-side PNG exports never clip.
      const existingDoc = this.editor.getDocument?.() ?? this.editor.getDoc?.();
      if (existingDoc) this.originalSize = { width: existingDoc.width, height: existingDoc.height };
      if (existingDoc && this.frame?.width > 0 && this.frame?.height > 0 && typeof this.editor.setDoc === "function") {
        const neededW = Math.ceil((this.frame.x || 0) + this.frame.width);
        const neededH = Math.ceil((this.frame.y || 0) + this.frame.height);
        if (!existingDoc.nodes || existingDoc.nodes.length === 0) {
          this.resizePreview(existingDoc, this.frame.width, this.frame.height);
        } else if ((existingDoc.width || 0) < neededW || (existingDoc.height || 0) < neededH) {
          this.resizePreview(existingDoc, Math.max(existingDoc.width || 0, neededW), Math.max(existingDoc.height || 0, neededH));
        }
      }
      this.frameId = this.targetFrameId ?? this.create(this.editor, { type: "frame", name: "Generated page", x: this.frame.x || 0, y: this.frame.y || 0, width: this.frame.width, height: this.frame.height, fill: "#FFFFFF", htmlKey: "__html_frame__" });
      setAgentGeneratingFrame(
        { id: this.frameId, x: this.frame.x || 0, y: this.frame.y || 0, width: this.frame.width, height: this.frame.height },
        { editor: this.editor, owner: this },
      );
      // Center the generated artboard cleanly in the visible viewport so the user always watches it draw dead-center.
      if (this.frame?.width > 0 && this.frame?.height > 0) {
        this.editor.zoomToSelection?.([{ x: this.frame.x || 0, y: this.frame.y || 0, width: this.frame.width, height: this.frame.height }]);
      }
    } catch (error) {
      this.finish({ commit: false, discard: true });
      throw error;
    }
  }
  snapshot(html, meta = {}) {
    // Coalesce while layout is busy; never accumulate an unbounded DOM queue.
    this.pending = html;
    this.pendingFinal = Boolean(this.pendingFinal || meta?.final);
    this.queue = this.queue.then(async () => {
      if (this.pending == null) return;
      this.signal?.throwIfAborted();
      const next = this.pending;
      const isFinal = Boolean(this.pendingFinal);
      this.pending = null;
      this.pendingFinal = false;
      const doc = await this.renderer.render(next, this.frame, this.signal);
      this.authoring.assertCurrent();
      // Auto-expand tall multi-section pages smoothly up to 16,000px (never snapping back to 2400px!),
      // and on the final pass hug flowing web pages to their natural Auto Layout height so there is zero trailing void.
      const MAX_AUTO_EXPAND_HEIGHT = 16000;
      const scrollH = Math.ceil(Math.max(
        Number(doc?.body?.scrollHeight) || 0,
        Number(doc?.documentElement?.scrollHeight) || 0,
      ));
      const isFlowingPage =
        (this.frame?.width >= 900 && this.frame?.height >= 1600) ||
        (this.frame?.width > 0 && this.frame?.width < 900 && this.frame?.height >= 1200 && this.frame.height / this.frame.width >= 2.2);
      let effectiveHeight = this.frame?.height || 0;
      if (this.frame?.height > 0 && scrollH > this.frame.height + 16) {
        effectiveHeight = Math.min(scrollH, MAX_AUTO_EXPAND_HEIGHT);
      } else if (isFinal && isFlowingPage && scrollH >= 600 && scrollH < this.frame.height - 40) {
        effectiveHeight = scrollH;
      }
      const effectiveFrame = effectiveHeight !== this.frame.height ? { ...this.frame, height: effectiveHeight } : this.frame;
      const prevHeight = this.currentHeight ?? this.frame?.height;
      if (effectiveHeight !== prevHeight && this.frameId) {
        this.currentHeight = effectiveHeight;
        this.editor.updateNode?.(this.frameId, { height: effectiveHeight });
        setAgentGeneratingFrame(
          { id: this.frameId, x: this.frame.x || 0, y: this.frame.y || 0, width: effectiveFrame.width, height: effectiveHeight },
          { editor: this.editor, owner: this },
        );
        const curDoc = this.editor.getDocument?.() ?? this.editor.getDoc?.();
        if (curDoc && typeof this.editor.setDoc === "function" && (curDoc.height < effectiveHeight || (isFinal && isFlowingPage && this.previewSize && curDoc.height === this.previewSize.height))) {
          this.resizePreview(curDoc, curDoc.width, effectiveHeight);
        }
        this.editor.zoomToSelection?.([{ x: this.frame.x || 0, y: this.frame.y || 0, width: effectiveFrame.width, height: effectiveFrame.height }]);
      }
      const rawNodes = this.convert(doc, effectiveFrame);
      const { nodes } = validateAndRepairNodes(rawNodes, effectiveFrame);
      // Sync root artboard background with <body> or full-bleed root wrapper fill (so dark designs never fall back to #FFFFFF) and clip overflow cleanly.
      const fw = effectiveFrame?.width || 0;
      const fh = effectiveFrame?.height || 0;
      const backdropNode =
        nodes.find((n) => n.key === "body" && n.fill && n.fill !== "transparent" && (n.fillOpacity ?? 1) > 0) ||
        nodes.find((n) => n.type !== "text" && n.fill && n.fill !== "transparent" && (n.fillOpacity ?? 1) > 0 && fw > 0 && fh > 0 && n.width >= fw - 4 && n.height >= fh - 4);
      if (backdropNode && this.frameId) {
        this.editor.updateNode?.(this.frameId, { fill: backdropNode.fill, fillOpacity: backdropNode.fillOpacity ?? 1, clipContent: true });
      }
      const steps = this.applySteps(nodes);
      this.authoring.begin(nodes.length);
      try {
        for (let step = steps.next(); !step.done; step = steps.next()) {
          await this.authoring.before(step.value);
          this.signal?.throwIfAborted();
          this.authoring.assertCurrent();
          const applied = steps.next();
          await this.authoring.after(applied.value);
        }
      } finally { steps.return(); }
      // Reconcile children of non-AutoLayout frames after all Auto Layout ancestors settle:
      // during incremental node-by-node creation, an Auto Layout ancestor (e.g. a 3-col flex-1 row)
      // temporarily shifts card 2 while card 3 hasn't arrived yet, dragging non-AutoLayout photo/text
      // children off their parent frame when card 3 finally reflows card 2 back into place!
      this.reconcileNonAutoLayoutChildren(nodes);
      // After Auto Layout reflows hugged vertical sections (e.g. taller CJK wrapping), grow root artboard
      // height if needed so clipContent:true never slices the footer of a flowing webpage.
      if (this.frameId && isFlowingPage) {
        const liveDoc = this.editor.getDocument?.() ?? this.editor.getDoc?.();
        const rootNode = liveDoc?.nodes?.find((n) => n?.id === this.frameId);
        if (rootNode && Array.isArray(liveDoc?.nodes)) {
          const rootY = Number(rootNode.y) || 0;
          let maxBottom = rootY + (Number(rootNode.height) || effectiveHeight);
          for (const child of liveDoc.nodes) {
            if (child?.parentId !== this.frameId || child.layoutPosition === "absolute") continue;
            const b = (Number(child.y) || 0) + (Number(child.height) || 0);
            if (Number.isFinite(b) && b > maxBottom) maxBottom = b;
          }
          const huggedHeight = Math.min(MAX_AUTO_EXPAND_HEIGHT, Math.ceil(maxBottom - rootY));
          if (huggedHeight > (Number(rootNode.height) || 0) + 4) {
            this.currentHeight = huggedHeight;
            this.editor.updateNode?.(this.frameId, { height: huggedHeight });
            setAgentGeneratingFrame(
              { id: this.frameId, x: this.frame.x || 0, y: this.frame.y || 0, width: effectiveFrame.width, height: huggedHeight },
              { editor: this.editor, owner: this },
            );
            if (typeof this.editor.setDoc === "function" && (liveDoc.height || 0) < huggedHeight) {
              this.resizePreview(liveDoc, liveDoc.width, huggedHeight);
            }
          }
        }
      }
    });
    // Keep rejected background work observed until flush propagates it.
    this.queue.catch(() => {});
    return this.queue;
  }
  apply(nodes) { for (const node of this.applySteps(nodes)) void node; }
  *applySteps(nodes) {
    const keys = new Set();
    for (const node of nodes) {
      if (keys.has(node.key)) throw new Error(`Duplicate HTML node key: ${node.key}`);
      keys.add(node.key);
    }
    const next = new Map();
    const readLiveIds = () => {
      const doc = this.editor.getDocument?.() ?? this.editor.getDoc?.();
      return Array.isArray(doc?.nodes) ? new Set(doc.nodes.map((n) => n.id)) : null;
    };
    let liveIds = readLiveIds();
    for (const node of nodes) {
      const parentId = next.get(node.parentKey)?.id ?? this.frameId;
      const previous = this.previous.get(node.key);
      let id = previous?.id;
      // editor.removeNode deletes entire subtrees; if an ancestor was recreated mid-stream
      // (e.g. rect -> frame or single-path SVG -> multi-path group), recreate vanished descendants.
      if (id && liveIds && !liveIds.has(id)) id = null;
      const typeChanged = Boolean(previous && id && (previous.node.type !== node.type || (node.type === "path" && previous.node.d !== node.d)));
      const parentChanged = Boolean(previous && id && previous.parentId !== undefined && previous.parentId !== parentId);
      const changed = !previous || !id || typeChanged || parentChanged || JSON.stringify(previous.node) !== JSON.stringify(node);
      if (changed) yield node;
      if (typeChanged) {
        this.editor.removeNode(id);
        id = null;
        liveIds = readLiveIds();
      }
      if (!id) {
        id = this.create(this.editor, node, parentId);
        liveIds?.add(id);
        // The shared layout creator defaults text wrapping to width.
        if (node.type === "text" && node.boxWidth !== undefined) this.editor.updateNode(id, { boxWidth: node.boxWidth });
      }
      else if (changed) this.editor.updateNode(id, { ...node, ...(previous?.node?.autoLayout && !node.autoLayout ? { autoLayout: null } : {}), boxWidth: node.type === "text" ? node.boxWidth ?? node.width : undefined, parentId });
      next.set(node.key, { id, parentId, node });
      // Publish ownership immediately so interruption never loses already placed nodes.
      this.previous.set(node.key, { id, parentId, node });
      if (changed) yield { ...node, id };
    }
    for (const [key, value] of this.previous) if (!next.has(key)) this.editor.removeNode(value.id);
    if (this.editor.reorderNodeTo) {
      const doc = this.editor.getDocument?.() ?? this.editor.getDoc?.();
      const start = doc?.nodes?.findIndex(n => n.id === this.frameId);
      if (start >= 0) [...next.values()].forEach((entry, i) => this.editor.reorderNodeTo(entry.id, start + i + 1));
    }
    this.previous = next; this.editor.requestRender?.();
  }
  reconcileNonAutoLayoutChildren(nodes) {
    if (!Array.isArray(nodes) || !nodes.length || typeof this.editor?.setDoc !== "function") return;
    const liveDoc = this.editor.getDocument?.() ?? this.editor.getDoc?.();
    if (!liveDoc || !Array.isArray(liveDoc.nodes) || !liveDoc.nodes.length) return;
    const rawByKey = new Map(nodes.map((n) => [n.key, n]));
    const nextNodes = liveDoc.nodes.map((n) => ({ ...n }));
    const liveById = new Map(nextNodes.map((n) => [n.id, n]));
    const childrenByParent = new Map();
    for (const n of nextNodes) {
      if (!n?.parentId) continue;
      let list = childrenByParent.get(n.parentId);
      if (!list) { list = []; childrenByParent.set(n.parentId, list); }
      list.push(n);
    }
    const shiftSubtree = (root, dx, dy) => {
      if (dx === 0 && dy === 0) return;
      const stack = [root];
      while (stack.length) {
        const cur = stack.pop();
        if (typeof cur.x === "number") cur.x += dx;
        if (typeof cur.y === "number") cur.y += dy;
        for (const ch of childrenByParent.get(cur.id) || []) stack.push(ch);
      }
    };
    let dirty = false;
    for (const rawNode of nodes) {
      if (!rawNode.parentKey) continue;
      const rawParent = rawByKey.get(rawNode.parentKey);
      const entry = this.previous.get(rawNode.key);
      const parentEntry = this.previous.get(rawNode.parentKey);
      if (!rawParent || !entry?.id || !parentEntry?.id) continue;
      const liveNode = liveById.get(entry.id);
      const liveParent = liveById.get(parentEntry.id);
      if (!liveNode || !liveParent || liveParent.autoLayout) continue;
      if (![rawNode.x, rawNode.y, rawParent.x, rawParent.y, liveNode.x, liveNode.y, liveParent.x, liveParent.y].every(Number.isFinite)) continue;
      const expectedX = liveParent.x + (rawNode.x - rawParent.x);
      const expectedY = liveParent.y + (rawNode.y - rawParent.y);
      const dx = Math.round(expectedX - liveNode.x);
      const dy = Math.round(expectedY - liveNode.y);
      if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
        shiftSubtree(liveNode, dx, dy);
        dirty = true;
      }
    }
    if (dirty) {
      this.editor.setDoc({ ...liveDoc, nodes: nextNodes }, { commit: false });
      this.editor.requestRender?.();
    }
  }
  async flush() { await this.queue; }
  resizePreview(doc, width, height) {
    this.previewSize = { width, height };
    this.editor.setDoc({ ...doc, ...this.previewSize }, { commit: false });
  }
  discardPreview() {
    const doc = this.editor.getDocument?.() ?? this.editor.getDoc?.();
    if (doc?.canvasId !== this.canvasId) return;
    for (const { id } of [...this.previous.values()].reverse()) this.editor.removeNode(id);
    if (this.frameId && !this.targetFrameId) this.editor.removeNode(this.frameId);
    const current = this.editor.getDocument?.() ?? this.editor.getDoc?.();
    if (current && this.previewSize && this.originalSize &&
      current.width === this.previewSize.width && current.height === this.previewSize.height) {
      this.editor.setDoc({ ...current, ...this.originalSize }, { commit: false });
    }
    if (this.originalSelection) this.editor.selectExactly?.(this.originalSelection);
  }
  finish({ commit = true, discard = false } = {}) {
    if (this.finished) return;
    this.finished = true;
    clearAgentGeneratingFrame(this);
    this.authoring.finish();
    this.renderer.dispose();
    if (!this.started) return;
    try {
      if (discard) this.discardPreview();
    } finally {
      for (const restore of (this.restores || []).reverse()) restore();
      try { this.editor.endBatch?.(); }
      finally { this.release?.(); }
    }
    if (!commit || discard) return;
    if (this.canvasId && (this.editor.getDocument?.() ?? this.editor.getDoc?.())?.canvasId !== this.canvasId) return;
    if (this.editor.commit) this.editor.commit(this.commitName);
    else this.editor.commitEditorDocument?.({ message: this.commitName });
  }
}
