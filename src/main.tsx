import { renderTrack } from "./export/encode";
import { identify, protect } from "./matching";
import { useMatches } from "./useMatches";
import { library, materialize, switchTrack, unloaded } from "./vault";
import { initScale } from "./preferences";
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
  cue,
  type Cue,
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
function App({ start }: { start: Show }) {
  const [show, set] = useState(start);
  const latest = useRef(show);
  latest.current = show;
  const [admin, panel] = useState(false),
    [popup, detach] = useState<Window | null>(null);
  const [locked, lock] = useState(false),
    [black, blackout] = useState(false);
  const [note, notify] = useState(library.warning),
    [busy, processing] = useState(false),
    [dirty, mark] = useState(false);
  const [, paint] = useReducer((n) => n + 1, 0);
  const [draft, preview] = useState<Partial<Settings>>({});
  const current = show.tracks.findIndex((t) => t.id === show.selected);
  const track = show.tracks[current],
    s = { ...show.defaults, ...track.options, ...draft };
  type Step = {
    id: string;
    before: Partial<Settings>;
    after: Partial<Settings>;
  };
  const history = useRef<Step[]>([]);
  const future = useRef<Step[]>([]);
  useLayoutEffect(() => {
    preview({});
    history.current = [];
    future.current = [];
  }, [show.uid, track.id]);
  const first = useRef(!library.restored);
  const [storage, status] = useState(library.warning || "");
  const saved = useRef<Show | undefined>(undefined);
  useEffect(() => {
    if (!library.available) return;
    let done = false;
    const persist = () => {
      if (saved.current === show || done) return;
      done = true;
      status("正在保存…");
      library
        .save(show)
        .then(() => {
          saved.current = show;
          if (latest.current === show) {
            mark(false);
            status("已自动保存");
          }
        })
        .catch((e) => {
          done = false;
          status("保存失败");
          notify("自动保存失败 · " + e.message);
        });
    };
    const timer = setTimeout(persist, dirty ? 300 : 0);
    const leave = () => {
      if (document.hidden) persist();
    };
    document.addEventListener("visibilitychange", leave);
    window.addEventListener("pagehide", persist);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", leave);
      window.removeEventListener("pagehide", persist);
    };
  }, [show]);
  useEffect(() => {
    if (!library.available) return;
    const flush = async () => {
      try {
        await library.save(latest.current);
        await call("closedReady");
      } catch (e) {
        notify("退出前保存失败 · " + String(e));
        await call("closedReady", { failed: true }).catch(() => {});
      }
    };
    (window as any).__libraryReady = true;
    window.addEventListener("stage-save-exit", flush);
    return () => window.removeEventListener("stage-save-exit", flush);
  }, []);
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
    show.uid,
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
    const end = () => detach(null);
    const parentExit = () => popup?.close();
    popup?.addEventListener("pagehide", end);
    window.addEventListener("pagehide", parentExit);
    return () => {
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
      const t = latest.current.tracks.find((v) => v.id === track.id) ?? track;
      const config = { ...latest.current.defaults, ...t.options };
      display.postMessage({
        job: {
          s: config,
          track: renderTrack(t, config),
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
  }, [
    display,
    track.id,
    track.media,
    track.cues,
    s.backdrop,
    s.showCover,
    deck.duration,
    black,
  ]);
  useEffect(() => {
    if (display)
      display.postMessage({
        settings: s,
        title: track.title,
        artist: track.artist,
      });
  }, [display, show, draft]);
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
    preview({});
    const keys = (Object.keys(p) as (keyof Settings)[]).filter(
      (k) => (track.options[k] ?? show.defaults[k]) !== p[k],
    );
    if (!keys.length) return;
    const subset = (v: Partial<Settings>) =>
      Object.fromEntries(keys.map((k) => [k, v[k]]));
    const step: Step = {
      id: track.id,
      before: subset(track.options),
      after: subset(p),
    };
    history.current = [...history.current.slice(-39), step];
    future.current = [];
    patch({ options: { ...track.options, ...step.after } });
  }
  function replay(forward = false) {
    const step = (forward ? future : history).current.pop();
    if (!step || step.id !== track.id) return;
    (forward ? history : future).current.push(step);
    const options = {
      ...track.options,
      ...(forward ? step.after : step.before),
    };
    // If a field used to inherit its value, restore inheritance on undo.
    for (const k of Object.keys(options) as (keyof Settings)[])
      if (options[k] === undefined) delete options[k];
    preview({});
    patch({ options });
  }
  const undo = () => replay(),
    redo = () => replay(true);
  function select(i: number) {
    if (locked || busy || i < 0 || i >= show.tracks.length || i === current)
      return;
    match.cancel();
    notify("");
    if (!library.available) {
      set({ ...show, selected: show.tracks[i].id });
      return;
    }
    deck.hold();
    void operation(async () => {
      await library.save(show);
      set(await switchTrack(show, show.tracks[i].id));
    });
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
    match.cancel();
    const t = blank("新曲目 " + (show.tracks.length + 1));
    t.options.canvasRatio = s.canvasRatio;
    const tracks = show.tracks.slice();
    tracks.splice(current + 1, 0, t);
    change({ ...show, tracks, selected: t.id });
  }
  function remove() {
    if (
      show.tracks.length === 1 ||
      !confirm("从曲单移除《" + track.title + "》？本地文件会保留。")
    )
      return;
    const tracks = show.tracks.filter((t) => track !== t);
    Object.values(track.media).forEach(dispose);
    const selected = tracks[Math.min(current, tracks.length - 1)].id;
    void operation(async () =>
      change(await switchTrack({ ...show, tracks }, selected)),
    );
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
  const match = useMatches(
    track,
    latest,
    set,
    mark,
    () => busy || locked || deck.exporting,
    notify,
  );
  async function attach(k: Kind, file: File) {
    await operation(async () => {
      if (!accepts(k, file.name)) throw Error("文件扩展名不受支持");
      const m = await readMedia(k, file);
      dispose(track.media[k]);
      const options =
        k === "image" || k === "video"
          ? { ...track.options, backdrop: k }
          : track.options;
      const next: Track = {
        ...track,
        media: { ...track.media, [k]: { ...m, pending: true } },
        options,
        paths: {
          ...track.paths,
          [k]: (track.folder ? track.folder + "/" : "") + file.name,
        },
        ...(k === "lyrics" ? { source: "本地歌词" } : {}),
        ...(k === "cover" || k === "lyrics"
          ? { matched: protect(track, k) }
          : {}),
      };
      const loaded = k === "audio" ? await identify(next) : next;
      patch(loaded);
      if (k === "audio") {
        const duration = loaded.matched?.duration;
        if (duration && m.duration && Math.abs(duration - m.duration) > 2)
          notify("请核对版本");
        void match.run([loaded]);
      }
      notify("已载入 " + file.name);
    });
  }
  function addMedia(files: File[], replace?: Cue["id"]) {
    void operation(async () => {
      const media = { ...track.media },
        paths = { ...track.paths },
        cues = track.cues?.slice() ?? [];
      const created = [];
      try {
        for (const file of files) {
          const kind = accepts("video", file.name) ? "video" : "image";
          if (!accepts(kind, file.name))
            throw Error("不支持的背景格式 · " + file.name);
          const m = await readMedia(kind, file);
          created.push(m);
          const c = cue(kind),
            i = cues.findIndex((item) => item.id === replace);
          if (i < 0) cues.push(c);
          else {
            c.id = cues[i].id;
            cues[i] = { ...cues[i], kind };
          }
          media[c.id] = { ...m, pending: true };
          paths[c.id] = (track.folder ? track.folder + "/" : "") + file.name;
        }
      } catch (e) {
        created.forEach(dispose);
        throw e;
      }
      if (replace) dispose(track.media[replace]);
      patch({ cues, media, paths });
      notify("已载入 " + files.length + " 段背景");
    });
  }
  function restore(next: Show) {
    release(show);
    const imported = {
      ...next,
      name: next.dir?.name || "导入的演出",
      uid: crypto.randomUUID(),
    };
    set(imported);
    void match.run(imported.tracks, imported.uid);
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
    if (
      !library.available &&
      dirty &&
      !confirm("打开新文件夹将舍弃未保存的修改，继续吗？")
    )
      return;
    operation(async () => {
      await library.save(show);
      const imported = await loadShow(await directory());
      for (const [i, song] of imported.tracks.entries())
        imported.tracks[i] = await identify(
          song,
          !imported.base && !song.artist,
        );
      restore(imported);
    });
  }
  function manage(op: string, value: string) {
    return operation(async () => {
      if (op === "clean") {
        await library.save(show);
        const bytes = await library.prune();
        notify("已清理 " + (bytes / 1048576).toFixed(1) + " MB 未使用素材");
        return;
      }
      deck.hold();
      const next = await library.manage(show, op, value);
      if (next.tracks !== show.tracks) release(show);
      set(next);
      mark(false);
      notify("当前演出 · " + next.name);
    });
  }
  function save(copy = false) {
    operation(async () => {
      const folder = (!copy && show.dir) || (await directory());
      const tracks: Track[] = [];
      for (const t of show.tracks)
        tracks.push(unloaded(t) ? await materialize(t) : t);
      try {
        if (tracks.some((t) => Object.values(t.media).some((m) => m?.error)))
          throw Error("请先补齐缺失的素材");
        const next = await saveShow(
          {
            ...show,
            tracks,
            dir: copy ? undefined : show.dir,
            base: copy ? undefined : show.base,
          },
          folder,
        );
        if (!copy)
          set({
            ...next,
            tracks: next.tracks.map((t, i) =>
              tracks[i] === show.tracks[i]
                ? t
                : { ...t, media: show.tracks[i].media },
            ),
          });
        mark(false);
        notify("已保存至 " + next.dir?.name + " / playlist.json");
      } finally {
        tracks.forEach((t, i) => {
          if (t !== show.tracks[i]) Object.values(t.media).forEach(dispose);
        });
      }
    });
  }
  function importList(f: File) {
    if (dirty && !confirm("导入会替换当前配置，继续吗？")) return;
    operation(async () => {
      await library.save(show);
      const imported = await loadShow(show.dir, await f.text(), show);
      restore(await switchTrack(imported, imported.selected));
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
    history.current = [];
    future.current = [];
    if (name === "default") {
      const { offset, credits, canvasRatio, layouts, ...rest } = track.options;
      change({ ...show, defaults: { ...show.defaults, ...rest } });
      notify("已设为全局默认，保留各曲单独设置");
    }
    if (name === "reset") patch({ options: { canvasRatio: s.canvasRatio } });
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
      if (document.querySelector("dialog[open]") || e.defaultPrevented) return;
      if (
        admin &&
        !locked &&
        !busy &&
        !e.altKey &&
        (e.ctrlKey || e.metaKey) &&
        (e.code === "KeyZ" || e.code === "KeyY") &&
        !(e.target as HTMLElement).matches?.(
          "input:not([type=range]),textarea,[contenteditable]",
        )
      ) {
        e.preventDefault();
        if (!Object.keys(draft).length) replay(e.code === "KeyY" || e.shiftKey);
        return;
      }
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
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
            dirty,
            busy,
            select,
            move,
            add,
            remove,
            tune,
            preview,
            undo,
            canUndo: history.current.length > 0,
            redo: future.current.length ? redo : undefined,
            patch,
            attach,
            addMedia,
            match,
            action,
            folder,
            importList,
            exportList,
            save,
            manage,
            storage,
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
else {
  initScale();
  void library
    .start()
    .then((start) =>
      createRoot(document.getElementById("root")!).render(
        <App start={start} />,
      ),
    );
}
