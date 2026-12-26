import { useState, useRef } from "react";
import { X } from "lucide-react";
import { clock, type Track } from "./library";
import { delta, hasLyrics, preview, type Result } from "./matching";
import { library } from "./vault";
import type { MatchController } from "./useMatches";
export function Matches({
  track,
  match: m,
}: {
  track: Track;
  match: MatchController;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [sample, set] = useState<{ result: Result; text: string }>();
  if (!library.available) return null;
  const mismatch = !!(
    track.matched?.duration &&
    track.media.audio?.duration &&
    Math.abs(track.matched.duration - track.media.audio.duration) > 2
  );
  const hint = mismatch ? "核对版本" : m.note;
  const open = () => {
    set(undefined);
    dialog.current?.showModal();
    if (!m.hits.length && !m.busy) m.find();
  };
  return (
    <>
      <div className="matchRow">
        <span role="status" className={mismatch ? "warn" : ""}>
          {hint}
        </span>
        {m.undo && (
          <button disabled={m.busy} onClick={m.undo}>
            撤销
          </button>
        )}
        <button aria-label="换版" onClick={open}>
          换版
        </button>
      </div>
      <details>
        <summary>匹配设置</summary>
        <label className="setting toggle">
          自动联网
          <input
            aria-label="导入后自动联网补全"
            type="checkbox"
            checked={m.online}
            onChange={(e) => m.toggle(e.target.checked)}
          />
        </label>
        <div className="tools">
          <button disabled={m.busy} onClick={() => void m.run([track])}>
            重新匹配
          </button>
          <button disabled={m.busy} onClick={m.batch}>
            批量补全
          </button>
        </div>
      </details>
      <dialog className="panel21 matches" ref={dialog}>
        <header>
          <h2>换版</h2>
          <button aria-label="关闭匹配" onClick={() => dialog.current?.close()}>
            <X />
          </button>
        </header>
        <div className="panelBody">
          <div className="matchRow">
            <strong>{track.title}</strong>
            <button disabled={m.busy} onClick={m.find}>
              刷新
            </button>
          </div>
          {(m.busy || !m.hits.length) && <p>{m.note || "先填歌名"}</p>}
          {m.hits.map((r, i) => (
            <div key={i} className="concert">
              <div>
                <b>
                  {r.title} · {r.artist}
                </b>
                <small>
                  {r.album} · {r.provider} {r.duration ? clock(r.duration) : ""}
                  {Number.isFinite(delta(track, r)) &&
                    " · 相差 " + delta(track, r).toFixed(1) + " 秒"}
                </small>
                {sample?.result === r && <p>{sample.text}</p>}
              </div>
              {hasLyrics(r) && (
                <button
                  onClick={async () => {
                    set({ result: r, text: "加载中" });
                    try {
                      const v = await preview(r);
                      set({ result: r, text: v.preview || "无结果" });
                    } catch {
                      set({ result: r, text: "加载失败" });
                    }
                  }}
                >
                  预览
                </button>
              )}
              <button
                className="primary"
                disabled={m.busy}
                onClick={() => {
                  m.pick(r);
                  dialog.current?.close();
                }}
              >
                选用
              </button>
            </div>
          ))}
        </div>
      </dialog>
    </>
  );
}
