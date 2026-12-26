import { clamp, preset, type Track } from "./library";
export type Phase = "ready" | "waiting" | "playing" | "paused" | "ended";
export const statusText = {
  ready: "待机",
  waiting: "等待起播",
  playing: "播放中",
  paused: "已暂停",
  ended: "已结束",
};
export class Transport {
  audio = new Audio();
  phase: Phase = "ready";
  duration = 0;
  silent = true;
  error = "";
  private position = 0;
  private anchor = 0;
  private deadline = 0;
  private timer = 0;
  private revision = 0;
  private listeners = new Set<() => void>();
  seekId = 0;
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  private emit() {
    this.listeners.forEach((fn) => fn());
  }
  now = () => {
    if (!this.silent) return this.audio.currentTime;
    return this.phase === "playing"
      ? Math.min(
          this.duration,
          this.position + (performance.now() - this.anchor) / 1000,
        )
      : this.position;
  };
  remaining = () =>
    Math.max(0, Math.ceil((this.deadline - performance.now()) / 1000));
  private cancel() {
    this.revision++;
    window.clearTimeout(this.timer);
    this.audio.pause();
  }
  private finish = () => {
    this.cancel();
    this.position = this.duration;
    this.phase = "ended";
    this.emit();
  };
  private fail = (e: string) => {
    this.cancel();
    this.error = e;
    this.phase = "paused";
    this.emit();
  };
  load(t: Track, preview = false) {
    this.cancel();
    const src = t.media.audio?.url,
      info = preset(t);
    const a = this.audio;
    a.onended = a.onerror = a.onloadedmetadata = null;
    a.removeAttribute("src");
    this.error = t.media.audio?.error ?? "";
    this.phase = "ready";
    this.silent = !src;
    this.seekId++;
    const end = Math.max(
      0,
      ...(t.media.lyrics?.lines ?? []).flatMap((l) => [
        // Plain LRC has an open-ended final cue. Do not export its placeholder duration.
        l.endTime === 59999999 || l.endTime >= 1e8
          ? l.startTime / 1000 + 4
          : l.endTime / 1000,
        l.startTime / 1000,
      ]),
    );
    this.duration = src ? 0 : Math.max(end + 2, info?.duration ?? 0, 1);
    this.position = preview && this.silent && info ? info.demo : 0;
    if (src) {
      a.preload = "auto";
      a.onloadedmetadata = () => {
        this.duration = a.duration;
        this.emit();
      };
      a.onerror = () => this.fail("无法播放音频，请检查文件及编码");
      a.onended = this.finish;
      a.src = src;
    }
    a.load();
    this.emit();
  }
  private start = () => {
    this.phase = "playing";
    this.anchor = performance.now();
    if (this.silent)
      this.timer = window.setTimeout(
        this.finish,
        Math.max(0, (this.duration - this.position) * 1000),
      );
    else {
      const revision = this.revision;
      this.audio.play().catch(() => {
        if (this.revision === revision)
          this.fail("播放受阻，请在主窗口点击播放，或重新导入音频");
      });
    }
    this.emit();
  };
  exporting = false;
  hold = () => {
    if (this.phase === "playing" || this.phase === "waiting") this.toggle(0);
  };
  reset = () => {
    this.cancel();
    this.phase = "ready";
    this.seekId++;
    this.position = 0;
    if (!this.silent) this.audio.currentTime = 0;
    this.emit();
  };
  toggle = (delay: number) => {
    if (this.exporting) return;
    if (this.phase === "waiting") {
      this.cancel();
      this.phase = "ready";
      this.emit();
      return;
    }
    if (this.phase === "playing") {
      this.position = this.now();
      this.cancel();
      this.phase = "paused";
      this.emit();
      return;
    }
    if (!this.duration) return;
    if (this.phase === "ended") this.reset();
    if (!this.silent) this.error = "";
    if (this.phase === "paused" || delay <= 0) {
      this.start();
      return;
    }
    // Unlock HTML media during the actual user gesture, without emitting sound.
    if (!this.silent) {
      const cue = this.audio.currentTime;
      this.audio.play().catch(() => {});
      this.audio.pause();
      // Keep the exact cue if a fast decoder advanced during the unlock.
      if (this.audio.currentTime !== cue) this.audio.currentTime = cue;
    }
    this.phase = "waiting";
    this.deadline = performance.now() + delay * 1000;
    this.timer = window.setTimeout(this.start, delay * 1000);
    this.emit();
  };
  seek = (n: number) => {
    if (this.exporting || !this.duration) return;
    const t = clamp(n, 0, this.duration);
    this.seekId++;
    this.position = t;
    if (!this.silent) this.audio.currentTime = t;
    if (t === this.duration) {
      this.finish();
      return;
    }
    if (this.phase === "playing" && this.silent) {
      window.clearTimeout(this.timer);
      this.start();
      return;
    }
    if (this.phase === "ended") this.phase = "ready";
    this.emit();
  };
}
