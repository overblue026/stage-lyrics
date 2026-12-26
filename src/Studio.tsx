import { Matches } from "./Matches";
import { Sequence, type AddMedia } from "./Sequence";
import { ios } from "./native";
import { LayoutButton } from "./Editor";
import { ExportButton } from "./export/ExportDialog";
import { useState, useEffect, useRef, type ReactNode } from "react";
import {
  AudioLines,
  ArrowUp,
  ArrowDown,
  FolderOpen,
  Save,
  Plus,
  MonitorUp,
  MonitorOff,
  Maximize,
  LockKeyhole,
  LockKeyholeOpen,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  RotateCcw,
  Trash2,
  Settings2,
  MicVocal,
  Image,
  LayoutGrid,
  Music,
  Upload,
  Download,
  FileMusic,
  Volume2,
  X,
  Square,
  Disc3,
  ChevronRight,
  Keyboard,
  Check,
  SunMoon,
  Clapperboard,
  FileText,
  AlertCircle,
} from "lucide-react";
import {
  type Kind,
  type Track,
  type Show,
  type Settings,
  names,
  types,
  words,
  clock,
} from "./library";
import { statusText, type Transport } from "./transport";
import { Progress } from "./Stage";
import "./studio.css";
import { SizePreference, Shows, PhotoButton } from "./Shows";
import "./upgrade.css";

type Props = {
  show: Show;
  track: Track;
  current: number;
  s: Settings;
  deck: Transport;
  locked: boolean;
  black: boolean;
  external: boolean;
  aspect: number;
  dirty: boolean;
  busy: boolean;
  note: string;
  children: ReactNode;
  select: (i: number) => void;
  move: (i: number) => void;
  add: () => void;
  remove: () => void;
  tune: (d: Partial<Settings>) => void;
  patch: (p: Partial<Track>) => void;
  attach: (k: Kind, f: File) => void;
  addMedia: AddMedia;
  batch: () => void;
  action: (name: string) => void;
  folder: () => void;
  save: (copy?: boolean) => void;
  manage: (op: string, value: string) => Promise<void>;
  storage: string;
  importList: (f: File) => void;
  exportList: () => void;
  notify: (s: string) => void;
  dual: () => void;
  hide: () => void;
  lock: (b: boolean) => void;
  blackout: (b: boolean) => void;
};
const tabs = [
  ["曲目", Music],
  ["布局", LayoutGrid],
  ["歌词", MicVocal],
  ["背景", Image],
  ["结束", Clapperboard],
  ["其他", Settings2],
] as const;
function SelectFile({
  children,
  accept,
  take,
}: {
  children: ReactNode;
  accept: string;
  take: (file: File) => void;
}) {
  return (
    <label className="upload">
      {children}
      <input
        type="file"
        accept={ios ? undefined : accept}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) take(f);
          e.target.value = "";
        }}
      />
    </label>
  );
}
function Inspector({ p, tab }: { p: Props; tab: number }) {
  const { s, track, tune, patch } = p;
  const slider = (
    label: string,
    k: keyof Settings,
    a: number,
    b: number,
    step = 1,
    unit = "%",
  ) => (
    <label className="setting slider">
      {label}
      <input
        aria-label={label}
        type="range"
        min={a}
        max={b}
        step={step}
        value={Number(s[k])}
        onChange={(e) => tune({ [k]: e.target.valueAsNumber })}
      />
      <output>
        {s[k]}
        {unit}
      </output>
    </label>
  );
  const toggle = (label: string, k: keyof Settings) => (
    <label className="setting toggle">
      {label}
      <input
        aria-label={label}
        type="checkbox"
        checked={Boolean(s[k])}
        onChange={(e) => tune({ [k]: e.target.checked })}
      />
    </label>
  );
  const menu = (
    label: string,
    k: keyof Settings,
    map: Record<string, string>,
  ) => (
    <label className="setting">
      {label}
      <select
        aria-label={label}
        value={String(s[k])}
        onChange={(e) => tune({ [k]: e.target.value })}
      >
        {Object.entries(map).map(([v, l]) => (
          <option value={v} key={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );
  const color = (label: string, k: keyof Settings) => (
    <label className="setting">
      {label}
      <input
        type="color"
        value={String(s[k])}
        onChange={(e) => tune({ [k]: e.target.value })}
      />
    </label>
  );
  const field = (label: string, k: "title" | "artist" | "album") => (
    <label className="setting">
      {label}
      <input
        type="text"
        value={track[k]}
        placeholder="未填写"
        onChange={(e) => patch({ [k]: e.target.value })}
      />
    </label>
  );
  const file = (k: Kind) => (
    <>
      <SelectFile accept={types[k]} take={(f) => p.attach(k, f)}>
        {k === "audio" ? (
          <FileMusic />
        ) : k === "lyrics" ? (
          <FileText />
        ) : (
          <Image />
        )}
        <span>
          {names[k]}
          <small>
            {track.media[k]?.error ??
              track.paths[k]?.split("/").pop() ??
              "选择本地文件"}
          </small>
        </span>
        <Upload />
      </SelectFile>
      {(k === "cover" || k === "image" || k === "video") && (
        <PhotoButton
          mode={k === "video" ? "video" : "image"}
          take={([f]) => p.attach(k, f)}
          notify={p.notify}
        />
      )}
    </>
  );
  const lines = track.media.lyrics?.lines;
  const isWord = lines?.some((l) => l.words.length > 1);
  return (
    <div className="settings">
      {tab === 0 && (
        <>
          <h3>歌曲信息</h3>
          {field("歌曲名称", "title")}
          {field("歌手", "artist")}
          {field("专辑", "album")}
          <h3>本地素材</h3>
          {file("audio")}
          {file("lyrics")}
          {file("cover")}
          {lines && (
            <div className="chips">
              <span>{isWord ? "逐字" : "逐行"}</span>
              <span>{lines.filter((l) => !l.isBG).length} 行</span>
              {lines.some((l) => l.isDuet) && <span>双声部</span>}
              <span>{lines.filter((l) => l.isBG).length} 处和声</span>
            </div>
          )}
          <Matches
            track={track}
            patch={patch}
            batch={p.batch}
            notify={p.notify}
          />
          <h3>管理曲单</h3>
          <div className="tools">
            <button onClick={() => p.move(-1)} disabled={!p.current}>
              <ArrowUp />
              上移
            </button>
            <button
              onClick={() => p.move(1)}
              disabled={p.current === p.show.tracks.length - 1}
            >
              <ArrowDown />
              下移
            </button>
            <button onClick={p.remove} disabled={p.show.tracks.length === 1}>
              <Trash2 />
              移除
            </button>
          </div>
        </>
      )}
      {tab === 1 && (
        <>
          <LayoutButton
            s={s}
            track={track}
            deck={p.deck}
            tune={tune}
            aspect={p.aspect}
          />
          <h3>画面预设</h3>
          <div className="tools presets">
            <button
              onClick={() =>
                tune({
                  showCover: true,
                  backdrop: "flow",
                  bar: "cover",
                  layout: "auto",
                })
              }
            >
              <Disc3 />
              经典
            </button>
            <button
              onClick={() =>
                tune({
                  showCover: false,
                  position: "right",
                  backdrop: "video",
                  bar: "hidden",
                  width: 46,
                })
              }
            >
              <MonitorUp />
              舞台
            </button>
            <button
              onClick={() =>
                tune({
                  showCover: false,
                  position: "center",
                  width: 70,
                  bar: "hidden",
                })
              }
            >
              <Maximize />
              沉浸
            </button>
          </div>
          <h3>画面布局</h3>
          {toggle("展示封面和歌曲信息", "showCover")}
          {menu("屏幕方向", "layout", {
            auto: "自适应",
            horizontal: "左右",
            vertical: "上下",
          })}
          {slider("安全边距", "margin", 4, 16)}
          {s.showCover ? (
            slider("封面尺寸", "coverSize", 70, 115)
          ) : (
            <>
              {menu("歌词位置", "position", {
                right: "右侧",
                center: "居中",
                left: "左侧",
              })}
              {slider("歌词宽度", "width", 30, 90)}
            </>
          )}
          {toggle("歌词文字居中", "centerText")}
          <h3>进度条</h3>
          {menu("所在位置", "bar", {
            cover: s.showCover ? "封面下方" : "跟随歌词",
            lyrics: "歌词下方",
            hidden: "隐藏",
          })}
          {s.bar !== "hidden" && (
            <>
              {slider("粗细", "barHeight", 2, 12, 1, "")}
              {slider("不透明度", "barOpacity", 20, 100)}
              {color("进度颜色", "barColor")}
              {toggle("时间标记", "times")}
              {toggle("舞台可拖动", "seek")}
            </>
          )}
        </>
      )}
      {tab === 2 && (
        <>
          <h3>时间校准</h3>
          {slider("歌词偏移", "offset", -5000, 5000, 10, " ms")}
          <div className="tools">
            <button onClick={() => tune({ offset: s.offset - 10 })}>
              −10 ms
            </button>
            <button onClick={() => tune({ offset: 0 })}>归零</button>
            <button onClick={() => tune({ offset: s.offset + 10 })}>
              +10 ms
            </button>
          </div>
          <p>正值让歌词提前，负值让歌词延后。</p>
          <h3>声部与排版</h3>
          {toggle("双声部左右对齐", "duet")}
          {toggle("背景和声", "harmony")}
          {s.harmony && slider("和声字号", "harmonySize", 40, 90)}
          {toggle("翻译歌词", "translation")}
          {menu("字体", "font", {
            sans: "系统黑体",
            serif: "宋体",
            round: "圆体",
          })}
          {slider("字号", "size", 65, 150)}
          {slider("字重", "weight", 400, 900, 100, "")}
          {slider("行间距", "spacing", 40, 200)}
          {color("歌词颜色", "color")}
          {slider("非当前行", "dim", 10, 75)}
          <h3>动态效果</h3>
          <div className="tools presets">
            <button
              onClick={() =>
                tune({
                  sustain: 1000,
                  glow: 100,
                  lift: 100,
                  enlarge: 100,
                  contrast: 53,
                  fade: 50,
                })
              }
            >
              原版
            </button>
            <button
              onClick={() =>
                tune({
                  sustain: 700,
                  glow: 225,
                  lift: 145,
                  enlarge: 185,
                  contrast: 34,
                  fade: 50,
                })
              }
            >
              增强
            </button>
            <button
              onClick={() =>
                tune({
                  sustain: 900,
                  glow: 130,
                  lift: 78,
                  enlarge: 92,
                  contrast: 44,
                  fade: 85,
                })
              }
            >
              柔和
            </button>
          </div>
          {slider("延音门槛", "sustain", 450, 1800, 50, " ms")}
          {slider("延音辉光", "glow", 0, 350, 5)}
          {slider("延音放大", "enlarge", 0, 300, 5)}
          {slider("逐字上浮", "lift", 0, 250, 5)}
          {slider("待唱字亮度", "contrast", 10, 80)}
          {toggle("远行模糊", "blur")}
          {toggle("当前行放大", "scale")}
          {toggle("弹性滚动", "spring")}
          {s.spring && slider("滚动速度", "speed", 60, 185, 5)}
          {slider("逐字渐变宽度", "fade", 10, 150, 5)}
        </>
      )}
      {tab === 3 && (
        <>
          <h3>舞台背景</h3>
          {menu("背景类型", "backdrop", {
            flow: "流体渐变",
            video: "循环视频",
            image: "图片或动图",
            sequence: "混合轮换",
            solid: "纯色",
          })}
          {s.backdrop === "flow" && slider("流动速度", "flow", 0, 250, 5)}
          {s.backdrop === "solid" && color("背景颜色", "solid")}
          {s.backdrop === "video" && (
            <>
              {file("video")}
              <p>静音循环播放，独立于歌曲进度。未选择视频时使用流体背景。</p>
            </>
          )}
          {s.backdrop === "image" && file("image")}
          {s.backdrop === "sequence" && (
            <>
              {toggle("循环轮换", "repeatCues")}
              <Sequence
                track={track}
                patch={patch}
                notify={p.notify}
                deck={p.deck}
                addMedia={p.addMedia}
              />
            </>
          )}
          {["video", "image"].includes(s.backdrop) &&
            menu("画面裁切", "fit", { cover: "铺满屏幕", contain: "完整显示" })}
          <h3>画面调节</h3>
          {slider("亮度", "light", 30, 150)}
          {slider("暗色蒙版", "shade", 0, 90)}
          {slider("模糊", "soften", 0, 80, 1, "")}
        </>
      )}
      {tab === 4 && (
        <>
          <h3>演唱者信息</h3>
          <textarea
            aria-label="演唱者信息"
            value={s.credits}
            rows={5}
            onChange={(e) => tune({ credits: e.target.value })}
            placeholder={"演唱\n" + (track.artist || track.title)}
          />
          <p>第二行突出显示。留空使用歌手名，也可以只填写一行姓名。</p>
          {toggle("全屏居中，淡出封面", "creditFull")}
          {slider("文字大小", "creditSize", 50, 155, 5)}
          {slider("淡入时长", "creditFade", 0, 4000, 100, " ms")}
          <button
            className="wide"
            onClick={() =>
              p.deck.phase === "ended"
                ? p.deck.reset()
                : p.deck.seek(p.deck.duration)
            }
          >
            {p.deck.phase === "ended" ? "返回开头" : "跳转至结束画面"}
            <ChevronRight />
          </button>
          <p>音频结束后保持画面，直至手动重播或切歌。</p>
        </>
      )}
      {tab === 5 && (
        <>
          <SizePreference />
          <h3>现场播放</h3>
          {slider("起播延迟", "delay", 0, 30, 1, " 秒")}
          {slider("音量", "volume", 0, 100)}
          {toggle("播放快捷键", "keys")}
          <p>S 及右键始终可打开控制台。暂停后继续播放无需再次等待。</p>
          <h3>样式与配置</h3>
          <button className="wide" onClick={() => p.action("default")}>
            将当前样式与播放设置作为默认
            <ChevronRight />
          </button>
          <button
            className="wide"
            onClick={() => {
              if (confirm("将本曲恢复为全局默认设置？")) p.action("reset");
            }}
          >
            本曲恢复为默认
            <RotateCcw />
          </button>
          <button
            className="wide"
            onClick={() => {
              if (confirm("重置本曲和全局默认设置？")) p.action("factory");
            }}
          >
            重置本曲及全局默认
            <RotateCcw />
          </button>
          <div className="tools">
            <SelectFile accept=".json" take={p.importList}>
              <Upload />
              导入配置
            </SelectFile>
            <button onClick={p.exportList}>
              <Download />
              导出配置
            </button>
          </div>
          <p>
            配置文件使用相对路径，不包含音频或视频。点击顶部保存即可写入整个演出文件夹。
          </p>
          <h3>来源</h3>
          <p>
            逐字渲染 · Apple Music-like Lyrics (AMLL)
            <br />
            引擎及源码许可见随附的使用说明。
          </p>
        </>
      )}
    </div>
  );
}
function Monitor({ p }: { p: Props }) {
  const { track, s, deck, locked, current, select } = p;
  const [, tick] = useState(0);
  useEffect(() => {
    if (deck.phase !== "playing" && deck.phase !== "waiting") return;
    const h = setInterval(() => tick((n) => n + 1), 100);
    return () => clearInterval(h);
  }, [deck.phase]);
  const time = deck.now() * 1000 + s.offset;
  const lines = track.media.lyrics?.lines?.filter((l) => !l.isBG) ?? [];
  const i = lines.findLastIndex((l) => l.startTime <= time);
  const wait = deck.phase === "waiting",
    run = deck.phase === "playing";
  return (
    <>
      <div className="now">
        <div>
          <b>{track.title}</b>
          <span>{track.artist}</span>
        </div>
        <strong className={wait ? "waiting" : ""}>
          {wait ? deck.remaining() + " 秒后播放" : statusText[deck.phase]}
        </strong>
      </div>
      <Progress deck={deck} s={s} locked={locked || p.busy} studio />
      <div className="transport">
        <button
          onClick={deck.reset}
          title="回到开头"
          disabled={locked || p.busy}
        >
          <RotateCcw />
        </button>
        <div>
          <button
            disabled={!current || locked || p.busy}
            onClick={() => select(current - 1)}
            aria-label="上一首"
          >
            <SkipBack />
          </button>
          <button
            className="go"
            aria-label={wait ? "取消倒计时" : run ? "暂停" : "播放"}
            onClick={() => deck.toggle(s.delay)}
            disabled={!deck.duration || p.busy}
          >
            {wait ? <Square /> : run ? <Pause /> : <Play />}
          </button>
          <button
            disabled={current === p.show.tracks.length - 1 || locked || p.busy}
            onClick={() => select(current + 1)}
            aria-label="下一首"
          >
            <SkipForward />
          </button>
        </div>
        <button
          title="切换黑屏"
          className={p.black ? "marked" : ""}
          onClick={() => p.blackout(!p.black)}
        >
          <SunMoon />
        </button>
      </div>
      <section className="cue">
        <div>
          <span>当前</span>
          {deck.phase === "ended" ? "已结束" : words(lines[i]) || "前奏"}
        </div>
        <div>
          <span>下句</span>
          {deck.phase === "ended" ? "—" : words(lines[i + 1]) || "尾奏"}
        </div>
      </section>
    </>
  );
}
function issues(t: Track, s: Settings) {
  const errors = Object.values(t.media)
    .map((m) => m?.error)
    .filter(Boolean);
  if (!t.media.audio?.url && !t.media.audio?.asset) errors.push("无声预演");
  if (!t.media.lyrics?.lines && !t.media.lyrics?.asset) errors.push("缺少歌词");
  const duration = t.media.audio?.duration;
  if (
    duration &&
    t.media.lyrics?.lines?.some(
      (l) => (l.startTime - s.offset) / 1000 > duration + 1,
    )
  )
    errors.push("音频短于歌词，请核对版本");
  if (s.showCover && !t.media.cover?.url && !t.media.cover?.asset)
    errors.push("缺少封面");
  if (s.backdrop === "video" && !t.media.video?.url && !t.media.video?.asset)
    errors.push("未选视频");
  if (s.backdrop === "image" && !t.media.image?.url && !t.media.image?.asset)
    errors.push("未选图片");
  return errors.join(" · ");
}
export function Studio(p: Props) {
  const [tab, nav] = useState(0);
  const check = useRef<HTMLDialogElement>(null);
  const { show, s, deck, locked, busy } = p;
  const disabled = locked || busy;
  return (
    <div className="studio">
      <header>
        <h2>
          <AudioLines />
          Stage Lyrics<small>控制台</small>
        </h2>
        <div className="headActions">
          <button disabled={disabled} onClick={p.folder}>
            <FolderOpen />
            <span>打开文件夹</span>
          </button>
          <button
            disabled={disabled}
            onClick={() => p.save()}
            aria-label="保存"
            className="highlight"
          >
            <Save />
            保存{p.dirty ? " *" : ""}
          </button>
          <ExportButton
            track={p.track}
            settings={s}
            deck={deck}
            disabled={disabled}
          />
          <i />
          <button
            className={locked ? "marked" : ""}
            onClick={() => p.lock(!locked)}
            disabled={busy}
            title="演出锁定"
          >
            {locked ? <LockKeyhole /> : <LockKeyholeOpen />}
            <span>{locked ? "解锁" : "锁定"}</span>
          </button>
          <button onClick={p.dual}>
            {p.external ? <MonitorOff /> : <MonitorUp />}
            {p.external ? "关闭副屏" : "独立舞台"}
          </button>
          <button onClick={p.hide} className="primary">
            <Maximize />
            {p.external ? "前往舞台" : "展示舞台"}
          </button>
        </div>
      </header>
      <aside className="library">
        <Shows
          show={show}
          status={p.storage}
          save={p.save}
          manage={p.manage}
          disabled={disabled}
          folder={p.folder}
        />
        <div className="caption">
          <h3>
            演出曲单 <small>{show.tracks.length}</small>
          </h3>
          <button
            title="添加歌曲"
            disabled={disabled}
            onClick={() => {
              p.add();
              nav(0);
            }}
          >
            <Plus />
          </button>
        </div>
        <div className="songs">
          {show.tracks.map((t, i) => {
            const info = issues(t, { ...show.defaults, ...t.options });
            return (
              <button
                key={t.id}
                className={i === p.current ? "selected" : ""}
                disabled={disabled}
                onClick={() => p.select(i)}
                title={info || "素材就绪"}
              >
                {t.media.cover?.url ? (
                  <img src={t.media.cover.url} />
                ) : (
                  <Disc3 />
                )}
                <div>
                  <b>{t.title || "未命名"}</b>
                  <small>{t.artist || "未填写歌手"}</small>
                </div>
                {info ? <AlertCircle className="issue" /> : <Check />}
              </button>
            );
          })}
        </div>
        <button
          className="checkButton"
          onClick={() => check.current?.showModal()}
        >
          <Check />
          演出前检查
        </button>
        <div className="folder">
          <FolderOpen />
          {show.dir?.name || show.name || "内置曲单"}
        </div>
        <section className="shortcuts">
          <h3>
            <Keyboard />
            现场快捷键
          </h3>
          {Object.entries({
            "播放 / 暂停": "空格",
            切换曲目: "Shift + ← →",
            "前后 5 秒": "← →",
            回到开头: "R",
            黑屏: "B",
            全屏: "F",
            控制台: "S",
          }).map(([k, v]) => (
            <div key={k}>
              {k}
              <kbd>{v}</kbd>
            </div>
          ))}
        </section>
      </aside>
      <main>
        <div className="monitor">
          <div className="caption">
            <h3>
              <i className={p.black ? "off" : ""} />
              {p.external ? "副屏输出" : "舞台预览"}
            </h3>
            <span>
              {p.black ? (
                "黑屏中"
              ) : deck.silent ? (
                "无声预演"
              ) : (
                <>
                  <Volume2 />
                  {s.volume}%
                </>
              )}
            </span>
          </div>
          <div
            className="screen"
            style={{
              aspectRatio: p.aspect,
              width: "min(100%, " + p.aspect * 42 + "vh)",
            }}
          >
            {p.children}
          </div>
          <Monitor p={p} />
          {(deck.error || issues(p.track, s)) && (
            <div className="notice">
              <AlertCircle />
              {deck.error || issues(p.track, s)}
              {deck.silent ? " · 请在曲目中导入本地音频" : ""}
            </div>
          )}
        </div>
      </main>
      <aside className="inspector">
        <nav>
          {tabs.map(([l, Icon], i) => (
            <button
              key={l}
              onClick={() => nav(i)}
              className={i === tab ? "on" : ""}
            >
              <Icon />
              {l}
            </button>
          ))}
        </nav>
        <fieldset disabled={disabled} key={tab}>
          <Inspector p={p} tab={tab} />
        </fieldset>
      </aside>
      <dialog ref={check} className="checklist">
        <div className="caption">
          <h3>演出前检查</h3>
          <button onClick={() => check.current?.close()} aria-label="关闭检查">
            <X />
          </button>
        </div>
        {show.tracks.map((t, i) => {
          const opts = { ...show.defaults, ...t.options };
          const msg = issues(t, opts);
          return (
            <button
              key={t.id}
              onClick={() => {
                check.current?.close();
                if (!disabled) {
                  p.select(i);
                  nav(0);
                }
              }}
            >
              {msg ? <AlertCircle className="warn" /> : <Check />}
              <div>
                <b>{t.title}</b>
                <small>{msg || "素材就绪"}</small>
              </div>
              <span>
                {t.media.audio?.duration ? clock(t.media.audio.duration) : "—"}
              </span>
            </button>
          );
        })}
        <p>
          检查已读入的素材与时间轴。演出前请在实际音响和屏幕上试播，确认起始时间、音量与字幕同步。
        </p>
      </dialog>
      {(busy || p.note) && (
        <div className="toast" role="status">
          {busy ? "正在读取或写入素材…" : p.note}
          {!busy && (
            <button aria-label="关闭提示" onClick={() => p.notify("")}>
              <X />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
