'use strict';
// Renderizador de Markdown mínimo e seguro (escapa todo HTML de entrada).
// Suporta: títulos, parágrafos, listas, tarefas, código, citações, tabelas, links, imagens,
// negrito/itálico/tachado, regra horizontal e [[wikilinks]] do Obsidian.
(function () {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const safeUrl = (u) => (/^\s*(javascript|data|vbscript):/i.test(u) ? '#' : u);

  function resolve(url, baseDir) {
    if (/^([a-z]+:|#|\/)/i.test(url)) return url;
    const parts = (baseDir ? baseDir.split('/') : []).concat(url.split('/'));
    const out = [];
    for (const p of parts) {
      if (p === '..') out.pop();
      else if (p && p !== '.') out.push(p);
    }
    return '/files/' + out.map(encodeURIComponent).join('/');
  }

  function inline(text, ctx) {
    const codes = [];
    let s = esc(text).replace(/`([^`]+)`/g, (_, c) => {
      codes.push(`<code>${c}</code>`);
      return `\u0000${codes.length - 1}\u0000`;
    });
    s = s
      .replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g, (_, alt, u) =>
        `<img src="${safeUrl(resolve(u, ctx.dir))}" alt="${alt}" loading="lazy">`)
      .replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g, (_, label, u) => {
        const href = safeUrl(resolve(u, ctx.dir));
        const local = href.startsWith('/files/') && /\.(md|markdown|txt)$/i.test(href);
        return local
          ? `<a href="#" data-doc="${esc(decodeURIComponent(href.slice(6)))}">${label}</a>`
          : `<a href="${href}" target="_blank" rel="noopener">${label}</a>`;
      })
      .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, target, label) => {
        const found = ctx.findDoc ? ctx.findDoc(target.trim()) : null;
        const text = label || target;
        return found ? `<a href="#" data-doc="${esc(found)}">${text}</a>` : `<span class="wiki-missing">${text}</span>`;
      })
      .replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2" target="_blank" rel="noopener">$2</a>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/__([^_]+)__/g, '<strong>$1</strong>')
      .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
      .replace(/(^|\W)_([^_\s][^_]*)_(?=\W|$)/g, '$1<em>$2</em>')
      .replace(/~~([^~]+)~~/g, '<del>$1</del>')
      .replace(/==([^=]+)==/g, '<mark>$1</mark>');
    return s.replace(/\u0000(\d+)\u0000/g, (_, i) => codes[i]);
  }

  function table(lines, ctx) {
    const row = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
    const head = row(lines[0]);
    const body = lines.slice(2).map(row);
    return `<div class="table-wrap"><table><thead><tr>${head.map((h) => `<th>${inline(h, ctx)}</th>`).join('')}</tr></thead><tbody>${
      body.map((r) => `<tr>${r.map((c) => `<td>${inline(c, ctx)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  }

  function list(lines, ctx) {
    // Agrupa por indentação para listas aninhadas simples.
    const items = lines.map((l) => {
      const m = l.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
      return { indent: m[1].replace(/\t/g, '  ').length, ordered: /\d/.test(m[2]), text: m[3] };
    });
    let i = 0;
    const build = (level) => {
      const ordered = items[i].ordered;
      let html = ordered ? '<ol>' : '<ul>';
      while (i < items.length && items[i].indent >= level) {
        if (items[i].indent > level) { html = html.replace(/<\/li>$/, '') + build(items[i].indent) + '</li>'; continue; }
        let t = items[i].text;
        let cls = '';
        const task = t.match(/^\[( |x|X)\]\s+(.*)$/);
        if (task) {
          cls = ' class="task"';
          t = `<span class="tick${task[1].trim() ? ' done' : ''}"></span>${inline(task[2], ctx)}`;
        } else t = inline(t, ctx);
        html += `<li${cls}>${t}</li>`;
        i++;
      }
      return html + (ordered ? '</ol>' : '</ul>');
    };
    let out = '';
    while (i < items.length) out += build(items[i].indent);
    return out;
  }

  window.renderMarkdown = function renderMarkdown(src, ctx = {}) {
    // Remove frontmatter YAML (comum no Obsidian)
    src = src.replace(/^---\n[\s\S]*?\n---\n/, '');
    const lines = src.replace(/\r\n?/g, '\n').split('\n');
    const out = [];
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      if (/^\s*$/.test(line)) { i++; continue; }

      const fence = line.match(/^\s*(```|~~~)\s*([\w-]*)/);
      if (fence) {
        const buf = [];
        i++;
        while (i < lines.length && !lines[i].trim().startsWith(fence[1])) buf.push(lines[i++]);
        i++;
        out.push(`<pre><code${fence[2] ? ` data-lang="${esc(fence[2])}"` : ''}>${esc(buf.join('\n'))}</code></pre>`);
        continue;
      }
      const h = line.match(/^(#{1,6})\s+(.*?)\s*#*$/);
      if (h) { out.push(`<h${h[1].length}>${inline(h[2], ctx)}</h${h[1].length}>`); i++; continue; }
      if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { out.push('<hr>'); i++; continue; }
      if (/^\s*>/.test(line)) {
        const buf = [];
        while (i < lines.length && /^\s*>/.test(lines[i])) buf.push(lines[i++].replace(/^\s*>\s?/, ''));
        out.push(`<blockquote>${window.renderMarkdown(buf.join('\n'), ctx)}</blockquote>`);
        continue;
      }
      if (/\|/.test(line) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
        const buf = [];
        while (i < lines.length && /\|/.test(lines[i])) buf.push(lines[i++]);
        out.push(table(buf, ctx));
        continue;
      }
      if (/^\s*([-*+]|\d+[.)])\s+/.test(line)) {
        const buf = [];
        while (i < lines.length && /^\s*([-*+]|\d+[.)])\s+/.test(lines[i])) buf.push(lines[i++]);
        out.push(list(buf, ctx));
        continue;
      }
      const buf = [lines[i++]];
      while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|\s*```|\s*>|\s*([-*+]|\d+[.)])\s+)/.test(lines[i])) buf.push(lines[i++]);
      out.push(`<p>${buf.map((l) => inline(l, ctx)).join('<br>')}</p>`);
    }
    return out.join('\n');
  };
})();
