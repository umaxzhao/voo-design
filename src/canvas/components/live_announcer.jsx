import { useEffect, useState, useRef } from "react";
import PropTypes from "prop-types";

/**
 * Keep live-region text in first-appearance order and drop duplicates.
 * `previous` is the text order from the last render, `active` the current
 * messages: still-active texts keep their slot, new ones append, gone ones
 * leave. Pure so it can be pinned without a browser.
 */
export function orderLiveMessages(previous, active) {
  const unique = [];
  const seen = new Set();
  for (const message of active ?? []) {
    const text = String(message?.text ?? "").trim();
    if (!text || seen.has(text)) continue;
    seen.add(text);
    unique.push({ ...message, text });
  }
  const activeTexts = new Set(unique.map((message) => message.text));
  const order = (previous ?? []).filter((text) => activeTexts.has(text));
  for (const message of unique) {
    if (!order.includes(message.text)) order.push(message.text);
  }
  return order.map((text) => unique.find((message) => message.text === text));
}

/** Maintains that order across renders while the source notices change. */
export function useLiveMessages(active) {
  const key = (active ?? [])
    .map((message) => `${message.politeness ?? "polite"}:${String(message.text ?? "").trim()}`)
    .join("|");
  const [messages, setMessages] = useState(() => orderLiveMessages([], active));
  // `key` is the stable identity of the active set; the array itself is new
  // each render, so read the latest set through a ref instead of a dependency.
  const activeRef = useRef(active);
  activeRef.current = active;
  useEffect(() => {
    setMessages((previous) =>
      orderLiveMessages(previous.map((message) => message.text), activeRef.current),
    );
  }, [key]);
  return messages;
}

/**
 * The single announcement channel for a toast stack. Messages keep their
 * appearance order inside their politeness region, and identical text is
 * announced once.
 */
export function LiveAnnouncer({ messages }) {
  const polite = (messages ?? [])
    .filter((message) => message.politeness !== "assertive")
    .map((message) => message.text);
  const assertive = (messages ?? [])
    .filter((message) => message.politeness === "assertive")
    .map((message) => message.text);
  return (
    <>
      <div
        className="sr-only"
        role="status"
        aria-live="polite"
        aria-atomic="false"
        data-testid="live-announcer-polite"
      >
        {polite.join(". ")}
      </div>
      <div
        className="sr-only"
        role="alert"
        aria-live="assertive"
        aria-atomic="false"
        data-testid="live-announcer-assertive"
      >
        {assertive.join(". ")}
      </div>
    </>
  );
}

LiveAnnouncer.propTypes = {
  messages: PropTypes.arrayOf(
    PropTypes.shape({
      text: PropTypes.string.isRequired,
      politeness: PropTypes.oneOf(["polite", "assertive"]),
    }),
  ),
};
