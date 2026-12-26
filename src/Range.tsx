import { useLayoutEffect, useRef, useState } from "react";
import { limitOffset } from "./lyricTime";

type Props = {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  preview?: (value: number) => void;
  commit: (value: number) => void;
  begin?: () => void;
  end?: () => void;
};

// During a drag the browser owns the thumb. Coalesce costly stage updates,
// then commit the last input synchronously, including release outside the panel.
export function Range({
  label,
  value,
  min,
  max,
  step,
  unit,
  preview,
  commit,
  begin,
  end,
}: Props) {
  const [draft, set] = useState<number | null>(null);
  const drag = useRef<{ id: number; last?: number; frame?: number } | null>(
    null,
  );
  const latest = useRef({ commit, preview, end });
  latest.current = { commit, preview, end };
  function finish() {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    if (d.frame !== undefined) cancelAnimationFrame(d.frame);
    if (d.last !== undefined) latest.current.commit(d.last);
    latest.current.end?.();
    set(null);
  }
  useLayoutEffect(() => {
    window.addEventListener("blur", finish);
    return () => {
      window.removeEventListener("blur", finish);
      if (drag.current?.frame !== undefined)
        cancelAnimationFrame(drag.current.frame);
    };
  }, []);
  return (
    <label className="setting slider">
      <span>{label}</span>
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={draft ?? value}
        onPointerDown={(e) => {
          if (e.button !== 0 || drag.current) return;
          drag.current = { id: e.pointerId };
          e.currentTarget.setPointerCapture(e.pointerId);
          begin?.();
        }}
        onChange={(e) => {
          const v = e.currentTarget.valueAsNumber,
            d = drag.current;
          if (!d) {
            commit(v);
            return;
          }
          set(v);
          d.last = v;
          if (preview && d.frame === undefined)
            d.frame = requestAnimationFrame(() => {
              d.frame = undefined;
              if (d.last !== undefined && drag.current === d)
                latest.current.preview?.(d.last);
            });
        }}
        onLostPointerCapture={(e) => {
          if (drag.current?.id === e.pointerId) finish();
        }}
        onPointerUp={(e) => {
          if (drag.current?.id === e.pointerId) finish();
        }}
        onPointerCancel={finish}
        onBlur={finish}
      />
      <output>
        {draft ?? value}
        {unit}
      </output>
    </label>
  );
}
export function Calibration({
  value,
  commit,
}: {
  value: number;
  commit: (n: number) => void;
}) {
  const [draft, set] = useState<string | null>(null);
  const adjust = (v: number) => {
    set(null);
    if (Number.isFinite(v)) commit(limitOffset(v));
  };
  return (
    <div className="calibrate">
      <div className="offsetInput">
        <span>− 延后</span>
        <input
          aria-label="偏移毫秒"
          type="text"
          inputMode="text"
          value={draft ?? String(value)}
          onChange={(e) => {
            if (/^[+-]?\d{0,6}$/.test(e.target.value)) set(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") set(null);
          }}
          onBlur={() => {
            if (draft !== null && /^[+-]?\d+$/.test(draft)) adjust(+draft);
            else set(null);
          }}
        />
        <span>提前 ＋</span>
      </div>
      <div className="nudge">
        {[-100, -10, 0, 10, 100].map((n) => (
          <button key={n} onClick={() => adjust(n ? value + n : 0)}>
            {n ? (n > 0 ? "+" : "−") + Math.abs(n) : "归零"}
          </button>
        ))}
      </div>
    </div>
  );
}
