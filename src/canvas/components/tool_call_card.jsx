import { useState } from "react";
import PropTypes from "prop-types";
import { Ban, Check, ChevronDown, ChevronRight, Circle, LoaderCircle, X } from "lucide-react";
import { useI18n } from "../use_i18n.js";
import { useUserStore } from "../store/user_store.js";
import { guestHintKey, guestHintNeedsAccount, guestHintNeedsModelSettings } from "./agent-panel/guest_hints.js";
import { openSignIn } from "./agent-panel/sign_in.js";
import { openAgentModelSettings } from "./agent-panel/model-settings.js";

const STATUS_ICON = {
  in_progress: LoaderCircle,
  completed: Check,
  failed: X,
  cancelled: Ban,
};
const STATUS_CLASS = {
  in_progress: "text-[#E5B2FF]",
  completed: "text-mint",
  failed: "text-rose-400",
  cancelled: "text-neutral-500",
};

/** Error codes the assistant and its tools raise, mapped to message keys. */
const KNOWN_ERRORS = new Set([
  "agentNoEditor",
  "agentNoImageModel",
  "agentNotConfigured",
  "agentHttpError",
  "agentStepLimit",
  "generateImageFailed",
  "generateImageTimeout",
  "generateImageNoResult",
  "providerNotConfigured",
  "toolFailed",
  "needsDesktopApp",
  "extensionNotLinked",
  "loginRequired",
  "composerMissing",
  "chromeLaunchFailed",
  "timeout",
  "noImages",
]);

/** Readable text for a known error code; anything else is shown as it came. */
function errorText(t, error) {
  if (typeof error === "string" && KNOWN_ERRORS.has(error)) return t(`agent.error.${error}`);
  return typeof error === "string" ? error : JSON.stringify(error, null, 2);
}

/** One tool call from the assistant: name, status, and expandable arguments and result. */
export default function ToolCallCard({ call }) {
  const { t } = useI18n();
  const signedIn = useUserStore((state) => Boolean(state.user?.isLoggedIn));
  const [expanded, setExpanded] = useState(false);
  const failed = call.status === "failed";
  const running = call.status === "in_progress";
  const StatusIcon = STATUS_ICON[call.status] ?? Circle;

  return (
    <div
      className={`relative rounded-xl px-3 py-2 text-[12px] ${
        failed ? "bg-rose-500/10 text-rose-400" : "bg-white/[0.035] text-neutral-300"
      }`}
    >
      {running && (
        <span
          data-testid="tool-call-generating-border"
          aria-hidden="true"
          className="voo-generating-border voo-generating-border-thin pointer-events-none absolute inset-0 rounded-xl"
        />
      )}
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((value) => !value)}
        className="flex w-full items-center gap-2 text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#E5B2FF]/50"
      >
        <span className={`flex size-4 shrink-0 items-center justify-center ${STATUS_CLASS[call.status] ?? "text-neutral-500"}`} aria-hidden="true">
          <StatusIcon size={13} aria-hidden="true" className={call.status === "in_progress" ? "animate-spin" : undefined} />
        </span>
        <span className="flex-1 truncate">{call.name}</span>
        {expanded ? <ChevronDown size={13} className="shrink-0 text-neutral-500" aria-hidden="true" /> : <ChevronRight size={13} className="shrink-0 text-neutral-500" aria-hidden="true" />}
      </button>
      {call.statusLine && (
        <p className="mt-1 pl-5 text-[11px] text-neutral-400">{call.statusLine}</p>
      )}
      {/* The next step stays visible while the card is collapsed. */}
      {!signedIn && call.error && guestHintKey(call.error) ? (
        <div className="mt-1 flex flex-wrap items-center gap-2 pl-5">
          <p data-testid="tool-call-guest-hint" className="min-w-0 text-[11px] text-amber-300/80">
            {t(guestHintKey(call.error))}
          </p>
          {guestHintNeedsAccount(call.error) ? (
            <button
              type="button"
              data-testid="tool-call-signin-btn"
              onClick={() => openSignIn()}
              className="shrink-0 rounded-lg bg-white px-2.5 py-1 text-[11px] font-medium text-black transition-opacity hover:opacity-90"
            >
              {t("credits.signInToContinue")}
            </button>
          ) : null}
          {guestHintNeedsModelSettings(call.error) ? (
            <button
              type="button"
              data-testid="tool-call-model-settings-btn"
              onClick={() => openAgentModelSettings()}
              className="shrink-0 rounded-lg bg-white/10 px-2.5 py-1 text-[11px] text-neutral-200 transition-colors hover:bg-white/20"
            >
              {t("settings.title")}
            </button>
          ) : null}
        </div>
      ) : null}
      {expanded && (
        <div className="mt-2 flex flex-col gap-2">
          <Section label={t("agent.system.arguments")} value={call.arguments} />
          {call.result !== undefined && (
            <Section label={t("agent.system.result")} value={call.result} />
          )}
          {call.error && (
            <Section label={t("agent.system.error")} value={errorText(t, call.error)} />
          )}
        </div>
      )}
    </div>
  );
}

function Section({ label, value }) {
  return (
    <div>
      <span className="text-[11px] text-neutral-400">{label}</span>
      <pre className="mt-1 overflow-x-auto whitespace-pre-wrap rounded-lg bg-[#0c0c0c] p-2 text-[11px] text-neutral-300">
        {typeof value === "string" ? value : JSON.stringify(value, null, 2)}
      </pre>
    </div>
  );
}

ToolCallCard.propTypes = {
  call: PropTypes.shape({
    name: PropTypes.string.isRequired,
    status: PropTypes.string.isRequired,
    arguments: PropTypes.any,
    statusLine: PropTypes.string,
    result: PropTypes.any,
    error: PropTypes.any,
  }).isRequired,
};

Section.propTypes = {
  label: PropTypes.string.isRequired,
  value: PropTypes.any,
};
