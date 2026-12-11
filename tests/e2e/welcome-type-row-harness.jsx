import React, { useState } from "react";
import "../../src/index.css";
import { createRoot } from "react-dom/client";
import WelcomePromptTypes from "../../src/canvas/components/welcome_dashboard/welcome_prompt_types.jsx";

const LABELS = {
  "welcome.pills.landing": "落地页",
  "welcome.pills.mobile": "移动应用",
  "welcome.pills.web": "Web 应用",
  "welcome.pills.poster": "海报",
  "welcome.pills.slides": "幻灯片",
  "welcome.pills.storyboard": "分镜",
  "welcome.pills.dashboard": "数据看板",
  "welcome.pills.other": "其他创意…",
};

/** Mount the real type row at full document width, as on the welcome page. */
export function mountTypeRowRegression() {
  const host = document.createElement("div");
  host.id = "type-row-regression";
  Object.assign(host.style, {
    width: "100%",
    padding: "8px",
    boxSizing: "border-box",
  });
  document.body.append(host);
  function Fixture() {
    const [active, setActive] = useState("landing");
    return React.createElement(WelcomePromptTypes, {
      t: (key) => LABELS[key] ?? key,
      activePill: active,
      onSelectPill: (id) => {
        host.dataset.selected = id;
        host.dataset.activations = String(Number(host.dataset.activations ?? 0) + 1);
        setActive(id);
      },
    });
  }
  createRoot(host).render(React.createElement(Fixture));
}
