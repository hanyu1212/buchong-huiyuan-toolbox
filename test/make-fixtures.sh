#!/bin/bash
# 用 say 和 ffmpeg 生成音视频测试素材（macOS）。原文在 fixtures/原文-*.txt。
set -euo pipefail
cd "$(dirname "$0")/fixtures"
T=../../_tmp/fx; mkdir -p $T
ff(){ ffmpeg -v error -y "$@" </dev/null; }
say -v Tingting -o $T/zh.aiff -f 原文-中文.txt
say -v Samantha -o $T/en.aiff -f 原文-英文.txt
ff -i $T/zh.aiff -ar 44100 -ac 1 -c:a aac -b:a 64k 录音-中文.m4a &
ff -i $T/en.aiff -ar 44100 -ac 1 -c:a libmp3lame -b:a 96k 录音-英文.mp3 &
ff -f lavfi -i "testsrc2=s=640x360:r=25" -i $T/zh.aiff -shortest -c:v libx264 -preset veryfast -pix_fmt yuv420p -c:a aac -ar 48000 -ac 2 -b:a 128k 视频-中文.mp4 &
ff -f lavfi -i "testsrc2=s=640x360:r=30" -i $T/zh.aiff -shortest -c:v libx264 -preset veryfast -pix_fmt yuv420p -c:a aac -ar 44100 -b:a 96k 视频-中文.mov &
ff -f lavfi -i "testsrc2=s=320x180:r=25" -i $T/en.aiff -shortest -c:v libx264 -preset veryfast -pix_fmt yuv420p -c:a pcm_s16le -ar 48000 视频-无压缩声音.mov &
ff -f lavfi -i "testsrc2=s=320x180:r=25:d=3" -c:v libx264 -preset veryfast -pix_fmt yuv420p 视频-没有声音.mp4 &
# 声音比画面晚 2 秒开始；以及带编码延迟标记（负起点）的 mov，和手机拍的一样
ff -f lavfi -i "testsrc2=s=320x180:r=25:d=11" -itsoffset 2 -i $T/en.aiff -c:v libx264 -preset veryfast -pix_fmt yuv420p -c:a aac -b:a 96k 视频-声音晚两秒.mp4 &
ff -i $T/zh.aiff -ar 8000 -ac 1 -c:a adpcm_ima_wav 录音-不支持的格式.wav &
wait
# 长录音：同一段中文念 12 遍，每遍中间隔 3 秒静音，约 6 分钟
ff -i $T/zh.aiff -af "apad=pad_dur=3,aresample=44100" -ac 1 $T/zhpad.wav
for i in $(seq 1 12); do echo "file 'zhpad.wav'"; done > $T/l.txt
ff -f concat -i $T/l.txt -c:a aac -b:a 64k 录音-长.m4a
head -c 60000 视频-中文.mp4 > 视频-坏文件.mp4
for f in *.m4a *.mp3 *.mp4 *.mov *.wav; do echo "$f $(ffprobe -v error -show_entries format=duration -of csv=p=0 "$f" 2>/dev/null | head -1) $(stat -f%z "$f")"; done
