'use strict';
// Plugin do Docsify usado nas wikis do Vinco (/wiki/<id>/).
// - pastas da barra lateral viram itens recolhíveis (abrem sozinhas até o documento atual);
// - arquivos que não são .md (PDF, imagens…) abrem em nova aba;
// - avisa o painel (janela pai) da página atual, para reabrir no mesmo ponto depois.
(function () {
  var KEY = 'painel.wiki.open' + location.pathname;

  function loadOpen() {
    try { return new Set(JSON.parse(sessionStorage.getItem(KEY)) || []); } catch (e) { return new Set(); }
  }
  function saveOpen(set) {
    try { sessionStorage.setItem(KEY, JSON.stringify(Array.from(set))); } catch (e) { /* sem storage */ }
  }

  function folderPath(li) {
    var parts = [];
    var node = li;
    while (node) {
      if (node.classList && node.classList.contains('folder')) parts.unshift(node.dataset.label);
      node = node.parentElement ? node.parentElement.closest('li') : null;
    }
    return parts.join('/');
  }

  function setupFolders() {
    var nav = document.querySelector('.sidebar-nav');
    if (!nav) return;
    var open = loadOpen();

    nav.querySelectorAll('li').forEach(function (li) {
      if (li.dataset.folderReady) return;
      var ul = null;
      for (var i = 0; i < li.children.length; i++) if (li.children[i].tagName === 'UL') ul = li.children[i];
      var first = li.firstElementChild;
      // Item de arquivo com sub-índice (títulos) começa com <a>: não é pasta
      if (!ul || (first && first.tagName === 'A')) return;
      li.dataset.folderReady = '1';
      li.classList.add('folder');
      var text = '';
      while (li.firstChild && li.firstChild !== ul) {
        text += li.firstChild.textContent;
        li.removeChild(li.firstChild);
      }
      var label = document.createElement('span');
      label.className = 'folder-label';
      label.textContent = text.trim();
      label.setAttribute('role', 'button');
      label.tabIndex = 0;
      li.dataset.label = label.textContent;
      li.insertBefore(label, ul);
      var toggle = function () {
        li.classList.toggle('open');
        var set = loadOpen();
        var key = folderPath(li);
        if (li.classList.contains('open')) set.add(key); else set.delete(key);
        saveOpen(set);
      };
      label.addEventListener('click', toggle);
      label.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); }
      });
    });

    nav.querySelectorAll('li.folder').forEach(function (li) {
      if (open.has(folderPath(li))) li.classList.add('open');
    });
    // Abre as pastas até o documento atual
    var active = nav.querySelector('li.active');
    var node = active ? active.parentElement.closest('li') : null;
    while (node) {
      if (node.classList.contains('folder')) node.classList.add('open');
      node = node.parentElement ? node.parentElement.closest('li') : null;
    }
    if (active && active.scrollIntoView) active.scrollIntoView({ block: 'nearest' });
  }

  // Tipo de cada arquivo da árvore (vira ícone pelo CSS). Não-md chegam como "<arquivo>.view".
  var TYPES = {
    md: 'doc', markdown: 'doc', txt: 'text', log: 'text',
    pdf: 'pdf', html: 'web', htm: 'web',
    json: 'code', yml: 'code', yaml: 'code', xml: 'code',
    csv: 'sheet', xlsx: 'sheet', docx: 'word', pptx: 'slides', zip: 'archive',
    png: 'image', jpg: 'image', jpeg: 'image', gif: 'image', svg: 'image', webp: 'image',
    mp4: 'video', webm: 'video', mov: 'video', mkv: 'video',
    mp3: 'audio', wav: 'audio', ogg: 'audio', m4a: 'audio'
  };
  function typeOf(href) {
    var h = href || '';
    try { h = decodeURIComponent(h); } catch (e) { /* mantém */ }
    h = h.split('?')[0];
    if (!/\.view$/i.test(h)) return 'doc';
    var m = h.replace(/\.view$/i, '').match(/\.([a-z0-9]+)$/i);
    return (m && TYPES[m[1].toLowerCase()]) || 'file';
  }
  function fileIcons() {
    document.querySelectorAll('.sidebar-nav li > a').forEach(function (a) {
      if (a.dataset.type || a.closest('.app-sub-sidebar')) return;
      a.dataset.type = typeOf(a.getAttribute('href'));
    });
  }

  // Botão "Copiar" em todo bloco de código
  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
    return new Promise(function (resolve, reject) {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy') ? resolve() : reject(new Error('copy')); } catch (e) { reject(e); }
      ta.remove();
    });
  }
  function copyButtons() {
    document.querySelectorAll('.markdown-section pre').forEach(function (pre) {
      if (pre.querySelector(':scope > .copy-code')) return;
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'copy-code';
      btn.textContent = 'Copiar';
      btn.setAttribute('aria-label', 'Copiar código');
      btn.addEventListener('click', function () {
        var code = pre.querySelector('code');
        copyText((code || pre).innerText.replace(/\n$/, '')).then(function () {
          btn.textContent = 'Copiado';
          btn.classList.add('done');
        }, function () {
          btn.textContent = 'Falhou';
        });
        setTimeout(function () { btn.textContent = 'Copiar'; btn.classList.remove('done'); }, 1600);
      });
      pre.appendChild(btn);
    });
  }

  // Índice "Nesta página": títulos do documento aberto, dentro do próprio documento.
  // Tela larga: coluna fixa à direita, marcando a seção atual. Tela estreita: bloco recolhível no topo.
  var WIDE = window.matchMedia('(min-width: 1100px)');

  function pageToc() {
    var section = document.querySelector('.markdown-section');
    var content = document.querySelector('.content');
    if (!section || !content) return;
    var old = document.querySelector('.page-toc');
    if (old) old.remove();
    content.classList.remove('has-toc');

    var heads = Array.prototype.filter.call(section.querySelectorAll('h2, h3, h4'), function (h) {
      return h.id && h.textContent.trim();
    });
    if (heads.length < 2) return;

    var toc = document.createElement('details');
    toc.className = 'page-toc';
    toc.open = WIDE.matches;
    var summary = document.createElement('summary');
    summary.textContent = 'Nesta página';
    toc.appendChild(summary);
    var list = document.createElement('ol');
    heads.forEach(function (h) {
      var li = document.createElement('li');
      li.className = 'toc-' + h.tagName.toLowerCase();
      var a = document.createElement('a');
      var anchor = h.querySelector('a.anchor');
      a.href = anchor ? anchor.getAttribute('href') : '#' + h.id;
      a.textContent = h.textContent.trim();
      a.dataset.id = h.id;
      li.appendChild(a);
      list.appendChild(li);
    });
    toc.appendChild(list);

    // Fica logo depois do título principal (no celular aparece no topo do documento)
    var h1 = section.querySelector('h1');
    if (h1 && h1.nextSibling) section.insertBefore(toc, h1.nextSibling);
    else section.insertBefore(toc, section.firstChild);
    content.classList.add('has-toc');
    spy();
  }

  // Marca no índice a seção que está na tela
  function spy() {
    var toc = document.querySelector('.page-toc');
    if (!toc) return;
    var links = toc.querySelectorAll('a[data-id]');
    var current = null;
    for (var i = 0; i < links.length; i++) {
      var h = document.getElementById(links[i].dataset.id);
      if (h && h.getBoundingClientRect().top <= 120) current = links[i];
    }
    if (!current && links.length) current = links[0];
    for (var j = 0; j < links.length; j++) links[j].classList.toggle('active', links[j] === current);
    if (current && WIDE.matches) {
      var box = toc.getBoundingClientRect();
      var r = current.getBoundingClientRect();
      if (r.top < box.top || r.bottom > box.bottom) current.scrollIntoView({ block: 'nearest' });
    }
  }

  var ticking = false;
  window.addEventListener('scroll', function () {
    if (ticking) return;
    ticking = true;
    window.requestAnimationFrame(function () { ticking = false; spy(); });
  }, { passive: true });
  WIDE.addEventListener('change', function () {
    var toc = document.querySelector('.page-toc');
    if (toc) toc.open = WIDE.matches;
  });

  function externalFiles() {
    document.querySelectorAll('a[href^="/files/"]').forEach(function (a) {
      a.target = '_blank';
      a.rel = 'noopener';
    });
  }

  window.painelWikiPlugin = function (hook, vm) {
    hook.doneEach(function () {
      setupFolders();
      fileIcons();
      copyButtons();
      pageToc();
      externalFiles();
      try {
        if (window.parent !== window) {
          window.parent.postMessage({ type: 'painel-wiki-route', path: vm.route.path }, location.origin);
        }
      } catch (e) { /* fora do painel */ }
    });
  };
})();
