import { productFromOff } from './nutrition.js';

export const normalizeBarcode = (code) => String(code ?? '').replace(/\s/g, '');
const isBarcode = (code) => /^(?:\d{8}|\d{12,14})$/.test(code);
const matchKey = (code) => normalizeBarcode(code).replace(/^0+(?=\d)/, '');

export function findSavedBarcode(foods, code) {
  const cleaned = normalizeBarcode(code);
  if (!isBarcode(cleaned)) return null;
  return foods.find((food) => isBarcode(normalizeBarcode(food.barcode))
    && matchKey(food.barcode) === matchKey(cleaned)) || null;
}

export async function resolveBarcode(code, { foods = [], online = true, fetchImpl = fetch, signal } = {}) {
  const barcode = normalizeBarcode(code);
  if (!isBarcode(barcode)) return { status: 'invalid', barcode };
  const saved = findSavedBarcode(foods, barcode);
  if (saved) return { status: 'saved', barcode, product: saved };
  if (!online) return { status: 'offline', barcode };
  const fields = 'product_name,product_name_th,product_name_en,nutriments,allergens_tags';
  const url = `https://world.openfoodfacts.org/api/v2/product/${barcode}.json?fields=${fields}`;
  const result = await fetchImpl(url, { signal });
  if (result.status === 404) return { status: 'missing', barcode };
  if (!result.ok) throw new Error('Product lookup failed');
  const product = productFromOff(await result.json());
  return product ? { status: 'found', barcode, product } : { status: 'missing', barcode };
}

let readerPromise;
function fallbackReader() {
  readerPromise ||= import('../vendor/zxing-browser-0.1.5.min.js')
    .then(() => new globalThis.ZXingBrowser.BrowserMultiFormatReader())
    .catch((error) => { readerPromise = null; throw error; });
  return readerPromise;
}

// One owned camera stream and one frame at a time. Stop invalidates any
// outstanding permission request, video playback, or decode.
export function createBarcodeCamera() {
  let generation = 0;
  let stream;
  let timer;
  function stop() {
    generation += 1;
    clearTimeout(timer);
    stream?.getTracks().forEach((track) => track.stop());
    stream = null;
  }
  async function start({ mount, onRead, onError }) {
    stop();
    const run = generation;
    try {
      const camera = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' } } });
      if (run !== generation) {
        camera.getTracks().forEach((track) => track.stop());
        return;
      }
      stream = camera;
      const video = mount();
      if (!video) { stop(); return; }
      video.srcObject = stream;
      await video.play();
      if (run !== generation) return;
      let native;
      try {
        if (globalThis.BarcodeDetector) {
          native = new globalThis.BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e'] });
        }
      } catch { /* Use the bundled reader on unsupported devices. */ }
      // Load ZXing for Safari and for cameras/browser detectors that return no match.
      let canvas;
      let frame = 0;
      const tick = async () => {
        if (run !== generation) return;
        let code;
        try {
          if (native) {
            try { code = (await native.detect(video)).find((item) => isBarcode(item.rawValue))?.rawValue; }
            catch { native = null; }
          }
          if (run !== generation) return;
          frame += 1;
          if (!code && video.videoWidth && (!native || frame >= 3)) {
            const reader = await fallbackReader();
            if (run !== generation) return;
            canvas ||= document.createElement('canvas');
            const width = Math.min(video.videoWidth, 1280);
            const height = Math.round(video.videoHeight * width / video.videoWidth);
            if (canvas.width !== width || canvas.height !== height) {
              canvas.width = width;
              canvas.height = height;
            }
            canvas.getContext('2d', { willReadFrequently: true }).drawImage(video, 0, 0, width, height);
            try { code = reader.decodeFromCanvas(canvas).getText(); } catch { /* No barcode in this frame. */ }
          }
        } catch (error) {
          if (!native && run === generation) { stop(); onError(error); return; }
        }
        if (run !== generation) return;
        if (isBarcode(code || '')) { stop(); onRead(code); return; }
        timer = setTimeout(tick, 260);
      };
      void tick();
    } catch (error) {
      if (run === generation) { stop(); onError(error); }
    }
  }
  return { start, stop };
}
