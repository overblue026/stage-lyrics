import { channel as stageChannel, type StageChannel } from "./channel";
import { surface } from "./export/surface";
import {
  mobile,
  native,
  directory as localDirectory,
  call,
  exportConfig,
} from "./native";
import { createRoot } from "react-dom/client";
import { createPortal } from "react-dom";
import {
  useCallback,
  useReducer,
  useState,
  useRef,
  useEffect,
  useLayoutEffect,
} from "react";
import {
  initial,
  defaults,
  dispose,
  release,
  loadShow,
  saveShow,
  json,
  readMedia,
  blank,
  accepts,
  type Kind,
  type Show,
  type Track,
  type Settings,
} from "./library";
import { Stage } from "./Stage";
import { Transport } from "./transport";
import { Studio } from "./Studio";

const deck = new Transport();
const popText = "将独立舞台拖到扩展屏，在该窗口按 F 全屏。";
function fullscreen(win: Window) {
  const d = win.document;
  return d.fullscreenElement
    ? d.exitFullscreen()
    : d.documentElement.requestFullscreen();
}
function App() {
  const [show, set] = useState(initial);
  const [admin, panel] = useState(false),
    [popup, detach] = useState<Window | null>(null);
  const [locked, lock] = useState(false),
    [black, blackout] = useState(false);
  const [note, notify] = useState(""),
    [busy, processing] = useState(false),
    [dirty, mark] = useState(false);
  const [aspect, ratio] = useState(innerWidth / innerHeight);
  const [, paint] = useReducer((n) => n + 1, 0);
  const current = show.tracks.findIndex((t) => t.id === show.selected);
  const track = show.tracks[current],
    s = { ...show.defaults, ...track.options };
  const first = useRef(true);
  const open = useCallback(() => {
    panel(true);
    window.focus();
  }, []);
  useLayoutEffect(() => deck.subscribe(paint), []);
  useLayoutEffect(() => {
    deck.load(track, first.current);
    first.current = false;
  }, [
    track.id,
    track.media.audio?.url,
    track.media.audio?.error,
    track.media.audio?.url ? null : track.media.lyrics?.lines,
  ]);
  useLayoutEffect(() => {
    deck.audio.volume = Math.min(1, Math.max(0, s.volume / 100));
  }, [s.volume]);
  useEffect(() => {
    if (!dirty) return;
    function warn(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = true;
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  useEffect(() => {
    const w = popup ?? window;
    const resize = () => ratio(w.innerWidth / Math.max(1, w.innerHeight));
    const end = () => detach(null);
    const parentExit = () => popup?.close();
    resize();
    w.addEventListener("resize", resize);
    popup?.addEventListener("pagehide", end);
    window.addEventListener("pagehide", parentExit);
    return () => {
      w.removeEventListener("resize", resize);
      popup?.removeEventListener("pagehide", end);
      window.removeEventListener("pagehide", parentExit);
    };
  }, [popup]);
  const [display, mirror] = useState<StageChannel | null>(null);
  useEffect(() => {
    if (!mobile) return;
    window.__stageBack = () => {
      const dlg = document.querySelector("dialog[open]");
      if (dlg) dlg.dispatchEvent(new Event("cancel", { cancelable: true }));
      else if (admin) panel(false);
      else panel(true);
    };
  }, [admin]);
  useEffect(() => {
    if (!display) return;
    const disconnect = () => {
      display.close();
      mirror(null);
    };
    window.addEventListener("stage-disconnected", disconnect);
    const sync = () =>
      display.postMessage({
        sync: {
          time: deck.now(),
          phase: deck.phase,
          black,
          seekId: deck.seekId,
        },
      });
    const send = () => {
      display.postMessage({
        job: {
          s,
          track: { ...track, media: { ...track.media, audio: undefined } },
          duration: deck.duration,
        },
      });
      sync();
    };
    display.onmessage = ({ data }) => {
      if (data.boot) send();
      if (data.error) notify(data.error);
    };
    send();
    const timer = setInterval(sync, 40);
    return () => {
      clearInterval(timer);
      window.removeEventListener("stage-disconnected", disconnect);
    };
  }, [display, track, black, show]);
  function dual() {
    if (mobile) {
      if (display) {
        display.close();
        mirror(null);
        void call("unmirror");
        return;
      }
      const key = crypto.randomUUID(),
        b = stageChannel(key);
      mirror(b);
      call("mirror", { key }).catch((e) => {
        notify(e.message);
        mirror(null);
        b.close();
      });
      return;
    }
    if (popup) {
      popup.close();
      detach(null);
      notify("");
      return;
    }
    const w = window.open("", "_blank", "popup,width=1152,height=720");
    if (!w) {
      notify("请允许弹出窗口，然后再次打开独立舞台");
      return;
    }
    w.document.title = "Stage Lyrics · 舞台输出";
    w.document.documentElement.lang = "zh-CN";
    document
      .querySelectorAll("style,link[rel=stylesheet]")
      .forEach((node) => w.document.head.appendChild(node.cloneNode(true)));
    w.document.body.style.margin = "0";
    detach(w);
    notify(popText);
  }
  function hide() {
    if (!popup) panel(false);
    else popup.focus();
  }
  function change(next: Show) {
    set(next);
    mark(true);
  }
  function patch(p: Partial<Track>) {
    change({
      ...show,
      tracks: show.tracks.map((t, i) => (i === current ? { ...t, ...p } : t)),
    });
  }
  function tune(p: Partial<Settings>) {
    patch({ options: { ...track.options, ...p } });
  }
  function select(i: number) {
    if (locked || busy || i < 0 || i >= show.tracks.length || i === current)
      return;
    notify("");
    set({ ...show, selected: show.tracks[i].id });
  }
  function move(delta: number) {
    const to = current + delta;
    if (!show.tracks[to]) return;
    const tracks = [...show.tracks];
    tracks.splice(current, 1);
    tracks.splice(to, 0, track);
    change({ ...show, tracks });
  }
  function add() {
    const t = blank("新曲目 " + (show.tracks.length + 1));
    change({ ...show, tracks: [...show.tracks, t], selected: t.id });
  }
  function remove() {
    if (
      show.tracks.length === 1 ||
      !confirm("从曲单移除《" + track.title + "》？本地文件会保留。")
    )
      return;
    const tracks = show.tracks.filter((t) => track !== t);
    Object.values(track.media).forEach(dispose);
    change({
      ...show,
      tracks,
      selected: tracks[Math.min(current, tracks.length - 1)].id,
    });
  }
  async function operation(fn: () => Promise<void>) {
    if (locked || busy) return;
    processing(true);
    notify("");
    try {
      await fn();
    } catch (e) {
      const err = e as Error;
      if (err.name !== "AbortError")
        notify(
          "未完成 · " +
            (err.name === "NotAllowedError"
              ? "未获得文件权限，请选择其他文件夹或直接导入素材"
              : err.message),
        );
    } finally {
      processing(false);
    }
  }
  async function attach(k: Kind, file: File) {
    await operation(async () => {
      if (!accepts(k, file.name)) throw Error("文件扩展名不受支持");
      const m = await readMedia(k, file);
      dispose(track.media[k]);
      const options =
        k === "image" || k === "video"
          ? { ...track.options, backdrop: k }
          : track.options;
      patch({
        media: { ...track.media, [k]: { ...m, pending: true } },
        options,
        paths: {
          ...track.paths,
          [k]: (track.folder ? track.folder + "/" : "") + file.name,
        },
        ...(k === "audio" && track.title.startsWith("新曲目 ")
          ? { title: file.name.replace(/\.[^.]+$/, "") }
          : {}),
      });
      notify("已载入 " + file.name + " · 保存后可随文件夹复制");
    });
  }
  function restore(next: Show) {
    release(show);
    set(next);
    mark(false);
    notify("已载入 " + next.tracks.length + " 首歌曲");
  }
  function directory() {
    if (native) return localDirectory();
    if (!window.showDirectoryPicker)
      throw Error("请在桌面版 Chrome 或 Edge 打开，或单独导入素材");
    return window.showDirectoryPicker({
      mode: "readwrite",
      id: "stage-lyrics",
    });
  }
  function folder() {
    if (dirty && !confirm("打开新文件夹将舍弃未保存的修改，继续吗？")) return;
    operation(async () => restore(await loadShow(await directory())));
  }
  function save() {
    operation(async () => {
      const next = await saveShow(show, show.dir ?? (await directory()));
      set(next);
      mark(false);
      notify("已保存至 " + next.dir?.name + " / playlist.json");
    });
  }
  function importList(f: File) {
    if (dirty && !confirm("导入会替换当前配置，继续吗？")) return;
    operation(async () => {
      restore(await loadShow(show.dir, await f.text(), show));
      mark(true);
    });
  }
  function exportList() {
    if (native) {
      exportConfig(json(show)).catch((e) => notify(e.message));
      return;
    }
    const link = document.createElement("a");
    link.href = URL.createObjectURL(
      new Blob([json(show)], { type: "application/json" }),
    );
    link.download = "playlist.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 2000);
    notify("已导出配置 · 素材文件需随清单一起保存");
  }
  function action(name: string) {
    if (name === "default") {
      const { offset, credits, ...rest } = track.options;
      change({ ...show, defaults: { ...show.defaults, ...rest } });
      notify("已设为全局默认，保留各曲单独设置");
    }
    if (name === "reset") patch({ options: {} });
    if (name === "factory")
      change({
        ...show,
        defaults,
        tracks: show.tracks.map((t) =>
          t === track ? { ...t, options: {} } : t,
        ),
      });
  }
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (
        document.querySelector("dialog[open]") ||
        e.repeat ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        e.defaultPrevented
      )
        return;
      const field = e.target as HTMLElement;
      if (
        field.matches?.(
          "textarea,select,[contenteditable],input:not([type=range]):not([type=checkbox])",
        )
      ) {
        if (e.key === "Escape") field.blur();
        return;
      }
      if (
        e.code === "KeyS" ||
        (e.key === "Escape" && admin && !popup && !document.fullscreenElement)
      ) {
        if (popup) open();
        else panel(!admin);
        e.preventDefault();
        return;
      }
      if (!s.keys) return;
      if (e.code === "KeyF") {
        fullscreen((e.view as Window) ?? window).catch(() =>
          notify("请在舞台窗口按 F 全屏"),
        );
      } else if (e.code === "KeyB") blackout((b) => !b);
      else if (e.code === "Space" && !busy) {
        deck.toggle(s.delay);
      } else if (!locked && !busy && e.code === "KeyR") deck.reset();
      else if (
        !locked &&
        !busy &&
        (e.key === "ArrowRight" || e.key === "ArrowLeft")
      ) {
        if (field.matches?.(".studio input[type=range]") && !e.shiftKey) return;
        const d = e.key === "ArrowRight" ? 1 : -1;
        if (e.shiftKey) select(current + d);
        else deck.seek(deck.now() + d * 5);
      } else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", keys);
    popup?.addEventListener("keydown", keys);
    return () => {
      window.removeEventListener("keydown", keys);
      popup?.removeEventListener("keydown", keys);
    };
  });
  const stage = (
    <Stage
      track={track}
      s={s}
      deck={deck}
      locked={locked || busy}
      black={black}
      onStudio={open}
      onError={notify}
    />
  );
  return (
    <>
      {admin ? (
        <Studio
          {...{
            show,
            track,
            current,
            s,
            deck,
            locked,
            lock,
            black,
            blackout,
            aspect,
            dirty,
            busy,
            select,
            move,
            add,
            remove,
            tune,
            patch,
            attach,
            action,
            folder,
            importList,
            exportList,
            save,
            notify,
            note,
            dual,
            hide,
          }}
          external={!!popup || !!display}
        >
          {stage}
        </Studio>
      ) : (
        stage
      )}
      {popup && createPortal(stage, popup.document.body)}
    </>
  );
}
const query = new URLSearchParams(window.__stageIOS?.route || location.search);
const channel = query.get("surface");
if (channel) surface(channel, query.has("external"));
else createRoot(document.getElementById("root")!).render(<App />);
