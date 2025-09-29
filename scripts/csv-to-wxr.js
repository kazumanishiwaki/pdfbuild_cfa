#!/usr/bin/env node
/*
  Convert CSV (page_number,title,template_label) -> WXR (WordPress XML) for import.
  Usage:
    node scripts/csv-to-wxr.js --from data/pages-to-create.csv --out out/pages-for-import.wxr.xml [--status draft|publish] [--parent 0]

  Notes:
    - Sets page template via _wp_page_template meta.
    - Sets ACF 'pdf_page_number' via meta and binds field key via '_pdf_page_number'.
    - Requires ACF field groups present on the site so field keys match.
*/

import fs from 'node:fs';
import path from 'node:path';

function parseArgs() {
  const args = process.argv.slice(2);
  const opts = { out: 'out/pages-for-import.wxr.xml', status: 'draft', parent: 0 };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--from') opts.from = args[++i];
    else if (a === '--out') opts.out = args[++i];
    else if (a === '--status') opts.status = args[++i];
    else if (a === '--parent') opts.parent = parseInt(args[++i] || '0', 10) || 0;
  }
  return opts;
}

// Label -> template slug mapping (covers your provided labels)
const LABEL_TO_SLUG = {
  'PDF Booklet: ① 見出し＋本文': 'template-heading-text.php',
  'PDF Booklet: ② 大見出し＋（見出し＋本文）×2': 'template-main-heading-2.php',
  'PDF Booklet: ② 大見出し＋（見出し＋本文）×２': 'template-main-heading-2.php',
  'PDF Booklet: ③ 大見出し＋（見出し＋本文）×3': 'template-main-heading-3.php',
  'PDF Booklet: ③ 大見出し＋（見出し＋本文）×３': 'template-main-heading-3.php',
  'PDF Booklet: ④ 画像＋キャプション': 'template-image-caption-1.php',
  'PDF Booklet: ⑤ （画像＋キャプション）×2': 'template-image-caption-2.php',
  'PDF Booklet: ⑤ （画像＋キャプション）×２': 'template-image-caption-2.php',
  'PDF Booklet: ⑥ （画像＋キャプション）×3': 'template-image-caption-3.php',
  'PDF Booklet: ⑥ （画像＋キャプション）×３': 'template-image-caption-3.php',
  'PDF Booklet: ⑦ （画像＋キャプション）×4': 'template-image-caption-4.php',
  'PDF Booklet: ⑦ （画像＋キャプション）×４': 'template-image-caption-4.php',
  'PDF Booklet: ⑧ 年表（年、月、出来事）×100': 'template-timeline.php',
  'PDF Booklet: ⑨ 見出し＋左右カラム本文': 'template-heading-two-columns-text.php',
  'PDF Booklet: ⑩ 見出し＋左本文＋右画像キャプション': 'template-heading-text-image-1.php',
  'PDF Booklet: ⑩ 見出し＋左右本文＋右画像キャプション': 'template-heading-text-image-1.php', // 記載ゆれ対応
  'PDF Booklet: ⑪ 見出し＋左本文＋右画像キャプション×2': 'template-heading-text-image-2.php',
  'PDF Booklet: ⑪ 見出し＋左右本文＋右画像キャプション×2': 'template-heading-text-image-2.php',
  'PDF Booklet: ⑫ 見出し＋左本文＋右画像キャプション×3（大1中2）': 'template-heading-text-image-3-large-medium.php',
  'PDF Booklet: ⑫ 見出し＋左右本文＋右画像キャプション×3（大1中2）': 'template-heading-text-image-3-large-medium.php',
  'PDF Booklet: ⑬ 見出し＋左本文＋右画像キャプション×4（大1小3）': 'template-heading-text-image-4-large-small.php',
  'PDF Booklet: ⑬ 見出し＋左右本文＋右画像キャプション×4（大1小3）': 'template-heading-text-image-4-large-small.php',
  'PDF Booklet: ⑭ 見出し＋左本文＋右画像キャプション×4（中4）': 'template-heading-text-image-4-medium.php',
  'PDF Booklet: ⑭ 見出し＋左右本文＋右画像キャプション×4（中4）': 'template-heading-text-image-4-medium.php',
  'PDF Booklet: ⑮ 見出し＋左本文＋右画像キャプション×5（中2小3）': 'template-heading-text-image-5-medium-small.php',
  'PDF Booklet: ⑮ 見出し＋左右本文＋右画像キャプション×5（中2小3）': 'template-heading-text-image-5-medium-small.php',
  'PDF Booklet: ⑯ 画像キャプションのみ': 'template-image-caption-only.php'
};

// Template slug -> ACF field key for pdf_page_number
const SLUG_TO_ACF_KEY = {
  'template-heading-text.php': 'field_heading_text_pdf_page_number',
  'template-main-heading-2.php': 'field_main_heading_2_pdf_page_number',
  'template-main-heading-3.php': 'field_main_heading_3_pdf_page_number',
  'template-image-caption-1.php': 'field_image_caption_1_pdf_page_number',
  'template-image-caption-2.php': 'field_image_caption_2_pdf_page_number',
  'template-image-caption-3.php': 'field_image_caption_3_pdf_page_number',
  'template-image-caption-4.php': 'field_image_caption_4_pdf_page_number',
  'template-timeline.php': 'field_timeline_pdf_page_number',
  'template-heading-two-columns-text.php': 'field_heading_two_columns_text_pdf_page_number',
  'template-heading-text-image-1.php': 'field_heading_text_image_1_pdf_page_number',
  'template-heading-text-image-2.php': 'field_heading_text_image_2_pdf_page_number',
  'template-heading-text-image-3-large-medium.php': 'field_heading_text_image_3_large_medium_pdf_page_number',
  'template-heading-text-image-4-large-small.php': 'field_heading_text_image_4_large_small_pdf_page_number',
  'template-heading-text-image-4-medium.php': 'field_heading_text_image_4_medium_pdf_page_number',
  'template-heading-text-image-5-medium-small.php': 'field_heading_text_image_5_medium_small_pdf_page_number',
  'template-image-caption-only.php': 'field_image_caption_only_pdf_page_number',
  'template-image-caption-3-medium-small.php': 'field_image_caption_3_medium_small_pdf_page_number'
};

function readCsv(file) {
  const raw = fs.readFileSync(file, 'utf-8');
  const lines = raw.split(/\r?\n/).filter(Boolean);
  const header = lines.shift().split(',');
  const idx = {
    page_number: header.indexOf('page_number'),
    title: header.indexOf('title'),
    template_label: header.indexOf('template_label')
  };
  if (idx.page_number < 0 || idx.title < 0 || idx.template_label < 0) {
    throw new Error('CSV must include headers: page_number,title,template_label');
  }
  const rows = [];
  for (const line of lines) {
    const cols = line.split(',');
    const page_number = parseInt(cols[idx.page_number], 10);
    const title = cols[idx.title];
    const template_label = cols[idx.template_label];
    if (!Number.isFinite(page_number) || !title || !template_label) continue;
    rows.push({ page_number, title, template_label });
  }
  return rows;
}

function escXml(s = '') {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function cdata(s = '') { return `<![CDATA[${s}]]>`; }

function nowStr() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const yyyy = d.getFullYear();
  const mm = pad(d.getMonth() + 1);
  const dd = pad(d.getDate());
  const hh = pad(d.getHours());
  const mi = pad(d.getMinutes());
  const ss = pad(d.getSeconds());
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}:${ss}`;
}

function buildWxr(items, status = 'draft', parent = 0) {
  const date = nowStr();
  const header = `<?xml version="1.0" encoding="UTF-8" ?>\n` +
`<rss version="2.0"
  xmlns:excerpt="http://wordpress.org/export/1.2/excerpt/"
  xmlns:content="http://purl.org/rss/1.0/modules/content/"
  xmlns:wfw="http://wellformedweb.org/CommentAPI/"
  xmlns:dc="http://purl.org/dc/elements/1.1/"
  xmlns:wp="http://wordpress.org/export/1.2/"
>
<channel>
  <title>PDF Booklet Import</title>
  <link>https://example.com/</link>
  <description>Generated import file</description>
  <wp:wxr_version>1.2</wp:wxr_version>
  <generator>csv-to-wxr</generator>\n`;

  const body = items.map((it, idx) => {
    const slug = LABEL_TO_SLUG[it.template_label];
    if (!slug) throw new Error(`Unknown template label: ${it.template_label}`);
    const fieldKey = SLUG_TO_ACF_KEY[slug];
    if (!fieldKey) throw new Error(`No ACF field key mapping for slug: ${slug}`);
    const postName = `page-${it.page_number}`;
    const title = escXml(it.title);
    return `  <item>
    <title>${title}</title>
    <dc:creator><![CDATA[admin]]></dc:creator>
    <guid isPermaLink="false">import-${it.page_number}-${idx}</guid>
    <description></description>
    <content:encoded>${cdata('')}</content:encoded>
    <excerpt:encoded>${cdata('')}</excerpt:encoded>
    <wp:post_id>${100000 + it.page_number}</wp:post_id>
    <wp:post_date>${date}</wp:post_date>
    <wp:post_date_gmt>${date}</wp:post_date_gmt>
    <wp:comment_status>closed</wp:comment_status>
    <wp:ping_status>closed</wp:ping_status>
    <wp:post_name>${postName}</wp:post_name>
    <wp:status>${status}</wp:status>
    <wp:post_parent>${parent}</wp:post_parent>
    <wp:menu_order>0</wp:menu_order>
    <wp:post_type>page</wp:post_type>
    <wp:post_password></wp:post_password>
    <wp:is_sticky>0</wp:is_sticky>
    <wp:postmeta>
      <wp:meta_key>_wp_page_template</wp:meta_key>
      <wp:meta_value>${cdata(slug)}</wp:meta_value>
    </wp:postmeta>
    <wp:postmeta>
      <wp:meta_key>pdf_page_number</wp:meta_key>
      <wp:meta_value>${cdata(String(it.page_number))}</wp:meta_value>
    </wp:postmeta>
    <wp:postmeta>
      <wp:meta_key>_pdf_page_number</wp:meta_key>
      <wp:meta_value>${cdata(fieldKey)}</wp:meta_value>
    </wp:postmeta>
  </item>`;
  }).join('\n');

  const footer = `\n</channel>\n</rss>\n`;
  return header + body + footer;
}

function ensureDir(p) { fs.mkdirSync(path.dirname(p), { recursive: true }); }

async function main() {
  const { from, out, status, parent } = parseArgs();
  if (!from) {
    console.error('Usage: node scripts/csv-to-wxr.js --from data/pages-to-create.csv --out out/pages-for-import.wxr.xml [--status draft|publish] [--parent 0]');
    process.exit(1);
  }

  const rows = readCsv(from);
  const wxr = buildWxr(rows, status, parent);
  ensureDir(out);
  fs.writeFileSync(out, wxr, 'utf-8');
  console.log(`✅ WXR written: ${out} (${rows.length} items)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
