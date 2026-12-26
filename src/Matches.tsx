import { useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { type Track, clock, dispose } from "./library";
import {
  type Result,
  search,
  fill,
  preview,
  autoLookup,
  delta,
} from "./matching";
import { remember } from "./preferences";
import { library } from "./vault";
export function Matches({
  track,
  patch,
  notify,
  batch,
}: {
  track: Track;
  patch: (d: Partial<Track>) => void;
  notify: (msg: string) => void;
  batch: () => void;
}) {
  const [online, set] = useState(autoLookup);
  const [hits, found] = useState<Result[]>([]);
  const [busy, working] = useState(false),
    [note, say] = useState("");
  const ref = useRef<HTMLDialogElement>(null);
  const gen = useRef(0),
    latest = useRef(track);
  latest.current = track;
  if (!library.available) return null;
  const find = async () => {
    const id = ++gen.current;
    found([]);
    say("正在查找逐字歌词、同步歌词和专辑资料…");
    working(true);
    ref.current?.showModal();
    try {
      const list = await search(track, true);
      if (id !== gen.current) return;
      found(list);
      say(
        list.length
          ? "选择版本后只补空缺，您填写的资料会保留。"
          : "未找到相符版本，可调整歌名和歌手重试。",
      );
    } catch (e) {
      if (id === gen.current) say((e as Error).message);
    } finally {
      if (id === gen.current) working(false);
    }
  };
  const pick = async (r: Result, apply: boolean) => {
    const id = gen.current;
    working(true);
    say(apply ? "正在补全…" : "正在读取歌词预览…");
    try {
      const hit = await preview(r);
      if (id !== gen.current) return;
      found((list) => list.map((h) => (h === r ? hit : h)));
      if (!apply) {
        say("请对照时长、版本和歌词后选择。");
        return;
      }
      const t = latest.current;
      const next = await fill(t, [hit], true);
      if (id !== gen.current || t !== latest.current) {
        if (next.media.cover !== t.media.cover) dispose(next.media.cover);
        say("曲目信息有变化，请重新核对。");
        return;
      }
      if (
        next.media.cover === t.media.cover &&
        next.media.lyrics === t.media.lyrics &&
        t.album === next.album &&
        t.artist === next.artist
      ) {
        say("此版本没有可补充的空缺。已有歌词或封面可通过选择文件替换。");
        return;
      }
      patch(next);
      ref.current?.close();
      notify("已补全 · " + r.provider);
    } catch (e) {
      say("匹配失败 · " + (e as Error).message);
    } finally {
      working(false);
    }
  };
  return (
    <>
      <button className="wide" onClick={find}>
        <Search size={16} />
        联网查找歌词与专辑
      </button>
      <label className="setting toggle">
        导入后自动联网补全
        <input
          type="checkbox"
          checked={online}
          onChange={(e) => {
            set(e.target.checked);
            remember("online", e.target.checked);
          }}
        />
      </label>
      <p>
        优先读取本机标签和素材。联网仅查询歌曲资料，在本机比对时长，音频留在设备上。
        {track.source && "歌词来自 " + track.source}
      </p>
      {online && (
        <button className="wide" onClick={batch}>
          补全整套演出中的空缺
        </button>
      )}
      <dialog
        ref={ref}
        className="panel21 matches"
        onClose={() => {
          gen.current++;
        }}
      >
        <header>
          <Search />
          <h2>匹配版本</h2>
          <button aria-label="关闭匹配" onClick={() => ref.current?.close()}>
            <X />
          </button>
        </header>
        <div className="panelBody">
          <strong>
            {track.title} · {track.artist || "未知歌手"} ·{" "}
            {clock(track.media.audio?.duration ?? 0)}
          </strong>
          <p className="hint">{note}</p>
          {hits.map((r, i) => (
            <div key={i} className="concert">
              <div>
                <b>
                  {r.title} · {r.artist}
                </b>
                <small>
                  {r.provider} {r.album} ·{" "}
                  {r.duration
                    ? (r.raw ? "歌词至 " : "") + clock(r.duration)
                    : "待核时长"}
                  {Number.isFinite(delta(track, r)) &&
                    " · 相差 " + delta(track, r).toFixed(1) + " 秒"}
                </small>
                {r.preview && <p>{r.preview}</p>}
              </div>
              {!r.preview && (r.raw || r.text) && (
                <button disabled={busy} onClick={() => pick(r, false)}>
                  预览
                </button>
              )}
              <button
                className="primary"
                disabled={busy}
                onClick={() => pick(r, true)}
              >
                补全
              </button>
            </div>
          ))}
        </div>
      </dialog>
    </>
  );
}
