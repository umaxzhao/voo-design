import { useRef } from "react";
import PropTypes from "prop-types";
import { Plus } from "lucide-react";
import EditorTooltip from "../editor_tooltip.jsx";

/** Composer image picker, disabled with an explanation for text-only models. */
export default function AgentAttachControl({ references, supported = true, message = "", t }) {
  const fileInputRef = useRef(null);
  if (!references) return null;
  const label = supported ? t("welcome.prompt.addAttachment") : message;
  return (
    <>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        multiple
        disabled={!supported}
        aria-label={label}
        className="sr-only"
        onChange={(event) => {
          void references.addFiles(event.target.files);
          event.target.value = "";
        }}
      />
      <EditorTooltip title={label} className="shrink-0">
      <button
        type="button"
        disabled={!supported}
        onClick={() => fileInputRef.current?.click()}
        aria-label={label}
        title={label}
        aria-disabled={!supported}
        className="flex size-8 shrink-0 items-center justify-center rounded-lg text-neutral-500 transition-colors hover:bg-white/[0.08] hover:text-neutral-200 disabled:cursor-not-allowed disabled:text-neutral-500 disabled:hover:bg-transparent"
      >
        <Plus size={15} />
      </button>
      </EditorTooltip>
    </>
  );
}

AgentAttachControl.propTypes = {
  references: PropTypes.object,
  supported: PropTypes.bool,
  message: PropTypes.string,
  t: PropTypes.func.isRequired,
};
