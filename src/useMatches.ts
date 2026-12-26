import {
  useRef,
  useState,
  useEffect,
  type Dispatch,
  type SetStateAction,
  type RefObject,
} from "react";
import {
  autoLookup,
  editable,
  incomplete,
  emptyTitle,
  search,
  fill,
  bestMatch,
  type Result,
} from "./matching";
import { dispose, type Show, type Track } from "./library";
import { remember } from "./preferences";
import { library } from "./vault";

const same = (a: Track, b: Track) =>
  a.id === b.id &&
  a.title === b.title &&
  a.artist === b.artist &&
  a.album === b.album &&
  a.media.audio === b.media.audio &&
  a.media.cover === b.media.cover &&
  a.media.lyrics === b.media.lyrics;
// Apply only the five metadata fields. Never write an old copy of a layout,
// background, cue list or filename over edits made while waiting on a provider.
function merge(t: Track, m: Track): Track {
  const media = { ...t.media },
    paths = { ...t.paths };
  for (const k of ["lyrics", "cover"] as const) {
    if (m.media[k]) media[k] = m.media[k];
    else delete media[k];
    if (m.paths[k]) paths[k] = m.paths[k];
    else delete paths[k];
  }
  return {
    ...t,
    artist: m.artist,
    album: m.album,
    matched: m.matched,
    source: m.source,
    media,
    paths,
  };
}
type Undo = { id: string; before: Track; after: Track };
type State = { id: string; busy: boolean; note: string; hits: Result[] };
const idle: State = { id: "", busy: false, note: "", hits: [] };
export function useMatches(
  track: Track,
  latest: RefObject<Show>,
  set: Dispatch<SetStateAction<Show>>,
  mark: (value: boolean) => void,
  blocked: () => boolean,
  notify: (message: string) => void,
) {
  const uid = latest.current.uid;
  const key = (id: string, show = uid) => show + "/" + id;
  const current = key(track.id);
  const [state, update] = useState(idle),
    [online, network] = useState(autoLookup);
  const [undo, record] = useState<Undo>();
  const active = useRef(0),
    locked = useRef(blocked),
    timer = useRef<number | undefined>(undefined);
  locked.current = blocked;
  const visible = state.id === current ? state : idle;
  const cancel = () => {
    clearTimeout(timer.current);
    timer.current = undefined;
    active.current++;
    update(idle);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (undo && (current !== undo.id || !same(undo.after, track))) {
      if (
        undo.before.media.cover !== undo.after.media.cover &&
        undo.before.media.cover !== track.media.cover
      )
        dispose(undo.before.media.cover);
      record(undefined);
    }
  }, [current, track, undo]);
  async function run(
    items: Track[],
    show = uid,
    mode: "auto" | "batch" | "find" | "pick" = "auto",
    chosen?: Result,
  ) {
    if (!library.available) return;
    clearTimeout(timer.current);
    timer.current = undefined;
    const token = ++active.current,
      enabled = autoLookup();
    let count = 0;
    const batch = mode === "batch" || items.length > 1;
    for (const item of items) {
      if (token !== active.current || enabled !== autoLookup()) return;
      if (emptyTitle(item.title)) continue;
      const id = key(item.id, show);
      const base =
        mode === "pick" ||
        mode === "find" ||
        (item.matched && item.matched.title !== item.title)
          ? editable(item)
          : item;
      if (mode === "auto" && !incomplete(base)) continue;
      const alive = () => {
        const now = latest.current,
          t = now.tracks.find((v) => v.id === item.id);
        return (
          token === active.current &&
          enabled === autoLookup() &&
          now.uid === show &&
          (batch || now.selected === item.id) &&
          !locked.current() &&
          t &&
          same(t, item)
        );
      };
      const publish = (note: string, hits: Result[] = [], busy = false) => {
        if (token === active.current) update({ id, busy, note, hits });
      };
      publish("匹配中", chosen ? visible.hits : [], true);
      try {
        const hits = chosen
          ? visible.hits
          : await search(base, mode === "find", enabled);
        if (!alive()) {
          publish("");
          continue;
        }
        if (mode === "find") {
          publish(hits.length ? "" : "无结果", hits);
          continue;
        }
        const hit = chosen ?? bestMatch(base, hits);
        if (!hit) {
          publish(hits.length ? "核对版本" : enabled ? "无结果" : "离线", hits);
          continue;
        }
        const next = await fill(base, hit, !!chosen);
        if (!next) {
          publish("无可补项", hits);
          continue;
        }
        if (!alive()) {
          if (next.media.cover !== item.media.cover) dispose(next.media.cover);
          publish("");
          continue;
        }
        if (item.id === latest.current.selected) {
          if (undo && undo.before.media.cover !== item.media.cover)
            dispose(undo.before.media.cover);
          record({ id, before: item, after: next });
        } else if (item.media.cover !== next.media.cover)
          dispose(item.media.cover);
        set((prev) =>
          prev.uid !== show
            ? prev
            : {
                ...prev,
                tracks: prev.tracks.map((t) =>
                  same(t, item) ? merge(t, next) : t,
                ),
              },
        );
        mark(true);
        count++;
        publish(incomplete(next) ? "部分匹配" : "已补全", hits);
      } catch (e) {
        if (alive()) publish((e as Error).message || "匹配失败");
        else publish("");
      }
    }
    if (token === active.current) {
      update((v) => ({ ...v, busy: false }));
      if (mode === "batch") notify("补全 " + count + " 首");
    }
  }
  const schedule = (composing = false, immediate = false) => {
    cancel();
    if (composing || !library.available) return;
    timer.current = window.setTimeout(
      () => {
        timer.current = undefined;
        const now = latest.current;
        const t = now.tracks.find((v) => v.id === track.id);
        if (
          t &&
          now.uid === uid &&
          now.selected === track.id &&
          !locked.current()
        )
          void run([t]);
      },
      immediate ? 0 : 600,
    );
  };
  const flush = () => {
    if (timer.current !== undefined) schedule(false, true);
  };
  function titleChange(title: string, composing: boolean) {
    // A miss for a new title must never leave the previous automatic lyrics
    // or cover on stage. Hand edits and imported files survive title changes.
    if (
      !composing &&
      track.matched &&
      title.trim() !== track.matched.title.trim()
    ) {
      const clean = editable(track);
      if (clean.media.cover !== track.media.cover) dispose(track.media.cover);
      set((prev) => ({
        ...prev,
        tracks: prev.tracks.map((t) =>
          t.id === track.id ? { ...merge(t, clean), title } : t,
        ),
      }));
    } else {
      set((prev) => ({
        ...prev,
        tracks: prev.tracks.map((t) =>
          t.id === track.id ? { ...t, title } : t,
        ),
      }));
    }
    mark(true);
    schedule(composing);
  }
  return {
    ...visible,
    online,
    run,
    schedule,
    flush,
    cancel,
    titleChange,
    toggle: (value: boolean) => {
      cancel();
      remember("online", value);
      network(value);
    },
    find: () => void run([track], uid, "find"),
    pick: (hit: Result) => void run([track], uid, "pick", hit),
    batch: () => void run(latest.current.tracks, uid, "batch"),
    undo:
      undo?.id === current && same(track, undo.after)
        ? () => {
            cancel();
            if (track.media.cover !== undo.before.media.cover)
              dispose(track.media.cover);
            set((prev) => ({
              ...prev,
              tracks: prev.tracks.map((t) =>
                same(t, track) ? merge(t, undo.before) : t,
              ),
            }));
            mark(true);
            record(undefined);
          }
        : undefined,
  };
}
export type MatchController = ReturnType<typeof useMatches>;
