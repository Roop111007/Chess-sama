/* Drag-and-drop (pick up, drop, release) + chess.com-style blue premoves for
   the puzzle board (#board), bot board (#botBoard) and online board (#onlineBoard). */
(function () {
  'use strict';
  const css = document.createElement('style');
  css.textContent = `
  #board,#botBoard,#onlineBoard{touch-action:none;-webkit-user-select:none;user-select:none}
  /* chess.com-style premove squares, in blue (both the from and to squares) */
  #onlineBoard .online-premove-source,#onlineBoard .online-premove-target{opacity:1!important;outline:none!important;
    box-shadow:inset 0 0 0 100vmax rgba(20,95,230,.55)!important}
  #onlineBoard .online-premove-source:not(.legal):after,#onlineBoard .online-premove-target:not(.legal):after{content:none!important}
  #botBoard .premove-source,#botBoard .premove-target{box-shadow:inset 0 0 0 100vmax rgba(20,95,230,.55)!important}
  .sq.premove{box-shadow:inset 0 0 0 100vmax rgba(20,95,230,.55)!important}
  /* drag feedback */
  .dd-over{box-shadow:inset 0 0 0 4px rgba(255,255,255,.75)!important}
  .dd-ghost{position:fixed;z-index:100000;pointer-events:none;display:flex;align-items:center;justify-content:center;
    line-height:1;transform:translate(-50%,-50%) scale(1.15);filter:drop-shadow(0 4px 6px rgba(0,0,0,.45))}
  `;
  document.head.appendChild(css);

  const BOARDS = '#board,#botBoard,#onlineBoard';
  const THRESHOLD = 5;
  let st = null;           // active press/drag state
  let suppressClickUntil = 0;

  const pieceNode = el => el.querySelector('.piece') || el;
  const hasPiece = el => !!pieceNode(el).textContent.trim() && !el.classList.contains('hidden');
  const squareAt = (board, x, y) => {
    const t = document.elementFromPoint(x, y);
    const sq = t && t.closest && t.closest(BOARDS) === board ? [...board.children].find(c => c.contains(t)) : null;
    return sq || null;
  };

  document.addEventListener('pointerdown', e => {
    if (st || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const board = e.target.closest && e.target.closest(BOARDS);
    if (!board) return;
    const sq = [...board.children].find(c => c.contains(e.target));
    if (!sq || !hasPiece(sq)) return;
    st = { board, idx: [...board.children].indexOf(sq), id: e.pointerId, x: e.clientX, y: e.clientY, drag: false, over: null };
  }, true);

  document.addEventListener('pointermove', e => {
    if (!st || e.pointerId !== st.id) return;
    if (!st.drag) {
      if (Math.hypot(e.clientX - st.x, e.clientY - st.y) < THRESHOLD) return;
      startDrag();
    }
    e.preventDefault();
    st.ghost.style.left = e.clientX + 'px';
    st.ghost.style.top = e.clientY + 'px';
    const over = squareAt(st.board, e.clientX, e.clientY);
    if (over !== st.over) {
      if (st.over) st.over.classList.remove('dd-over');
      if (over) over.classList.add('dd-over');
      st.over = over;
    }
  }, true);

  function startDrag() {
    const { board } = st;
    let src = board.children[st.idx];
    // pick the piece up: select it so legal-move dots show while dragging
    if (!src.classList.contains('selected')) { src.click(); src = board.children[st.idx]; }
    st.drag = true;
    const p = pieceNode(src), cs = getComputedStyle(p), sqCs = getComputedStyle(src);
    const g = document.createElement('div');
    g.className = 'dd-ghost';
    g.textContent = p.textContent.trim();
    g.style.width = g.style.height = src.getBoundingClientRect().width + 'px';
    g.style.fontSize = (parseFloat(cs.fontSize) || parseFloat(sqCs.fontSize) || 32) + 'px';
    g.style.fontFamily = cs.fontFamily;
    g.style.fontWeight = cs.fontWeight;
    g.style.color = cs.color;
    g.style.textShadow = cs.textShadow;
    g.style.webkitTextStroke = cs.webkitTextStroke;
    document.body.appendChild(g);
    st.ghost = g;
    st.srcPiece = p; st.srcColor = p.style.color; st.srcOpacity = p.style.opacity;
    p.style.opacity = '0.25';
  }

  function finish(e, cancel) {
    const s = st; st = null;
    if (!s || !s.drag) return;
    s.ghost.remove();
    if (s.over) s.over.classList.remove('dd-over');
    if (s.srcPiece) { s.srcPiece.style.opacity = s.srcOpacity; s.srcPiece.style.color = s.srcColor; }
    suppressClickUntil = Date.now() + 400;
    if (cancel) return;
    const target = squareAt(s.board, e.clientX, e.clientY);
    const tIdx = target ? [...s.board.children].indexOf(target) : -1;
    // drop on another square -> make (or premove) the move; elsewhere -> release, piece stays selected
    if (tIdx >= 0 && tIdx !== s.idx) s.board.children[tIdx].click();
  }

  document.addEventListener('pointerup', e => {
    if (!st || e.pointerId !== st.id) return;
    if (st.drag) { e.stopImmediatePropagation(); e.preventDefault(); }
    finish(e, false);
  }, true);
  document.addEventListener('pointercancel', e => { if (st) finish(e, true); }, true);

  // swallow the browser click that follows a drag (real user events only)
  document.addEventListener('click', e => {
    if (e.isTrusted && Date.now() < suppressClickUntil && e.target.closest && e.target.closest(BOARDS)) {
      e.stopImmediatePropagation(); e.preventDefault();
    }
  }, true);

  // right-click on a board cancels queued premoves (like chess.com)
  document.addEventListener('contextmenu', e => {
    if (e.target.closest && e.target.closest(BOARDS)) {
      e.preventDefault();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    }
  }, true);
})();
