import { useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Trash2,
  Plus,
  SkipForward,
  Replace,
} from "lucide-react";
import { type Cue, type Track, cue, types, dispose, clamp } from "./library";
import type { Transport } from "./transport";
import { PhotoButton } from "./Shows";
import { ios } from "./native";
export type AddMedia = (files: File[], replace?: Cue["id"]) => void;
type Props = {
  track: Track;
  patch: (v: Partial<Track>) => void;
  notify: (s: string) => void;
  deck: Transport;
  addMedia: AddMedia;
};
export function Sequence({ track, patch, notify, deck, addMedia }: Props) {
  const list = track.cues ?? [];
  const [active, select] = useState("");
  const index = Math.max(
      0,
      list.findIndex((c) => c.id === active),
    ),
    current = list[index];
  const total = (n: number) =>
    list.slice(0, n).reduce((n, c) => n + c.seconds, 0);
  const edit = (d: Partial<Cue>, at = index) =>
    patch({ cues: list.map((c, i) => (i === at ? { ...c, ...d } : c)) });
  const move = (a: number, b: number) => {
    if (a < 0 || b < 0 || b >= list.length || a >= list.length) return;
    const cues = list.slice();
    cues.splice(b, 0, ...cues.splice(a, 1));
    patch({ cues });
  };
  const change = (copy: boolean) => {
    const cues = list.slice(),
      media = { ...track.media },
      paths = { ...track.paths };
    const id = current.id,
      m = media[id];
    if (copy) {
      const next = cue(current.kind).id;
      cues.splice(index + 1, 0, { ...current, id: next });
      media[next] = {
        ...m,
        url: m?.file ? URL.createObjectURL(m.file) : m?.url,
      };
      paths[next] = paths[id];
      select(next);
    } else {
      dispose(m);
      delete media[id];
      delete paths[id];
      cues.splice(index, 1);
      select(cues[Math.min(index, cues.length - 1)]?.id ?? "");
    }
    patch({ cues, media, paths });
  };
  const at = (time: number) => {
    if (!index || !Number.isFinite(time)) return;
    const seconds = time - total(index - 1);
    if (seconds < 0.1) {
      notify("切换时刻需晚于上一段起点至少 0.1 秒");
      return;
    }
    edit({ seconds: Math.min(86400, +seconds.toFixed(3)) }, index - 1);
  };
  const input = (
    label: string,
    value: number,
    min: number,
    max: number,
    save: (n: number) => void,
  ) => (
    <label className="setting">
      {label}
      <input
        key={current.id + label + value}
        type="number"
        min={min}
        max={max}
        step="0.1"
        defaultValue={+value.toFixed(3)}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
        onBlur={(e) => {
          const n = e.target.valueAsNumber;
          e.target.value = String(+value.toFixed(3));
          if (Number.isFinite(n) && n !== +value.toFixed(3))
            save(clamp(n, min, max));
        }}
      />
    </label>
  );
  const picker = (replace?: Cue["id"]) => {
    const add = (f: File[]) => addMedia(f, replace);
    return (
      <>
        <label className="upload">
          {replace ? <Replace /> : <Plus />}
          {replace ? "替换此段" : "添加图片、动图或视频"}
          <input
            type="file"
            multiple={!replace}
            accept={ios ? undefined : types.image + "," + types.video}
            onChange={(e) => {
              const f = Array.from(e.target.files ?? []);
              if (f.length) add(f);
              e.target.value = "";
            }}
          />
        </label>
        <PhotoButton
          mode="mixed"
          multiple={!replace}
          take={add}
          notify={notify}
        />
      </>
    );
  };
  return (
    <div className="sequence">
      {picker()}
      <p>每段默认 8 秒，切换后用 1 秒淡入。点击片段可定位预览，拖动可排序。</p>
      <div className="cueList">
        {list.map((c, i) => (
          <button
            key={c.id}
            draggable
            aria-pressed={i === index}
            onDragStart={(e) =>
              e.dataTransfer.setData("text/stage-cue", String(i))
            }
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const src = e.dataTransfer.getData("text/stage-cue");
              if (src) move(Number(src), i);
            }}
            onClick={() => {
              select(c.id);
              deck.seek(
                Math.min(
                  deck.duration,
                  total(i) + Math.min(c.fade, c.seconds) / 2,
                ),
              );
            }}
          >
            <span>{+total(i).toFixed(2)}s</span>
            <b>{track.media[c.id]?.file?.name || "素材缺失"}</b>
            <small>{c.seconds}s</small>
          </button>
        ))}
      </div>
      {current && (
        <>
          <div className="row21">
            <button
              title="上移片段"
              disabled={!index}
              onClick={() => move(index, index - 1)}
            >
              <ArrowUp />
            </button>
            <button
              title="下移片段"
              disabled={index === list.length - 1}
              onClick={() => move(index, index + 1)}
            >
              <ArrowDown />
            </button>
            <button title="复制片段" onClick={() => change(true)}>
              <Copy />
            </button>
            <button title="删除片段" onClick={() => change(false)}>
              <Trash2 />
            </button>
          </div>
          {!!index && (
            <>
              {input("切换时刻（秒）", total(index), 0, 86400, at)}
              <button className="wide" onClick={() => at(deck.now())}>
                设为当前播放时刻
                <SkipForward />
              </button>
            </>
          )}
          {input("持续（秒）", current.seconds, 0.1, 86400, (seconds) =>
            edit({ seconds }),
          )}
          {input("淡入（秒）", current.fade, 0, 60, (fade) => edit({ fade }))}
          <label className="setting">
            裁切
            <select
              value={current.fit}
              onChange={(e) => edit({ fit: e.target.value as Cue["fit"] })}
            >
              <option value="cover">铺满</option>
              <option value="contain">完整显示</option>
            </select>
          </label>
          {(["zoom", "x", "y", "opacity"] as const).map((k, i) => (
            <label className="setting slider" key={k}>
              {["缩放", "水平位置", "垂直位置", "不透明度"][i]}
              <input
                type="range"
                min={i ? 0 : 100}
                max={i ? 100 : 300}
                value={current[k]}
                onChange={(e) => edit({ [k]: e.target.valueAsNumber })}
              />
              <output>{current[k]}%</output>
            </label>
          ))}
          {picker(current.id)}
        </>
      )}
    </div>
  );
}
