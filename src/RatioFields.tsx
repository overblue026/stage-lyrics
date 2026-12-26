import { useState } from "react";
import { shapes, validRatio } from "./aspect";

export function RatioFields({
  value,
  change,
  label = "画幅",
}: {
  value: string;
  change: (ratio: string) => void;
  label?: string;
}) {
  const [custom, edit] = useState(!shapes.includes(value));
  const [draft, set] = useState(value.split(":"));
  const ratio = draft.join(":");
  function submit() {
    if (validRatio(ratio)) change(ratio);
    else set(value.split(":"));
  }
  return (
    <div className="ratioFields">
      <select
        aria-label={label}
        value={custom ? "自定义" : value}
        onChange={(e) => {
          const v = e.target.value;
          edit(v === "自定义");
          if (v !== "自定义") {
            set(v.split(":"));
            change(v);
          } else set(value.split(":"));
        }}
      >
        {[...shapes, "自定义"].map((v) => (
          <option key={v}>{v}</option>
        ))}
      </select>
      {custom && (
        <div
          className="customRatio"
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) submit();
          }}
        >
          {draft.map((v, i) => (
            <input
              type="number"
              aria-label={i ? "画布高" : "画布宽"}
              min={1}
              max={99999}
              value={v}
              key={i}
              aria-invalid={!validRatio(ratio)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  e.currentTarget.blur();
                }
              }}
              onChange={(e) => {
                const parts = draft.map((n, j) =>
                  j === i ? e.target.value : n,
                );
                set(parts);
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}
