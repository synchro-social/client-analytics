const fs = require('fs');
const path = require('path');

const index = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

function ok(condition, message) {
  if (!condition) {
    console.error('FAIL:', message);
    process.exitCode = 1;
    return;
  }
  console.log('PASS:', message);
}

function cut(from, to) {
  const start = index.indexOf(from);
  const end = index.indexOf(to, start);
  return start >= 0 && end > start ? index.slice(start, end) : '';
}

const preview = cut('function _calPreviewBarHtml(p)', 'function closeCalPreview()');
ok(preview.length > 0, 'Calendar month/week preview is present');
// Since 22 Dec 2026 the preview is a window with the Sheet's own card in it, so a post's links have one drawing and the
// rest of this file reads that one. A field drawn a second time here is how Month and the Sheet drift apart.
ok(
  /_calRenderInlineCard\(p, /.test(preview) && !/thumbnail_url|asset_url|caption|_status\b/.test(preview),
  "the preview holds the Sheet's own card and draws no part of a post by itself"
);
const card = cut('function _calRenderInlineCard(', '_calPhoneSectionHtml(');
ok(
  /_calLinkFieldHtml\(pid, 'thumbnail_url', p\.thumbnail_url, [^\n]*\n\s*\$\{_calLinkFieldHtml\(pid, 'asset_url', p\.asset_url, /.test(card),
  'the card shows thumbnail_url through the shared link row, right beside the video link'
);
const link = cut('function _calLinkFieldHtml(', 'function _calOnLinkInput(');
ok(
  /href="\$\{_calEscAttr\(href\)\}" target="_blank" rel="noopener noreferrer"/.test(link) && !/data-tip="\$\{[^"]*\b(v|href)\b/.test(link),
  'the link row escapes the address and keeps it out of the tooltip'
);
ok(/btn\('Open in Sheet'/.test(preview) && !/Edit in Organizer/.test(preview), 'the button names the view as its tab does: Sheet');

if (!process.exitCode) console.log('calendar-preview-thumbnail-link checks passed');
