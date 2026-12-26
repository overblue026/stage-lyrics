import { pixels } from "./texture";
self.onmessage = ({ data: { buf, index, w, h, palette, t, measure } }) => {
  const start = measure ? performance.now() : 0;
  pixels(new Uint8ClampedArray(buf), w, h, palette, t);
  self.postMessage(
    { buf, index, ms: measure ? performance.now() - start : 0 },
    { transfer: [buf] },
  );
};
