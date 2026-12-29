#!/bin/bash
# 从 _tmp/pkgs 里解开的 npm 包，重新生成 site/vendor/。
# 用法：bash scripts/vendor.sh（先把 VERSIONS 里的包用 npm pack 下载解压到 _tmp/pkgs/<目录名>）
set -euo pipefail
cd "$(dirname "$0")/.."
S=_tmp/pkgs; V=site/vendor
[ -d "$S/transformers/dist" ] || { echo "缺 $S，先下载 npm 包"; exit 1; }
mkdir -p $V/{mediabunny,pdf-lib,pdfjs,fflate,opencc,transformers,onnxruntime}
# 音视频
cp $S/mediabunny/dist/bundles/mediabunny.min.mjs $S/mediabunny/LICENSE $V/mediabunny/
{ printf '%s\n' '// Modified 2026-12-24: changed the import path from "mediabunny" to "./mediabunny.min.mjs" so this site can load the file.'; sed 's#from"mediabunny"#from"./mediabunny.min.mjs"#g' $S/mp3enc/dist/bundles/mediabunny-mp3-encoder.min.mjs; } > $V/mediabunny/mp3-encoder.min.mjs
cp $S/mp3enc/licenses/lame/LICENSE $V/mediabunny/LICENSE-LAME
cp $S/mp3enc/licenses/lame/COPYING $V/mediabunny/COPYING
# PDF
cp $S/pdflib/dist/pdf-lib.esm.min.js $S/pdflib/LICENSE.md $V/pdf-lib/
cp $S/pdfjs/legacy/build/pdf.min.mjs $S/pdfjs/legacy/build/pdf.worker.min.mjs $S/pdfjs/LICENSE $V/pdfjs/
rm -rf $V/pdfjs/{cmaps,standard_fonts,wasm}
cp -R $S/pdfjs/cmaps $S/pdfjs/standard_fonts $S/pdfjs/wasm $V/pdfjs/
rm -f $V/pdfjs/wasm/quickjs-eval.* $V/pdfjs/wasm/LICENSE_*QUICKJS
# ZIP、繁转简
cp $S/fflate/esm/browser.js $S/fflate/LICENSE $V/fflate/
cp $S/opencc/dist/esm/t2cn.js $S/opencc/LICENSE $S/opencc/THIRD_PARTY_LICENSES.md $V/opencc/
# 转写引擎：Worker 里不能用 import map，把裸模块名改成相对路径
{ printf '%s\n' '// Modified 2026-12-24: changed import paths from "onnxruntime-web/webgpu" and "onnxruntime-common" to "../onnxruntime/ort.webgpu.bundle.min.mjs" so this site can load the files.'; sed -e 's#from"onnxruntime-web/webgpu"#from"../onnxruntime/ort.webgpu.bundle.min.mjs"#g' \
    -e 's#from"onnxruntime-common"#from"../onnxruntime/ort.webgpu.bundle.min.mjs"#g' \
    $S/transformers/dist/transformers.web.min.js; } > $V/transformers/transformers.web.min.js
cp $S/transformers/LICENSE $V/transformers/
cp $S/ort/dist/ort.webgpu.bundle.min.mjs $V/onnxruntime/
for n in ort-wasm-simd-threaded.asyncify ort-wasm-simd-threaded; do
  cp $S/ort/dist/$n.mjs $V/onnxruntime/
  # 原始 wasm 有 27MB，超过部分静态托管 25MB 的单文件上限，压缩后放，页面里再解开
  gzip -9 -n -c $S/ort/dist/$n.wasm > $V/onnxruntime/$n.wasm.gzbin
done
# 去掉指向不存在的 sourcemap 的注释
find $V \( -name '*.js' -o -name '*.mjs' \) -print0 | xargs -0 sed -i '' -e '/^\/\/# sourceMappingURL=.*$/d'
! grep -rlE 'from"(mediabunny|onnxruntime-[a-z/]+)"' $V
du -sh $V
