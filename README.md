# pdfbuild_cfa — PDF Booklet Builder

WordPress（固定ページ＋ACF）で入力したコンテンツを、GitHub Actions 上で PDF ブックレット化し、
FTP で WordPress の `uploads/pdf-booklet/` に配置するワークフローです（長楽館 / cfakyoto.com 冊子用）。

## アーキテクチャ

```
WordPress (pages + ACF)
        │  REST API (wp/v2, acf/v3)
        ▼
scripts/fetch-acf.js      → content-<id>.json / id-slug-map.json
        ▼
scripts/build-one.js      → HTML（インライン生成）→ Puppeteer → booklet-<id>.pdf
        ▲   (scripts/build-batch.js が複数ページを並列ビルド)
        ▼
FTP アップロード（.github/workflows/generate-pdf.yml）
```

- **HTML→PDF は Puppeteer（Chromium）** を使用。Vivliostyle / EJS / Tailwind は現在未使用です。
- 通常モードは A4 横、見開き（spread）モードは A3 横で左右ページを並べて出力します。

## ディレクトリ
- `scripts/` — Node.js ビルダー（下表）
- `pdf-booklet-theme/` — WordPress テーマ（テンプレート＋ACF＋管理UI）。詳細は同梱の README。
- `data/` — ページ作成用 CSV など
- `examples/dummy/` — ローカル検証用のサンプル content JSON
- `.github/workflows/generate-pdf.yml` — CI パイプライン

## スクリプト
| ファイル | 役割 |
|---|---|
| `fetch-acf.js` | WP REST からページ＋ACFを取得し `content-<id>.json` を生成（WAF回避・JWT/Basic認証・見開き隣接ページ自動発見） |
| `build-one.js` | content JSON 1件を HTML 化し Puppeteer で PDF 生成（`--spread` で見開き、`--suffix` で接尾辞） |
| `build-batch.js` | `content-*.json` を一括ビルド（`--concurrency N` で並列）、`page-index.json` を生成 |
| `create-pages.js` | CSV から WP ページを REST 経由で作成し、ACF `pdf_page_number` を設定 |
| `csv-to-wxr.js` | CSV を WordPress インポート用 WXR (XML) に変換 |

## ローカル実行
```bash
npm install                 # puppeteer を取得（PDF 生成に必要）

# サンプルから HTML+PDF を一括生成（並列 3）
node scripts/build-batch.js --src examples/dummy --out out --pdf --concurrency 3

# 単一ページ / 見開き
node scripts/build-one.js --json examples/dummy/content-demo.json --out out --pdf
node scripts/build-one.js --json examples/dummy/content-2.json --out out --pdf --spread --suffix -spread
```
Puppeteer 未導入時は HTML のみ生成され、PDF はスキップされます。

## 環境変数（CI / fetch-acf.js）
- `WP_URL`（必須）、`WP_JWT` もしくは `WP_BASIC_USER` / `WP_BASIC_PASS`
- `SPREAD_MODE`、`DISCOVER_ADJACENT_BY_PAGENUM`、`CONCURRENCY`、`ALLOW_DUMMY`
- FTP: `FTP_SERVER` / `FTP_USERNAME` / `FTP_PASSWORD` / `FTP_DESTINATION_PATH`

## テンプレート（17種）
① 見出し＋本文 ／ ②③ 大見出し＋（見出し＋本文）×2,3 ／ ④〜⑦ （画像＋キャプション）×1〜4 ／
⑧ 年表 ／ ⑨ 見出し＋左右カラム本文 ／ ⑩〜⑮ 見出し＋左本文＋右画像キャプション×1〜5 ／
⑯ 画像キャプションのみ ／ ⑰ 画像キャプション×3（中1小2）

## 既知の未使用ファイル（レガシー）
旧 Vivliostyle / Tailwind 構成の名残で、現行パイプラインからは参照されていません：
`templates/*.ejs`、`css/`、`tailwind.config.js`、`src/input.css`、`user-style.css`
