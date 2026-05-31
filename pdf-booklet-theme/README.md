# PDF Booklet Theme (WordPress)

固定ページ＋ACF（Advanced Custom Fields）で入力した内容を、外部の Node.js ビルダーで
PDF ブックレット化するための WordPress テーマです。テーマは「入力UI（テンプレート選択＋ACFフィールド）」と
「管理画面からのPDF生成トリガー（GitHub Actions 起動）」を担当し、実際の HTML→PDF 変換は
リポジトリ直下の `scripts/`（Node.js + Puppeteer）が行います。

## 構成ファイル
- `style.css` … テーマヘッダ（有効化に必要）
- `functions.php` … テンプレート登録、ACF 同期、管理UI（PDF生成/削除/見開きボタン）、GitHub Actions 連携
- `index.php` … フォールバック
- `template-*.php` … 17種のページテンプレート（管理画面の「ページ属性 > テンプレート」で選択）
- `acf-json/` … 各テンプレートに対応する ACF フィールドグループ定義（自動同期）

## 使い方
1. テーマを `wp-content/themes/pdf-booklet-theme/` に配置して有効化（ACF プラグインが必要）。
2. ページを作成し、「ページ属性 > テンプレート」で `PDF Booklet: …` を選択。
3. 表示された ACF フィールド（見出し・本文・画像・キャプション等）を入力して保存。
4. 「PDFブックレット」ウィジェットの「PDF生成」ボタン、または `PDFブックレット管理` 画面から生成。
   → GitHub Actions（`generate-pdf.yml`）が起動し、`fetch-acf.js` でデータ取得 →
     `build-one.js`（インライン HTML 生成）→ Puppeteer で PDF 化 → FTP で uploads に配置。

## 認証
- `wp-json` が公開されていれば JWT/Basic 認証なしでも動作します。
- 非公開ページや REST 制限がある場合は、GitHub Actions の Secrets に `WP_JWT` または
  `WP_BASIC_USER` / `WP_BASIC_PASS` を設定してください。

## 補足
- HTML→PDF は **Puppeteer**（Chromium）を使用します（Vivliostyle / EJS / Tailwind は使用していません）。
- `template-text-photo2.php` は後方互換用のフォールバック種別名で、テーマには同梱されていません
  （未知テンプレート時の既定レイアウトとして `build-one.js` 内で使用）。
