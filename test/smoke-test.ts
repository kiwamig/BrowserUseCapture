import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { renderVideo } from '../src/renderer.js';
import { runScenario } from '../src/scenario.js';

const MOCK_HTML = `<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="UTF-8" />
<title>MiniPost — SNS投稿デモ</title>
<style>
  body { font-family: "Yu Gothic UI", system-ui, sans-serif; background: #f1f5f9; margin: 0; padding: 48px; color: #0f172a; }
  .app { max-width: 640px; margin: 0 auto; background: #fff; border-radius: 16px; padding: 28px; box-shadow: 0 10px 30px rgba(15,23,42,0.08); }
  h1 { margin: 0 0 18px; font-size: 22px; }
  textarea { width: 100%; height: 110px; border: 2px solid #cbd5e1; border-radius: 12px; padding: 14px; font-size: 16px; box-sizing: border-box; resize: none; }
  textarea:focus { outline: none; border-color: #6366f1; }
  .actions { display: flex; justify-content: flex-end; margin-top: 14px; }
  button { background: #0f172a; color: #fff; border: none; padding: 12px 26px; border-radius: 999px; font-size: 15px; font-weight: 700; cursor: pointer; }
  button:hover { background: #334155; }
  .feed { margin-top: 24px; display: flex; flex-direction: column; gap: 12px; }
  .post { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px; }
  .badge { display: inline-block; background: #10b981; color: #fff; font-size: 12px; font-weight: 700; padding: 3px 10px; border-radius: 999px; margin-bottom: 8px; }
</style>
</head>
<body>
  <div class="app">
    <h1>📝 MiniPost — かんたん投稿</h1>
    <textarea id="post-input" placeholder="いまどうしてる？"></textarea>
    <div class="actions">
      <button id="post-btn">投稿する</button>
    </div>
    <div class="feed" id="feed"></div>
  </div>
  <script>
    document.getElementById('post-btn').addEventListener('click', () => {
      const input = document.getElementById('post-input');
      const text = input.value.trim();
      if (!text) return;
      const item = document.createElement('div');
      item.className = 'post';
      item.innerHTML = '<div class="badge">投稿完了</div><div>' + text.replace(/</g, '&lt;') + '</div>';
      document.getElementById('feed').prepend(item);
      input.value = '';
    });
  </script>
</body>
</html>`;

async function main() {
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(MOCK_HTML);
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const url = `http://127.0.0.1:${port}`;

  try {
    console.log(`🚀 Running E2E smoke test against ${url}...`);
    const result = await runScenario(
      {
        title: 'SNS投稿のやり方デモ',
        theme: 'modern',
        headless: true,
        outputDir: './output',
        viewport: { width: 1920, height: 1080 },
        steps: [
          {
            action: 'goto',
            url,
            telop: 'まずは投稿画面を開きます',
            subtext: 'ブラウザで対象サービスのURLにアクセスします',
            pauseAfterMs: 800,
          },
          {
            action: 'type',
            selector: '#post-input',
            text: 'anti-browse-capture で操作説明動画を自動作成しました！',
            telop: 'テキスト欄に投稿したい文章を入力します',
            delayMs: 25,
            pauseAfterMs: 800,
          },
          {
            action: 'click',
            selector: '#post-btn',
            telop: '「投稿する」ボタンをクリックします',
            pauseAfterMs: 900,
          },
          {
            action: 'telop',
            telop: 'タイムラインに表示されたら投稿完了です！',
            subtext: 'このように説明テロップ付きMP4が一発で完成します',
            ms: 1000,
            pauseAfterMs: 400,
          },
        ],
      },
      {
        onStep: (i, total, telop) => console.log(`  [${i}/${total}] ${telop}`),
      },
    );

    const stat = fs.statSync(result.outputPath);
    if (stat.size < 10_000) {
      throw new Error(`Rendered MP4 is unexpectedly small (${stat.size} bytes).`);
    }
    console.log(`✅ Modern theme MP4 OK: ${result.outputPath} (${(stat.size / 1024).toFixed(1)} KB)`);

    // Also test re-rendering the same timeline with the "youtube" theme
    const yt = await renderVideo({
      timelinePath: result.recording.timelinePath,
      theme: 'youtube',
      outputPath: path.join(result.recording.sessionDir, 'output_youtube.mp4'),
    });
    const ytStat = fs.statSync(yt.outputPath);
    console.log(`✅ YouTube theme re-render OK: ${yt.outputPath} (${(ytStat.size / 1024).toFixed(1)} KB)`);
  } finally {
    server.close();
  }
}

main().catch((err) => {
  console.error('❌ Smoke test failed:', err);
  process.exit(1);
});
