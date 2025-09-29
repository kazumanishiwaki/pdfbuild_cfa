#!/usr/bin/env node
/*
  Create WordPress pages from a CSV plan.
  Usage:
    node scripts/create-pages.js --from data/pages-to-create.csv [--status draft|publish] [--parent <id>]

  Requires env:
    WP_URL (base site URL)
    WP_JWT or WP_BASIC_USER + WP_BASIC_PASS (one of them)

  CSV format (UTF-8, with header):
    page_number,title,template_label
*/

import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import http from 'node:http';

function parseArgs() {
  const args = process.argv.slice(2);
  const opts = { status: 'draft' };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--from') opts.from = args[++i];
    else if (a === '--status') opts.status = args[++i];
    else if (a === '--parent') opts.parent = parseInt(args[++i]);
  }
  return opts;
}

const TEMPLATE_LABEL_TO_SLUG = {
  'PDF Booklet: ① 見出し＋本文': 'template-heading-text.php',
  'PDF Booklet: ② 大見出し＋（見出し＋本文）×2': 'template-main-heading-2.php',
  'PDF Booklet: ③ 大見出し＋（見出し＋本文）×3': 'template-main-heading-3.php',
  'PDF Booklet: ④ 画像＋キャプション': 'template-image-caption-1.php',
  'PDF Booklet: ⑤ （画像＋キャプション）×2': 'template-image-caption-2.php',
  'PDF Booklet: ⑥ （画像＋キャプション）×3': 'template-image-caption-3.php',
  'PDF Booklet: ⑦ （画像＋キャプション）×4': 'template-image-caption-4.php',
  'PDF Booklet: ⑧ 年表（年、月、出来事）×100': 'template-timeline.php',
  'PDF Booklet: ⑨ 見出し＋左右カラム本文': 'template-heading-two-columns-text.php',
  'PDF Booklet: ⑩ 見出し＋左右本文＋右画像キャプション': 'template-heading-text-image-1.php',
  'PDF Booklet: ⑪ 見出し＋左右本文＋右画像キャプション×2': 'template-heading-text-image-2.php',
  'PDF Booklet: ⑫ 見出し＋左右本文＋右画像キャプション×3（大1中2）': 'template-heading-text-image-3-large-medium.php',
  'PDF Booklet: ⑬ 見出し＋左右本文＋右画像キャプション×4（大1小3）': 'template-heading-text-image-4-large-small.php',
  'PDF Booklet: ⑭ 見出し＋左右本文＋右画像キャプション×4（中4）': 'template-heading-text-image-4-medium.php',
  'PDF Booklet: ⑮ 見出し＋左右本文＋右画像キャプション×5（中2小3）': 'template-heading-text-image-5-medium-small.php',
  'PDF Booklet: ⑯ 画像キャプションのみ': 'template-image-caption-only.php'
};

function httpRequest(method, url, headers = {}, body = undefined) {
  return new Promise((resolve, reject) => {
    const isHttps = url.startsWith('https');
    const lib = isHttps ? https : http;
    const data = body ? JSON.stringify(body) : undefined;
    const req = lib.request(url, {
      method,
      headers: {
        'Accept': 'application/json',
        'Content-Type': 'application/json',
        ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}),
        ...headers
      }
    }, (res) => {
      let chunks = '';
      res.on('data', (c) => (chunks += c));
      res.on('end', () => {
        const status = res.statusCode || 0;
        if (status >= 200 && status < 300) {
          try { resolve({ status, json: chunks ? JSON.parse(chunks) : {} }); }
          catch { resolve({ status, json: {} }); }
        } else {
          resolve({ status, error: chunks });
        }
      });
    });
    req.on('error', (err) => reject(err));
    if (data) req.write(data);
    req.end();
  });
}

function buildAuthHeadersFromEnv() {
  const WP_JWT = process.env.WP_JWT || '';
  const WP_BASIC_USER = process.env.WP_BASIC_USER || process.env.WP_APP_USER || '';
  const WP_BASIC_PASS = process.env.WP_BASIC_PASS || process.env.WP_APP_PASS || '';
  if (WP_JWT) return { Authorization: `Bearer ${WP_JWT}` };
  if (WP_BASIC_USER && WP_BASIC_PASS) {
    const token = Buffer.from(`${WP_BASIC_USER}:${WP_BASIC_PASS}`).toString('base64');
    return { Authorization: `Basic ${token}` };
  }
  return {};
}

function readCsv(file) {
  const raw = fs.readFileSync(file, 'utf-8');
  const lines = raw.split(/\r?\n/).filter(Boolean);
  const header = lines.shift().split(',');
  const idx = {
    page_number: header.indexOf('page_number'),
    title: header.indexOf('title'),
    template_label: header.indexOf('template_label')
  };
  const rows = [];
  for (const line of lines) {
    // Simple CSV (no quoted commas in our data)
    const cols = line.split(',');
    rows.push({
      page_number: parseInt(cols[idx.page_number]),
      title: cols[idx.title],
      template_label: cols[idx.template_label]
    });
  }
  return rows;
}

async function createPage(base, headers, { title, templateSlug, status, parent }) {
  const root = base.replace(/\/$/, '');
  const url = `${root}/wp-json/wp/v2/pages`;
  const payload = { title, status, template: templateSlug };
  if (parent && Number.isFinite(parent)) payload.parent = parent;
  const res = await httpRequest('POST', url, headers, payload);
  if (res.status >= 200 && res.status < 300) return res.json;
  throw new Error(`Create page failed (${res.status}): ${res.error || ''}`);
}

async function updateAcfPageNumber(base, headers, pageId, pageNumber) {
  const root = base.replace(/\/$/, '');
  const url = `${root}/wp-json/acf/v3/pages/${encodeURIComponent(pageId)}`;
  const payload = { fields: { pdf_page_number: pageNumber } };
  const res = await httpRequest('POST', url, headers, payload);
  if (res.status >= 200 && res.status < 300) return true;
  // Try PATCH as a fallback
  const res2 = await httpRequest('PATCH', url, headers, payload);
  if (res2.status >= 200 && res2.status < 300) return true;
  throw new Error(`ACF update failed (${res.status}/${res2.status})`);
}

async function main() {
  const { from, status = 'draft', parent } = parseArgs();
  if (!from) {
    console.error('Usage: node scripts/create-pages.js --from data/pages-to-create.csv [--status draft|publish] [--parent <id>]');
    process.exit(1);
  }
  const WP_URL = process.env.WP_URL || '';
  if (!WP_URL) {
    console.error('WP_URL is required');
    process.exit(1);
  }
  const authHeaders = buildAuthHeadersFromEnv();
  if (!authHeaders.Authorization) {
    console.warn('⚠️ No auth provided. Creating pages will likely fail unless site allows unauthenticated page creation.');
  }

  const rows = readCsv(from);
  console.log(`📝 Loaded ${rows.length} row(s) from ${from}`);

  let ok = 0, fail = 0;
  for (const row of rows) {
    const templateSlug = TEMPLATE_LABEL_TO_SLUG[row.template_label];
    if (!templateSlug) {
      console.warn(`⚠️ Unknown template label: ${row.template_label} (title: ${row.title}) - skipping`);
      fail++;
      continue;
    }
    try {
      console.log(`➕ Creating page: [${row.page_number}] ${row.title} -> ${templateSlug}`);
      const created = await createPage(WP_URL, authHeaders, {
        title: row.title,
        templateSlug,
        status,
        parent
      });
      console.log(`   ✅ Created: ID=${created.id}, link=${created.link || ''}`);
      try {
        await updateAcfPageNumber(WP_URL, authHeaders, created.id, row.page_number);
        console.log(`   ✅ Set ACF pdf_page_number=${row.page_number}`);
      } catch (e) {
        console.warn(`   ⚠️ Could not set pdf_page_number: ${e.message}`);
      }
      ok++;
    } catch (e) {
      console.error(`   ❌ Failed to create page: ${e.message}`);
      fail++;
    }
  }

  console.log(`\n🎯 Done. Success=${ok}, Failed=${fail}`);
  if (fail > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

