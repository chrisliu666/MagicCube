"""
make_lesson_video.py — 端到端产出魔方教学视频：录屏 + AI 配音 + 字幕 + 合成

用法：
    python tools/make_lesson_video.py 1B        # 中文
    python tools/make_lesson_video.py 1B en     # 英文

配音后端（自动选择，按优先级）：
    1. MIMO_API_KEY      → 小米 MiMo TTS（限时免费 ✅ 商用 API；读项目根 .env）
    2. AZURE_SPEECH_KEY  → Azure Speech S0（✅ 可商用）
    3. 都没设            → edge-tts（⚠️ 仅限个人/测试）
    MiMo 不返回逐词时间戳，用「标点切句 + 字数比例 + silencedetect 停顿吸附」
    估算词级时刻（句子边界锚定停顿，误差 ~0.05-0.3s），动作同步机制不变。

依赖（装一次）：
    python -m pip install edge-tts playwright azure-cognitiveservices-speech
    python -m playwright install chromium
    winget install --id Gyan.FFmpeg -e

核心机制：
    - 逐词时间戳（WordBoundary）：动作压在解说词的发音时刻，不是段落一开头就播完
    - 「看白棱」类解说触发视角动作（cube.rotateView 换手式转视角）
    - 字幕时间轴由配音时长精确推算；切割时按挂钟对齐录像零点
"""

import asyncio
import json
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "out" / "video"
BASE = "http://127.0.0.1:8123"

VOICE = "zh-CN-XiaoxiaoNeural"
VOICE_EN = "en-US-JennyNeural"
GAP = 0.45
LEAD = 0.4
W, H = 1280, 720

# ─── 分段脚本 ───────────────────────────────────────────────
# events: 该段内的动作触发器
#   {"cue": 词, "act": "step"|"view", "n": 步数, "arg": "peek"|"home", "lead": 提前秒}
#   动作在「cue 词发音时刻 − lead」触发；cue 找不到时按 fallback 比例
# view 动作：peek = rotateView('x',-1) 把底层转到镜头前；home = 转回
LESSONS = {
    "1B": {
        "title": "底层白棱送上顶面",
        "title_en": "Lift bottom white edges",
        "stage": 0,
        "lesson": 1,
        "segments": [
            {"text": "这一关，我们把躺在底层的白棱，整条送上顶面。", "events": []},
            {"text": "看这条白色棱块。白色朝下，稳稳地躺在底层。",
             "events": [{"cue": "看", "act": "view", "arg": "peek", "lead": 0.1}]},
            {"text": "看好。做 F2，它整条翻上顶面。",
             "events": [{"cue": "看好", "act": "view", "arg": "home", "lead": 0.1},
                        {"cue": "做", "act": "step", "n": 1, "lead": 0.25}]},
            {"text": "再转动顶面，U。它的侧面就对准中心块了。",
             "events": [{"cue": "U", "act": "step", "n": 1, "lead": 0.15}]},
            {"text": "四条白棱都这样处理，白色十字就完成了。", "events": []},
        ],
        "segments_en": [
            {"text": "In this lesson, we lift a white edge from the bottom layer all the way up to the top.", "events": []},
            {"text": "Look at this white edge. Its white sticker faces down, resting in the bottom layer.",
             "events": [{"cue": "Look", "act": "view", "arg": "peek", "lead": 0.15}]},
            {"text": "Watch closely. Do F2, and it flips all the way to the top.",
             "events": [{"cue": "Watch", "act": "view", "arg": "home", "lead": 0.15},
                        {"cue": "Do", "act": "step", "n": 1, "lead": 0.3}]},
            {"text": "Now turn the top face, U. Its side color lines up with the center.",
             "events": [{"cue": "U", "act": "step", "n": 1, "lead": 0.15}]},
            {"text": "Do the same for all four white edges, and the white cross is complete.", "events": []},
        ],
    },
}


def get_spec(key: str, lang: str):
    raw = LESSONS[key]
    en = lang == "en"
    return {
        "title": raw["title_en"] if en else raw["title"],
        "stage": raw["stage"],
        "lesson": raw["lesson"],
        "segments": raw["segments_en"] if en else raw["segments"],
        "voice": VOICE_EN if en else VOICE,
        "rate": "-6%" if en else "-8%",
        "locale": "en" if en else "zh-CN",
        "font": "Segoe UI" if en else "Microsoft YaHei",
    }


def load_env():
    """加载项目根 .env（本地密钥，已 gitignore）；顺带补 winget ffmpeg 的 PATH"""
    env_file = ROOT / ".env"
    if env_file.exists():
        for line in env_file.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))
    # Windows: winget 装的 ffmpeg 不进当前进程 PATH，补常见安装位置
    if os.name == "nt" and not shutil.which("ffmpeg"):
        for cand in Path.home().glob(
                "AppData/Local/Microsoft/WinGet/Packages/Gyan.FFmpeg*/ffmpeg-*/bin"):
            os.environ["PATH"] = str(cand) + os.pathsep + os.environ.get("PATH", "")
            break


def run(cmd, **kw):
    r = subprocess.run(cmd, capture_output=True, text=True, **kw)
    if r.returncode != 0:
        print(r.stdout, r.stderr)
        raise SystemExit(f"命令失败: {cmd}")
    return r.stdout


def ffprobe_duration(path: Path) -> float:
    out = run(["ffprobe", "-v", "error", "-show_entries", "format=duration",
               "-of", "csv=p=0", str(path)])
    return float(out.strip())


def detect_silences(path: Path):
    """ffmpeg silencedetect 找静音区间（-35dB / 0.1s，实测阈值）"""
    import re
    r = subprocess.run(
        ["ffmpeg", "-i", str(path), "-af", "silencedetect=noise=-35dB:d=0.1",
         "-f", "null", "-"],
        capture_output=True, text=True)
    sil, start = [], None
    for line in (r.stderr or "").splitlines():
        m = re.search(r"silence_start: ([\d.]+)", line)
        if m:
            start = float(m.group(1))
        m = re.search(r"silence_end: ([\d.]+)", line)
        if m and start is not None:
            sil.append((start, float(m.group(1))))
            start = None
    return sil


def estimate_words(text: str, duration: float, audio: Path):
    """MiMo 无逐词时间戳：标点切句 → 字数比例分配 → 边界吸附到真实停顿。
    返回与 edge-tts WordBoundary 同构的 [{text, t}, ...]。
    句首/句尾 cue（看/看好/Look/Watch）落在停顿边界上，非常准；
    句中 cue 按字数内插，误差 ±0.3s 以内。"""
    import re as _re
    chunks, buf = [], ""
    for ch in text:
        if ch in "，。？！；：、,.?!;:":
            if buf.strip():
                chunks.append(buf)
            buf = ""
        else:
            buf += ch
    if buf.strip():
        chunks.append(buf)
    if not chunks:
        return []

    def weight(t):
        return max(1, len(_re.sub(r"[\s，。？！；：、,.?!;:]", "", t)))

    ws = [weight(c) for c in chunks]
    total = sum(ws) or 1

    starts, ends, acc = [], [], 0
    for w in ws:
        starts.append(duration * acc / total)
        acc += w
        ends.append(duration * acc / total)

    # 内部边界吸附到停顿：前句止于停顿起点、后句起于停顿终点
    sils = detect_silences(audio)
    for j in range(len(chunks) - 1):
        t = ends[j]
        for s0, s1 in sils:
            if s0 - 0.3 <= t <= s1 + 0.3:
                ends[j], starts[j + 1] = s0, s1
                break

    words = []
    for c, t0, t1 in zip(chunks, starts, ends):
        toks = _re.findall(r"[A-Za-z0-9']+|[^\sA-Za-z0-9']", c)
        toks = [tk for tk in toks if not _re.fullmatch(r"[\s，。？！；：、,.?!;:]", tk)]
        if not toks:
            continue
        n = len(toks)
        for k, tk in enumerate(toks):
            words.append({"text": tk, "t": t0 + (t1 - t0) * k / n})
    return words


def make_tts_mimo(segments, work: Path, voice: str, rate: str):
    """小米 MiMo TTS 后端（限时免费）。OpenAI 兼容 /chat/completions。
    正文放 assistant 消息；无语速参数 → ffmpeg atempo 后处理。"""
    import base64
    import re
    import urllib.request

    key = os.environ["MIMO_API_KEY"]
    base = os.environ.get("MIMO_API_BASE", "https://api.xiaomimimo.com/v1")
    # 音色映射：中文→冰糖（清爽女声），英文→Mia；可用 MIMO_VOICE 覆盖
    mimo_voice = os.environ.get("MIMO_VOICE") or (
        "Mia" if voice.lower().startswith("en") else "冰糖")

    m = re.match(r"(-?\d+(?:\.\d+)?)%?", rate or "")
    factor = 1.0 + float(m.group(1)) / 100.0 if m else 1.0
    factor = max(0.5, min(2.0, factor))

    durations, words_all = [], []
    for i, seg in enumerate(segments):
        raw = work / f"seg{i}_raw.wav"
        mp3 = work / f"seg{i}.mp3"
        body = {
            "model": "mimo-v2.5-tts",
            "messages": [
                {"role": "user", "content": "教学解说，语气清晰、沉稳、耐心"},
                {"role": "assistant", "content": seg["text"]},
            ],
            "audio": {"voice": mimo_voice, "format": "wav"},
        }
        req = urllib.request.Request(
            f"{base}/chat/completions",
            data=json.dumps(body).encode("utf-8"),
            headers={"Authorization": f"Bearer {key}",
                     "Content-Type": "application/json"},
        )
        try:
            with urllib.request.urlopen(req, timeout=120) as resp:
                data = json.load(resp)
        except Exception as e:
            detail = ""
            if hasattr(e, "read"):
                try:
                    detail = e.read().decode("utf-8", "replace")[:300]
                except Exception:
                    pass
            raise SystemExit(f"MiMo TTS 请求失败 seg{i}: {e} {detail}")

        msg = (data.get("choices") or [{}])[0].get("message") or {}
        audio_b64 = (msg.get("audio") or {}).get("data")
        if not audio_b64:
            raise SystemExit(f"MiMo TTS 无音频返回 seg{i}: {json.dumps(data)[:300]}")
        if audio_b64.startswith("data:"):
            audio_b64 = audio_b64.split(",", 1)[1]
        raw.write_bytes(base64.b64decode(audio_b64))

        # 语速后处理（MiMo 无语速参数）+ 统一转 mp3
        af = f"-af atempo={factor:.4f}" if abs(factor - 1.0) > 0.01 else ""
        cmd = ["ffmpeg", "-y", "-v", "error", "-i", str(raw)]
        if af:
            cmd += ["-af", f"atempo={factor:.4f}"]
        cmd += ["-c:a", "libmp3lame", "-q:a", "2", str(mp3)]
        run(cmd)

        d = ffprobe_duration(mp3)
        words = estimate_words(seg["text"], d, mp3)
        durations.append(d)
        words_all.append(words)
        print(f"  TTS seg{i}: {d:.2f}s [{mimo_voice}] — {seg['text'][:18]}…")
    return durations, words_all


def make_tts_azure(segments, work: Path, voice: str, rate: str):
    """Azure Speech S0 后端（✅ 可商用）。逐词时间戳来自 WordBoundary 事件。"""
    import azure.cognitiveservices.speech as speechsdk

    key = os.environ["AZURE_SPEECH_KEY"]
    region = os.environ.get("AZURE_SPEECH_REGION", "eastasia")
    durations, words_all = [], []
    for i, seg in enumerate(segments):
        mp3 = work / f"seg{i}.mp3"
        sc = speechsdk.SpeechConfig(subscription=key, region=region)
        sc.speech_synthesis_output_format = (
            speechsdk.SpeechSynthesisOutputFormat.Audio24Khz48KBitRateMonoMp3)
        ac = speechsdk.audio.AudioOutputConfig(filename=str(mp3))
        syn = speechsdk.SpeechSynthesizer(speech_config=sc, audio_config=ac)

        words = []

        def on_word(evt, _w=words):
            # audio_offset 单位 100ns；text 为该词/字
            _w.append({"text": evt.text, "t": evt.audio_offset / 1e7})

        syn.synthesis_word_boundary.connect(on_word)

        lang = "-".join(voice.split("-")[:2])  # zh-CN / en-US
        text = (seg["text"].replace("&", "&amp;").replace("<", "&lt;")
                .replace(">", "&gt;"))
        ssml = (
            f'<speak version="1.0" '
            f'xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="{lang}">'
            f'<voice name="{voice}">'
            f'<prosody rate="{rate}">{text}</prosody>'
            f'</voice></speak>')
        result = syn.speak_ssml_async(ssml).get()
        if result.reason != speechsdk.ResultReason.SynthesizingAudioCompleted:
            detail = getattr(result, "cancellation_details", "")
            raise SystemExit(f"Azure TTS 失败 seg{i}: {result.reason} {detail}")
        durations.append(ffprobe_duration(mp3))
        words_all.append(words)
        print(f"  TTS seg{i}: {durations[-1]:.2f}s — {seg['text'][:18]}…")
    return durations, words_all


async def make_tts(segments, work: Path, voice: str, rate: str):
    """逐段配音：返回 (时长列表, 逐词时间戳列表)。
    优先级 MIMO_API_KEY > AZURE_SPEECH_KEY > edge-tts。"""
    load_env()
    if os.environ.get("MIMO_API_KEY"):
        print("  后端: Xiaomi MiMo TTS（限时免费）✅")
        return make_tts_mimo(segments, work, voice, rate)
    if os.environ.get("AZURE_SPEECH_KEY"):
        print(f"  后端: Azure Speech（{os.environ.get('AZURE_SPEECH_REGION', 'eastasia')}）✅ 商用出片")
        return make_tts_azure(segments, work, voice, rate)

    print("  后端: edge-tts ⚠️ 仅限个人/测试 —— 商用出片请设置 AZURE_SPEECH_KEY")
    import edge_tts
    durations, words_all = [], []
    for i, seg in enumerate(segments):
        mp3 = work / f"seg{i}.mp3"
        comm = edge_tts.Communicate(seg["text"], voice, rate=rate,
                                    boundary="WordBoundary")
        words = []
        with open(mp3, "wb") as f:
            async for ch in comm.stream():
                if ch["type"] == "audio":
                    f.write(ch["data"])
                elif ch["type"] == "WordBoundary":
                    words.append({"text": ch["text"], "t": ch["offset"] / 1e7})
        durations.append(ffprobe_duration(mp3))
        words_all.append(words)
        print(f"  TTS seg{i}: {durations[-1]:.2f}s — {seg['text'][:18]}…")
    return durations, words_all


def find_cue(words, cue):
    """词级时间戳里找 cue（支持前缀/包含双向匹配）"""
    for w in words:
        t = w["text"]
        if t == cue or t.startswith(cue) or (len(t) >= 2 and cue.startswith(t)):
            return w["t"]
    return None


def make_srt(segments, durations, path: Path):
    def fmt(t):
        ms = int(round(t * 1000))
        h, ms = divmod(ms, 3600000)
        m, ms = divmod(ms, 60000)
        s, ms = divmod(ms, 1000)
        return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"

    t = LEAD
    lines = []
    for i, (seg, d) in enumerate(zip(segments, durations), 1):
        lines += [str(i), f"{fmt(t)} --> {fmt(t + d)}", seg["text"], ""]
        t += d + GAP
    path.write_text("\n".join(lines), encoding="utf-8")


async def record(segments, durations, words_all, work: Path, locale: str):
    """Playwright 连续录像；动作按词级时间戳触发"""
    from playwright.async_api import async_playwright

    vid_dir = work / "rec"
    vid_dir.mkdir(exist_ok=True)
    nm_three = ROOT / "node_modules" / "three"

    async with async_playwright() as pw:
        browser = await pw.chromium.launch(
            headless=False, args=["--enable-unsafe-swiftshader"])

        ctx = await browser.new_context(
            viewport={"width": W, "height": H},
            record_video_dir=str(vid_dir),
            record_video_size={"width": W, "height": H},
        )

        async def cdn_route(route):
            url = route.request.url
            marker = "three@0.170.0/"
            i = url.find(marker)
            if i >= 0:
                p = nm_three / url[i + len(marker):].split("?")[0]
                if p.exists():
                    return await route.fulfill(
                        status=200, content_type="application/javascript",
                        body=p.read_bytes())
            await route.continue_()

        await ctx.route("https://cdn.jsdelivr.net/**", cdn_route)
        await ctx.add_init_script(
            f"localStorage.setItem('magiccube.locale', {json.dumps(locale)});")

        page = await ctx.new_page()
        t_page0 = time.time()
        page.on("pageerror", lambda e: print("  PAGEERROR:", str(e)[:200]))
        await page.goto(BASE, wait_until="networkidle")
        await page.wait_for_timeout(1500)

        await page.evaluate(
            """async ([stage, lesson]) => {
                const m = window.__magiccube;
                await m.setMode('tutorial');
                await m.engine.setLesson(stage, lesson);
                m.cube.skip();
            }""",
            [LESSONS[sys.argv[1]]["stage"], LESSONS[sys.argv[1]]["lesson"]],
        )
        await page.wait_for_timeout(800)

        t0info = await page.evaluate(
            "({perf: performance.now(), epoch: Date.now()})")
        t0 = t0info["perf"]
        video_offset = t0info["epoch"] / 1000.0 - t_page0
        print(f"  录像偏移: {video_offset:.2f}s")

        def now_perf():
            return t0 + (time.time() - t0info["epoch"] / 1000.0) * 1000

        async def sleep_to(perf_ms):
            wait = (perf_ms - now_perf()) / 1000
            if wait > 0:
                await page.wait_for_timeout(int(wait * 1000))

        for seg, d, words in zip(segments, durations, words_all):
            seg_start = now_perf()
            evs = []
            for ev in seg.get("events", []):
                t = find_cue(words, ev.get("cue", ""))
                if t is None:
                    t = d * 0.3
                t = max(0.15, t + LEAD - ev.get("lead", 0.2))
                evs.append((t, ev))
            evs.sort(key=lambda x: x[0])

            for t, ev in evs:
                await sleep_to(seg_start + t * 1000)
                act = ev["act"]
                if act == "step":
                    for _ in range(ev.get("n", 1)):
                        await page.evaluate(
                            "() => window.__magiccube.engine.demoStep()")
                elif act == "view":
                    axis, dirc = ("x", -1) if ev["arg"] == "peek" else ("x", 1)
                    await page.evaluate(
                        """([a, di]) => window.__magiccube.cube
                             .rotateView(a, di, 700)""",
                        [axis, dirc],
                    )
            await sleep_to(seg_start + (d + GAP) * 1000)
            print(f"  录制 seg: 结束 {seg_start + (d + GAP) * 1000 - t0:.2f}s")

        video = page.video
        await ctx.close()
        await browser.close()
        raw = await video.path()
        out = work / "full.webm"
        Path(raw).replace(out)
        return out, video_offset


def assemble(full: Path, segments, durations, work: Path, srt: Path,
             title: str, offset: float, font: str):
    t = LEAD
    parts = []
    for i, d in enumerate(durations):
        seg_mp4 = work / f"part{i}.mp4"
        seg_mp3 = work / f"seg{i}.mp3"
        start = offset + max(0.0, t - LEAD)
        length = d + GAP
        run([
            "ffmpeg", "-y", "-ss", f"{start:.3f}", "-i", str(full),
            "-i", str(seg_mp3),
            "-map", "0:v", "-map", "1:a",
            "-af", "adelay=400|400,apad",
            "-t", f"{length:.3f}",
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "20",
            "-c:a", "aac", "-ar", "44100",
            "-pix_fmt", "yuv420p",
            str(seg_mp4),
        ])
        parts.append(seg_mp4)
        t += d + GAP

    concat = work / "concat.txt"
    concat.write_text("\n".join(f"file '{p.name}'" for p in parts),
                      encoding="utf-8")
    joined = work / "joined.mp4"
    run(["ffmpeg", "-y", "-f", "concat", "-safe", "0",
         "-i", str(concat), "-c", "copy", str(joined)])

    final = OUT / f"{title}.mp4"
    run([
        "ffmpeg", "-y", "-i", "joined.mp4",
        "-vf",
        # 样式：暖白小字，贴在控制面板上方的空隙里，不压魔方/按钮。
        # 注意 libass 坐标系是 384x288 脚本空间：字号×2.5=720p 像素，
        # MarginL/R×3.33、MarginV×2.5，所以下面的数值都是脚本单位
        f"subtitles={srt.name}:force_style='FontName={font},"
        f"FontSize={12 if font == 'Segoe UI' else 13},"
        "PrimaryColour=&H00E6EEF2,OutlineColour=&H66000000,Outline=1.5,"
        "Shadow=1,MarginV=60,MarginL=6,MarginR=170'",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "20",
        "-c:a", "copy",
        str(final),
    ], cwd=work)
    return final


async def main():
    if len(sys.argv) < 2 or sys.argv[1] not in LESSONS:
        print("用法: python tools/make_lesson_video.py "
              "{" + "|".join(LESSONS) + "} [zh|en]")
        return
    key = sys.argv[1]
    lang = sys.argv[2] if len(sys.argv) > 2 else "zh"
    spec = get_spec(key, lang)
    suffix = "" if lang == "zh" else f"_{lang}"
    work = OUT / f".work_{key}{suffix}"
    work.mkdir(parents=True, exist_ok=True)
    OUT.mkdir(parents=True, exist_ok=True)

    print(f"[1/4] 生成配音（{len(spec['segments'])} 段）…")
    durations, words_all = await make_tts(
        spec["segments"], work, spec["voice"], spec["rate"])

    print("[2/4] 生成字幕 SRT…")
    srt = work / f"{key}.srt"
    make_srt(spec["segments"], durations, srt)

    print(f"[3/4] 录制演示（总长 ≈ {sum(durations) + GAP * len(durations):.1f}s）…")
    full, offset = await record(
        spec["segments"], durations, words_all, work, spec["locale"])

    print("[4/4] 合成视频…")
    final = assemble(full, spec["segments"], durations, work, srt,
                     f"{key}_{spec['title']}", offset, spec["font"])
    print(f"\n完成 → {final}")


if __name__ == "__main__":
    asyncio.run(main())
