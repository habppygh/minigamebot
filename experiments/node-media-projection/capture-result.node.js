/**
 * MiniGameBot Phase 2A - 截图结果独立校验
 *
 * 读取 results/capture-1.png ... capture-5.png：
 *  - 用 Bot.js image.readImageSync() 重新打开（验证保存的图片可被 image 模块重新读取）
 *  - 校验宽高、字节数、像素采样非空/非纯色、文件 SHA-256 去重（验证 5 帧来自不同画面）
 *  - 输出 results/capture-result.result.json
 *
 * 不调用 MediaProjection，不截图，不点击。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const RESULTS_DIR = path.join(__dirname, 'results');
const OUT_FILE = path.join(RESULTS_DIR, 'capture-result.result.json');
const EXPECT_COUNT = 5;
const R = {
  test: 'phase2a_capture_result',
  time: new Date().toISOString(),
  note: '独立校验脚本：只读取已保存 PNG，用 image.readImageSync 复读并采样校验；不截图、不点击',
  expectedCount: EXPECT_COUNT,
  expectedSize: { width: 720, height: 1280 },
  images: [],
  checks: {},
  allPass: false,
};

function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function errStr(e) {
  try { return String((e && (e.stack || e.message)) || e); } catch (_) { return 'unprintable error'; }
}

(async function main() {
  let image;
  try {
    image = require('image');
    R.imageModule = {
      readImageSyncIsFunction: typeof image.readImageSync === 'function',
      readImageIsFunction: typeof image.readImage === 'function',
    };
  } catch (e) {
    R.error = 'require(image) failed: ' + errStr(e);
    fs.writeFileSync(OUT_FILE, JSON.stringify(R, null, 2), 'utf8');
    return;
  }

  // 找到全部 capture-N.png（按编号排序）
  const files = [];
  for (let i = 1; i <= EXPECT_COUNT; i++) {
    const f = path.join(RESULTS_DIR, 'capture-' + i + '.png');
    if (fs.existsSync(f)) files.push({ index: i, file: f });
  }

  R.foundCount = files.length;

  for (let n = 0; n < files.length; n++) {
    const item = files[n];
    const rec = {
      index: item.index,
      file: 'results/capture-' + item.index + '.png',
      exists: true,
      bytes: 0,
      sha256: null,
      readOk: false,
      width: null,
      height: null,
      samplePoints: 0,
      distinctSampleColors: 0,
      nonBlackSampleRatio: 0,
      checks: {},
      pass: false,
    };
    try {
      const st = fs.statSync(item.file);
      rec.bytes = st.size;
      rec.sha256 = sha256File(item.file);

      let img = null;
      try {
        img = image.readImageSync(item.file);
        rec.readOk = true;
        rec.width = img.width;
        rec.height = img.height;

        // 网格采样像素（避开状态栏/边框，取画面内部 8x8 个点）
        const colors = [];
        let sampled = 0;
        let nonBlack = 0;
        const grid = 8;
        for (let gy = 1; gy <= grid; gy++) {
          for (let gx = 1; gx <= grid; gx++) {
            const x = Math.floor((img.width * gx) / (grid + 1));
            const y = Math.floor((img.height * gy) / (grid + 1));
            let px = null;
            try { px = img.pixel(x, y); } catch (e) {}
            sampled++;
            if (px !== null && px !== undefined) {
              const s = String(px);
              if (colors.indexOf(s) < 0) colors.push(s);
              if (s !== '0' && s !== '0xff000000' && s !== '-16777216') nonBlack++;
            }
          }
        }
        rec.samplePoints = sampled;
        rec.distinctSampleColors = colors.length;
        rec.nonBlackSampleRatio = sampled > 0 ? Math.round((nonBlack / sampled) * 1000) / 1000 : 0;
      } catch (e) {
        rec.readError = errStr(e);
      }

      rec.checks = {
        exists: true,
        readOk: rec.readOk === true,
        sizeMatch: rec.width === R.expectedSize.width && rec.height === R.expectedSize.height,
        notEmptyFile: rec.bytes > 1000,
        sampleNotBlank: rec.distinctSampleColors >= 2,
        sampleNonBlack: rec.nonBlackSampleRatio > 0.1,
      };
      rec.pass = Object.keys(rec.checks).every(function (k) { return rec.checks[k] === true; });

      // 回收图像对象
      try { if (img && typeof img.recycle === 'function') img.recycle(); } catch (e) {}
    } catch (e) {
      rec.error = errStr(e);
    }
    R.images.push(rec);
  }

  const passCount = R.images.filter(function (r) { return r.pass; }).length;
  const hashes = R.images.map(function (r) { return r.sha256; }).filter(Boolean);
  const uniqueHashes = hashes.filter(function (v, i) { return hashes.indexOf(v) === i; });

  R.checks = {
    imageReadSyncAvailable: R.imageModule && R.imageModule.readImageSyncIsFunction === true,
    expectedFiveImages: R.foundCount === EXPECT_COUNT,
    allImagesPass: passCount === EXPECT_COUNT,
    allHashesDistinct: uniqueHashes.length === EXPECT_COUNT,
  };
  R.passCount = passCount;
  R.uniqueHashCount = uniqueHashes.length;
  R.allPass = Object.keys(R.checks).every(function (k) { return R.checks[k] === true; });
  R.finishedAt = new Date().toISOString();
  fs.writeFileSync(OUT_FILE, JSON.stringify(R, null, 2), 'utf8');
  console.log('[2a-verify] allPass=' + R.allPass + ' passCount=' + passCount + ' uniqueHashes=' + uniqueHashes.length);
})().catch(function (e) {
  R.error = errStr(e);
  try { fs.writeFileSync(OUT_FILE, JSON.stringify(R, null, 2), 'utf8'); } catch (_) {}
});