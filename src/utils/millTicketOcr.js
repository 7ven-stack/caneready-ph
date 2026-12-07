import Tesseract from 'tesseract.js';
import workerPath from 'tesseract.js/dist/worker.min.js?url';
import coreUrl from 'tesseract.js-core/tesseract-core-lstm.wasm.js?url';
import simdCoreUrl from 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url';
import { simd } from 'wasm-feature-detect';
// Same model as Tesseract.js's default English LSTM data, pinned to @tesseract.js-data/eng@1.0.0.
import englishModelUrl from '../assets/ocr/eng.traineddata.gz?url';

export { PSM } from 'tesseract.js';

export async function createMillTicketWorker() {
  const langPath = englishModelUrl.slice(0, englishModelUrl.lastIndexOf('/'));
  const corePath = await simd() ? simdCoreUrl : coreUrl;

  // Tesseract 6 reports some initialization failures only through errorHandler.
  return new Promise((resolve, reject) => {
    Tesseract.createWorker('eng', Tesseract.OEM.LSTM_ONLY, {
      workerPath,
      corePath,
      langPath,
      workerBlobURL: false,
      cacheMethod: 'none',
      errorHandler: reject,
    }).then(resolve, reject);
  });
}
