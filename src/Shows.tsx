import { useRef, useState, useEffect } from "react";
import {
  Library,
  Copy,
  Pencil,
  Trash2,
  Check,
  Plus,
  X,
  FolderOutput,
  FolderOpen,
  HardDrive,
  Type,
  Image,
} from "lucide-react";
import { library } from "./vault";
import { type Show } from "./library";
import { ios, mobile, photos } from "./native";
import { scales, preference, defaultScale, setScale } from "./preferences";

export function SizePreference() {
  const [size, display] = useState(preference("scale", defaultScale));
  useEffect(() => {
    const sync = () => display(preference("scale", defaultScale));
    window.addEventListener("scale-change", sync);
    return () => window.removeEventListener("scale-change", sync);
  }, []);
  if (mobile) return null;
  return (
    <>
      <h3>这台电脑</h3>
      <label className="setting">
        <Type size={16} />
        界面文字大小
        <select
          aria-label="界面文字大小"
          value={size}
          onChange={(e) => setScale(Number(e.target.value))}
        >
          {scales.map((n) => (
            <option key={n} value={n}>
              {n}%
            </option>
          ))}
        </select>
      </label>
      <p>Ctrl + / − 调整文字，Ctrl 0 恢复默认。舞台字号单独设置。</p>
    </>
  );
}
export function Shows({
  show,
  status,
  save,
  manage,
  disabled,
  folder,
}: {
  show: Show;
  status: string;
  save: (copy?: boolean) => void;
  manage: (op: string, value: string) => Promise<void>;
  disabled: boolean;
  folder: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [op, set] = useState("");
  const [name, rename] = useState("");
  const [busy, lock] = useState(false);
  const [error, say] = useState("");
  const edit = (type: string, n = "") => {
    set(type);
    rename(n);
    say("");
  };
  const action = async (type: string, v: string) => {
    if (busy || disabled) return;
    lock(true);
    try {
      await manage(type, v);
      ref.current?.close();
      edit("");
    } finally {
      lock(false);
    }
  };
  if (!library.available) return null;
  const stored = Object.entries(library.index.shows);
  const list = stored.filter(([uid]) => uid !== show.uid);
  return (
    <>
      <button
        className="collection"
        disabled={disabled}
        onClick={() => {
          edit("");
          ref.current?.showModal();
        }}
        title="我的演出"
        aria-label="我的演出"
      >
        <Library />
        <span>
          <b>{show.name}</b>
          <small>{status || "我的演出"}</small>
        </span>
        <span>切换</span>
      </button>
      <dialog className="panel21 shows" aria-label="我的演出" ref={ref}>
        <header>
          <Library />
          <h2>我的演出</h2>
          <button
            aria-label="关闭曲单管理"
            onClick={() => ref.current?.close()}
          >
            <X />
          </button>
        </header>
        <div className="panelBody">
          <p className="hint">
            各场演出单独保存设置，音频、封面和背景素材共用一份。
          </p>
          <div className="concert current">
            <Check />
            <div>
              <b>{show.name}</b>
              <small>当前演出 · {show.tracks.length} 首</small>
            </div>
            <button title="重命名" onClick={() => edit("rename", show.name)}>
              <Pencil />
            </button>
            <button
              title="复制演出"
              onClick={() => edit("copy", show.name + " 副本")}
            >
              <Copy />
            </button>
          </div>
          {list.map(([id, s]) => (
            <div key={id} className="concert">
              <button onClick={() => action("open", id)}>
                <span>
                  <b>{s.name}</b>
                  <small>{s.list.tracks.length} 首</small>
                </span>
              </button>
              <button
                title={"删除 " + s.name}
                onClick={() => {
                  if (
                    confirm("移除演出《" + s.name + "》？共享的素材仍会保留。")
                  )
                    void action("delete", id);
                }}
              >
                <Trash2 />
              </button>
            </div>
          ))}
          {op ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!name.trim()) {
                  say("请填写演出名称");
                  return;
                }
                void action(op, name.trim());
              }}
            >
              <input
                autoFocus
                aria-label="演出名称"
                value={name}
                maxLength={80}
                placeholder="演出名称"
                onChange={(e) => rename(e.target.value)}
              />
              <button type="submit" className="primary" disabled={busy}>
                {op === "rename"
                  ? "保存名称"
                  : op === "copy"
                    ? "确认复制"
                    : "创建"}
              </button>
              <button type="button" onClick={() => edit("")}>
                取消
              </button>
            </form>
          ) : (
            <div className="row21">
              <button className="primary" onClick={() => edit("new")}>
                <Plus />
                新建演出
              </button>
              <button
                onClick={() => {
                  ref.current?.close();
                  folder();
                }}
              >
                <FolderOpen />
                导入演出
              </button>
              <button
                onClick={() => {
                  ref.current?.close();
                  save(true);
                }}
              >
                <FolderOutput />
                导出完整文件夹
              </button>
            </div>
          )}
          {error && <p>{error}</p>}
          <button
            className="clean"
            onClick={() => {
              if (
                confirm(
                  "清理所有演出都不再使用的应用内素材？原始文件不受影响。",
                )
              )
                void action("clean", "");
            }}
          >
            <HardDrive />
            清理未使用的素材
          </button>
        </div>
      </dialog>
    </>
  );
}
export function PhotoButton({
  mode,
  multiple = false,
  take,
  notify,
}: {
  mode: "image" | "video" | "mixed";
  multiple?: boolean;
  take: (f: File[]) => void;
  notify: (s: string) => void;
}) {
  const [busy, set] = useState(false);
  if (!ios) return null;
  return (
    <button
      className="wide photo"
      disabled={busy}
      onClick={async () => {
        set(true);
        try {
          const items = await photos(mode, multiple);
          if (items.length) take(items);
        } catch (e) {
          notify("照片导入失败 · " + String(e));
        } finally {
          set(false);
        }
      }}
    >
      <Image size={17} />
      {busy ? "正在导入…" : multiple ? "从照片图库多选" : "从照片图库选择"}
    </button>
  );
}
