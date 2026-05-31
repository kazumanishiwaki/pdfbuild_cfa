# 追加機能検討メモ

対象: `pdfbuild_cfa` PDF Booklet Builder

## 現状整理

- WordPress 固定ページ + ACF で入力した内容を、GitHub Actions 経由で Puppeteer PDF に変換する構成。
- テーマ側は PDF 生成/削除、見開き PDF 生成、PDF 管理画面、固定ページ一覧の PDF 状態表示を持つ。
- Node 側は ACF 取得、画像解決、17テンプレートの HTML 生成、通常 PDF と見開き PDF の生成に対応している。
- 運用上の弱点は、生成ジョブの状態追跡、入力検証、PDF品質検査、設定値の一貫性、テンプレート定義の重複に集中している。

## 優先候補

### 1. PDF生成ジョブの状態追跡

管理画面で「生成を開始しました」以上の情報が見えないため、失敗時に GitHub Actions を見に行く必要がある。生成リクエストごとに状態を残し、ページ編集画面と PDF 管理画面から追えるようにする。

実装案:

- `trigger_github_actions_for_page()` / `trigger_github_actions_for_spread_pdf()` で dispatch 前に correlation ID を作る。
- workflow input に `request_id` を追加し、Actions 側の artifact 名や webhook payload に含める。
- WordPress 側に `pdf_booklet_jobs` option または custom post type で、`queued/running/succeeded/failed`、対象ページ、通常/見開き、run URL、開始/終了時刻を保存する。
- `WP_WEBHOOK_URL` を受ける REST endpoint をテーマに追加し、Actions 終了時に状態を更新する。

効果:

- 編集者が WordPress だけで生成中/成功/失敗を確認できる。
- 失敗時に対象ページ、ログURL、最後のエラーを追える。
- 連打や重複生成の抑止にも使える。

推奨度: 高

### 2. ACF入力の事前検証

現在は build 時に空の figure や欠落データを許容して PDF を作れる。ページ保存時または生成直前に、テンプレート別必須フィールドと画像URLの妥当性を検査する。

実装案:

- JS 側のテンプレートスキーマと PHP 側の対応表を `pdf-booklet-theme` と `scripts` で同じ構造に寄せる。
- `fetch-acf.js` に `--validate` または常時 validation を追加し、missing required field を JSON レポート化する。
- WordPress 編集画面の PDF ウィジェットに「不足項目あり」を表示し、生成ボタンを disabled にするか確認付きにする。

効果:

- 画像抜け、キャプション抜け、年表項目の空欄などを PDF 生成前に発見できる。
- GitHub Actions の失敗と、生成されたが内容が欠けている PDF の両方を減らせる。

推奨度: 高

### 3. HTML/PDFプレビューと品質チェック

PDF生成は最終成果物を見るまで結果が分かりにくい。ローカル/Actions で HTML と PDF の検査結果を作り、編集者向けにもプレビュー動線を追加する。

実装案:

- `build-one.js` に `--report` を追加し、画像読み込み失敗、ページ内の空 figure、生成PDFサイズ、ページ数を `booklet-<id>.report.json` に出力する。
- Puppeteer で PDF 前に screenshot を作り、artifact としてアップロードする。
- WordPress 側の PDF 管理画面で `booklet-<id>.html` または preview PNG へのリンクを表示する。

効果:

- 「PDFはできたが画像が欠けている」「見開き相方が見つからず単ページに落ちた」などを検知しやすい。
- デザイン調整時の確認速度が上がる。

推奨度: 中-高

### 4. 設定値とアップロード先の整理

workflow には `FTP_DESTINATION_PATH` を計算するステップがあるが、FTP upload の `server-dir` は固定値になっている。WordPress 側にも生成済み PDF URL の固定ドメイン参照があり、移設時の事故要因になる。

実装案:

- `.github/workflows/generate-pdf.yml` の FTP upload `server-dir` を `${{ env.FTP_TARGET_DIR }}` に統一する。
- `functions.php` の PDF 状態確認 URL は `wp_upload_dir()['baseurl']` ベースにする。
- 設定画面に「アップロード先確認」「公開URL確認」の診断ボタンを追加する。

効果:

- 環境差分に強くなる。
- ステージング/本番、ドメイン変更、ディレクトリ変更のリスクを下げられる。

推奨度: 高

### 5. テンプレート定義の一元化

テンプレート一覧、ACFフィールド、JSレンダリング、CSV/WXR変換のラベル対応が複数ファイルに分散している。新テンプレート追加時の漏れが起きやすい。

実装案:

- `config/templates.json` を作り、template slug、type、表示名、field schema、pdf_page_number field key を集約する。
- Node スクリプトは JSON を直接読む。
- PHP 側は JSON を読み込んで `pdf_booklet_get_supported_templates()` と検証ロジックに使う。
- `scripts/create-pages.js` と `scripts/csv-to-wxr.js` のラベル対応も同じ設定から生成する。

効果:

- 18個目以降のテンプレート追加が安全になる。
- ラベル表記ゆれや ACF field key 漏れを減らせる。

推奨度: 中

## 先に直したい運用リスク

- サンプルの `page-index.json` が環境依存の絶対パスを持つと、見開き生成が別環境で失敗する。これは今回、相対ファイル名で index を生成し、古い絶対パスはディレクトリ走査にフォールバックする形で修正済み。
- `functions.php` に常時 `error_log()` とブラウザ `console.log()` が多く、本番ログが膨らみやすい。`PDF_BOOKLET_DEBUG` のような定数で制御したい。
- GitHub token 入力が通常の text input になっている。少なくとも password input にし、可能なら定数/環境変数優先にする。
- `additional_page_ids` は設定画面にあるが、単体生成フローでは使われていない。廃止するか、通常生成でも同時取得に使うか決める。
- 見開き PDF で相方ページが見つからない場合に単ページへフォールバックして成功扱いになる。運用上は失敗扱いか warning レポート付きにしたほうがよい。

## 推奨ロードマップ

1. 設定値とアップロード先の整理
2. PDF生成ジョブの状態追跡
3. ACF入力の事前検証
4. HTML/PDFプレビューと品質チェック
5. テンプレート定義の一元化

最初に着手するなら、影響範囲が小さく事故防止効果が高い「設定値とアップロード先の整理」がよい。次に「PDF生成ジョブの状態追跡」を入れると、以降の検証や品質チェックも WordPress 管理画面に載せやすくなる。
