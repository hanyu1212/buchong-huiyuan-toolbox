#!/usr/bin/env python3
"""抓 App Store 公开差评，切成几份，每份自带指令，直接交给 AI 读。

抓差评：  python3 reviews.py fetch --country cn --topic 你的方向 --split 4 App名字1 App名字2
查漏读：  python3 reviews.py check out/parts/part-01.txt 回答.txt

只用 Python 自带的库，不用装别的。App 可以写名字，也可以写数字 id。
"""
import argparse
import concurrent.futures as cf
import csv
import json
import re
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
PROMPT = HERE / "prompts" / "1-读差评.txt"
ID = re.compile(r"R\d{5}")


def get(url):
    for i in range(3):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=30) as r:
                return json.load(r)
        except Exception as e:
            err = e
            time.sleep(1.5 * (i + 1))
    raise RuntimeError(f"连不上：{url}\n{err}")


def find_app(name, country):
    if name.isdigit():
        url = "https://itunes.apple.com/lookup?" + urllib.parse.urlencode({"id": name, "country": country})
    else:
        url = "https://itunes.apple.com/search?" + urllib.parse.urlencode(
            {"term": name, "country": country, "entity": "software", "limit": 1})
    found = get(url).get("results") or []
    return (found[0]["trackId"], found[0]["trackName"]) if found else None


def page(app, country, n):
    app_id, app_name = app
    url = f"https://itunes.apple.com/{country}/rss/customerreviews/page={n}/id={app_id}/sortby=mostrecent/json"
    entries = get(url).get("feed", {}).get("entry", [])
    if isinstance(entries, dict):
        entries = [entries]
    return [{
        "key": e["id"]["label"], "app": app_name, "stars": int(e["im:rating"]["label"]),
        "date": e["updated"]["label"][:10], "title": e["title"]["label"], "text": e["content"]["label"],
    } for e in entries if "im:rating" in e]


def write_csv(path, rows):
    with open(path, "w", newline="", encoding="utf-8-sig") as f:
        w = csv.DictWriter(f, ["id", "app", "stars", "date", "title", "text"], extrasaction="ignore")
        w.writeheader()
        w.writerows(rows)


def fetch(a):
    out = Path(a.out)
    if out.exists() and any(out.iterdir()):
        sys.exit(f"{out} 里已经有东西了，换个文件夹：--out 新名字")
    apps = []
    for name in a.apps:
        app = find_app(name, a.country)
        print(f"{name}  →  {f'{app[1]}（id {app[0]}）' if app else '没找到'}")
        if app and app not in apps:
            apps.append(app)
    if not apps:
        sys.exit("一个 App 都没找到，检查名字和地区")
    print("上面的名字先核对一遍，认错了就改用数字 id。\n")

    jobs = [(app, n) for app in apps for n in range(1, 11)]
    failed, seen = [], {}

    def run(job):
        try:
            return page(job[0], a.country, job[1])
        except (RuntimeError, KeyError) as e:
            failed.append(f"{job[0][1]} 第 {job[1]} 页：{e}")
            return []

    with cf.ThreadPoolExecutor(6) as ex:
        for rows in ex.map(run, jobs):
            for r in rows:
                seen.setdefault(r["key"], r)
    rows = list(seen.values())
    if not rows:
        sys.exit("没抓到评论。\n" + "\n".join(failed[:3]))
    for i, r in enumerate(rows, 1):
        r["id"] = f"R{i:05d}"
    low = [r for r in rows if r["stars"] <= a.max_stars]

    parts = out / "parts"
    parts.mkdir(parents=True, exist_ok=True)
    write_csv(out / "全部评论.csv", rows)
    write_csv(out / "差评.csv", low)
    prompt = PROMPT.read_text(encoding="utf-8").replace("【你的行业或产品方向】", a.topic)
    n = min(a.split, len(low))
    for k in range(n):
        lines = [f"{r['id']}｜{r['app']}｜{r['stars']}星｜{' '.join((r['title'] + '。' + r['text']).split())}"
                 for r in low[k::n]]
        (parts / f"part-{k + 1:02d}.txt").write_text(prompt.rstrip() + "\n" + "\n".join(lines) + "\n", encoding="utf-8")

    print(f"评论 {len(rows)} 条，其中 {a.max_stars} 星以下（含）{len(low)} 条，切成 {n} 份，放在 {parts}/")
    if failed:
        print(f"有 {len(failed)} 页没抓到，数字会偏少：\n" + "\n".join(failed))


def check(a):
    want = set(re.findall(r"^(R\d{5})｜", Path(a.part).read_text(encoding="utf-8"), re.M))
    got = set(ID.findall(Path(a.answer).read_text(encoding="utf-8")))
    missing, extra = sorted(want - got), sorted(got - want)
    print(f"应读 {len(want)} 条，回答里有 {len(want & got)} 条")
    if missing:
        print(f"漏了 {len(missing)} 条，让 AI 补上：" + "、".join(missing))
    if extra:
        print(f"多出 {len(extra)} 个不存在的编号：" + "、".join(extra))
    if missing or extra:
        sys.exit(1)
    print("一条不缺")


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    s = p.add_subparsers(required=True)
    f = s.add_parser("fetch", help="抓差评并切份")
    f.add_argument("apps", nargs="+", help="App 名字或数字 id，可以写多个")
    f.add_argument("--country", default="cn", help="地区，中国 cn，美国 us")
    f.add_argument("--topic", default="这些 App", help="你的行业或产品方向，会写进指令")
    f.add_argument("--split", type=int, default=8, help="切成几份，对应开几个会话")
    f.add_argument("--max-stars", type=int, default=2, choices=range(1, 6), help="几星以下算差评")
    f.add_argument("--out", default="out", help="放结果的文件夹")
    f.set_defaults(run=fetch)
    c = s.add_parser("check", help="查 AI 有没有漏读")
    c.add_argument("part")
    c.add_argument("answer")
    c.set_defaults(run=check)
    a = p.parse_args()
    if getattr(a, "split", 1) < 1:
        p.error("--split 至少是 1")
    a.run(a)


if __name__ == "__main__":
    main()
