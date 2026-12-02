import { CopyButton } from "@/components/copy-button";

/** A prompt to paste into the Claude app: the text in a read-only box and a button that copies it. */
export function PromptCopy({ value, label }: { value: string; label: string }) {
  return (
    <div className="flex items-stretch gap-2">
      <input readOnly value={value} aria-label={label} className="field-input mt-0 min-h-11 min-w-0 flex-1 text-sm" />
      <CopyButton value={value} label="Copy prompt" className="btn-ghost min-h-11" />
    </div>
  );
}
