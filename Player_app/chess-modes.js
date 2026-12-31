(() => {
'use strict';
const $ = id => document.getElementById(id);
const URL_BASE='https://sbhznkcdtqvdmlltvyqy.supabase.co';
const KEY='sb_publishable_np3kLhsYXPG1Sr_fzp0zsA_5e5AWe2t';
let client, worker, ready=false, busy=false, engineFailed=false, engineFallbackTried=false, task=null, taskQueue=[], game=null, color='w', selected=null, pendingPremove=[], saved=new Set(), reviewGame=null, lastBotRow=null, lastRatingUpdate=null, lastRatedGameId=null, clockTimer=null, searchTimer=null, startupTimer=null, clockRemaining={w:0,b:0}, clockStamp=0, gameGeneration=0, resetting=false, dragStartSquare=null, suppressBoardClickUntil=0;
function el(tag, text, cls){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;}
async function supa(){if(!window.supabase)throw Error('Supabase did not load');if(!client)client=window.supabase.createClient(URL_BASE,KEY);let s=await client.auth.getSession();if(s.error)throw s.error;if(!s.data.session){let a=await client.auth.signInAnonymously();if(a.error)throw a.error;}return client;}
function status(t,bad){const n=$('botStatus');if(n){n.textContent=t;n.style.color=bad?'#ff8585':'';}}
function failEngine(reason, sourceWorker){
  if(sourceWorker && worker && worker!==sourceWorker)return;
  clearTimeout(startupTimer);startupTimer=null;
  clearTimeout(searchTimer);searchTimer=null;
  const activeTask=task,queued=taskQueue.splice(0),failedWorker=worker;
  worker=null;task=null;busy=false;ready=false;resetting=false;engineFailed=true;
  try{failedWorker?.terminate();}catch(_){}
  const error=new Error(reason);
  if(activeTask?.type==='eval'||activeTask?.type==='review')activeTask.reject?.(error);
  const botTask=activeTask?.type==='bot'?activeTask:queued.find(x=>x.type==='bot');
  for(const item of queued){if(item!==botTask)item.reject?.(error);}
  if(botTask)playFallbackBot(botTask,reason);
  else status(reason,true);
}
function initEngine(){
  if(worker||engineFailed)return;
  const js=new URL(engineFallbackTried?'./stockfish/stockfish-19-single.js':'./stockfish/stockfish-19-lite-single.js',location.href).href;
  status('Loading Stockfish engine…');
  let instance=null;
  try{
    instance=new Worker(js);
    worker=instance;
    startupTimer=setTimeout(()=>{
      if(worker===instance&&!ready)failEngine('Stockfish did not finish loading. The bot will use legal moves until the page is reloaded.',instance);
    },60000);
    instance.onmessage=e=>{
      if(worker!==instance)return;
      const line=String(e.data||'');
      try{
        if(line==='uciok'){
          instance.postMessage('setoption name Threads value 1');
          instance.postMessage('isready');
          return;
        }
        if(line==='readyok'){
          clearTimeout(startupTimer);startupTimer=null;
          ready=true;resetting=false;status('');run();
          return;
        }
        if(line.startsWith('info ')&&(task?.type==='eval'||task?.type==='review')){
          const cp=line.match(/\bscore cp (-?\d+)/),mate=line.match(/\bscore mate (-?\d+)/),pv=line.match(/\bpv\s+(.+)$/),depth=line.match(/\bdepth\s+(\d+)/);
          if(cp)task.score=(task.fen.split(' ')[1]==='b'?-1:1)*(+cp[1]);
          if(mate)task.score=(task.fen.split(' ')[1]==='b'?-1:1)*(Math.sign(+mate[1])*(9999+Math.abs(+mate[1])));
          if(pv&&task.type==='review'){
            const d=depth?+depth[1]:0;
            if(d>=(task.pvDepth||0)){task.pvDepth=d;task.pv=pv[1].trim().split(/\s+/).filter(m=>/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(m));}
          }
          return;
        }
        if(!line.startsWith('bestmove'))return;
        const completedTask=task;
        clearTimeout(searchTimer);searchTimer=null;
        busy=false;task=null;
        if(resetting){
          ready=false;
          instance.postMessage('ucinewgame');
          instance.postMessage('isready');
          return;
        }
        if(completedTask?.type==='bot'){
          const uci=line.trim().split(/\s+/)[1];
          if(game&&completedTask.generation===gameGeneration&&game.fen()===completedTask.fen&&!game.game_over()&&!game.__saved){
            let moved=false;
            try{
              if(uci&&uci!=='(none)'&&/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci)){
                const move={from:uci.slice(0,2),to:uci.slice(2,4)};
                if(uci[4])move.promotion=uci[4];
                const played=game.move(move);
                if(!played)throw new Error('Stockfish returned an illegal move.');
                selected=null;animateBoardMove($('botBoard'),uci.slice(0,2),uci.slice(2,4),glyph(played),render);moved=true;void finishBot();if(pendingPremove)void playPendingPremove();
              }
            }catch(err){
              playFallbackBot(completedTask,err.message||'Stockfish move was invalid.');
              moved=true;
            }
            if(!moved)playFallbackBot(completedTask,'Stockfish did not return a legal move.');
          }
        }else if(completedTask?.type==='hint'){
          const uci=line.trim().split(/\s+/)[1];
          if(uci&&uci!=='(none)'&&game&&completedTask.generation===gameGeneration&&game.fen()===completedTask.fen){
            const move=game.moves({verbose:true}).find(x=>x.from===uci.slice(0,2)&&x.to===uci.slice(2,4));
            $('learnFeedback').textContent=move?'Hint: '+move.san+' may be a strong continuation.':'No hint available.';
          }else $('learnFeedback').textContent='Stockfish did not return a hint.';
          render();
        }else if(completedTask?.type==='eval'){
          completedTask.resolve(completedTask.score||0);
        }else if(completedTask?.type==='review'){
          const uci=line.trim().split(/\s+/)[1],valid=uci&&/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci);
          const pv=Array.isArray(completedTask.pv)?completedTask.pv.slice():[];
          if(!pv.length&&valid)pv.push(uci);
          completedTask.resolve({score:completedTask.score||0,bestmove:valid?uci:(pv[0]||null),pv});
        }
        run();
      }catch(err){
        if(task?.type==='bot')failEngine('Stockfish response failed: '+(err.message||err),instance);
        else{
          const failed=task;task=null;busy=false;
          failed?.reject?.(err);
          status('Stockfish response failed: '+(err.message||err),true);
          run();
        }
      }
    };
    instance.onerror=e=>{
      if(!engineFallbackTried){
        engineFallbackTried=true;
        try{instance.terminate();}catch(_){}
        if(worker===instance)worker=null;
        ready=false;busy=false;task=null;
        initEngine();
        return;
      }
      failEngine('Stockfish worker error: '+(e.message||'engine worker could not start')+'. Analysis is unavailable.',instance);
    };
    instance.onmessageerror=()=>{
      failEngine('Stockfish sent an unreadable response. Using legal moves.',instance);
    };
    instance.postMessage('uci');
  }catch(err){
    failEngine('Stockfish could not start: '+(err.message||err)+'. Using legal moves.',instance||undefined);
  }
}
function resetEngineForNewGame(){
  gameGeneration++;taskQueue.length=0;
  if(!worker){task=null;return;}
  if(busy){
    task?.reject?.(new Error('Engine task cancelled because a new game started.'));
    task=null;resetting=true;
    try{worker.postMessage('stop');}catch(err){failEngine('Stockfish could not stop: '+err.message,worker);}
    return;
  }
  task=null;
  if(ready){
    ready=false;
    try{worker.postMessage('ucinewgame');worker.postMessage('isready');}
    catch(err){failEngine('Stockfish could not reset: '+err.message,worker);}
  }
}
function enqueueTask(next){
  if(!next)return;
  if(engineFailed){
    if(next.type==='bot')playFallbackBot(next,'Stockfish is unavailable.');
    else{
      next.reject?.(new Error('Stockfish is unavailable.'));
      if(next.type==='hint')$('learnFeedback').textContent='Stockfish is unavailable. The bot can still make legal moves.';
    }
    return;
  }
  taskQueue.push(next);
  if(!worker)initEngine();
  run();
}
function playFallbackBot(t,reason){
  if(!t||t.type!=='bot'||!game||t.generation!==gameGeneration||game.fen()!==t.fen||game.__saved)return;
  if(game.game_over()){void finishBot();return;}
  const legal=game.moves({verbose:true});
  if(!legal.length){void finishBot();return;}
  const m=legal[Math.floor(Math.random()*legal.length)];
  try{
    const move={from:m.from,to:m.to};
    if(m.promotion)move.promotion=m.promotion;
    const played=game.move(move);
    if(!played)throw new Error('No legal fallback move was accepted.');
    selected=null;render();
    status('Bot played a legal fallback move. '+reason,true);
    void finishBot();
    if(pendingPremove)void playPendingPremove();
  }catch(err){
    status('Bot could not move: '+err.message,true);
  }
}
function evaluate(fen){
  return new Promise((resolve,reject)=>{
    if(engineFailed){reject(new Error('Stockfish is unavailable.'));return;}
    enqueueTask({type:'eval',fen,score:0,resolve,reject});
  });
}
function analysePosition(fen){
 return new Promise((resolve,reject)=>{
  if(engineFailed){reject(new Error('Stockfish is unavailable.'));return;}
  enqueueTask({type:'review',fen,score:0,pv:[],resolve,reject});
 });
}
function pvToSan(fen,uciMoves){
 const g=new Chess(fen),san=[];
 for(const uci of (uciMoves||[])){if(!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci))break;const move={from:uci.slice(0,2),to:uci.slice(2,4)};if(uci[4])move.promotion=uci[4];const played=g.move(move);if(!played)break;san.push(played.san);}
 return san;
}
function run(){
  if(!ready||busy)return;
  if(!task)task=taskQueue.shift()||null;
  if(!task)return;
  busy=true;
  const runningTask=task;
  clearTimeout(searchTimer);
  searchTimer=setTimeout(()=>{
    if(task!==runningTask)return;
    if(runningTask.type==='bot'){
      failEngine('Stockfish search timed out. Using a legal fallback move.',worker);
    }else{
      task=null;busy=false;searchTimer=null;
      runningTask.reject?.(new Error('Stockfish search timed out.'));
      status('Stockfish search timed out.',true);
      run();
    }
  },runningTask.type==='review'?60000:12000);
  try{
    if(runningTask.type==='bot'){
      const elo=+runningTask.elo||800;
      const skill=Math.max(0,Math.min(20,Math.round((elo-200)/100)));
      worker.postMessage('setoption name UCI_LimitStrength value true');
      worker.postMessage('setoption name UCI_Elo value '+Math.max(1320,Math.min(3190,elo)));
      worker.postMessage('setoption name Skill Level value '+skill);
      worker.postMessage('position fen '+runningTask.fen);
      worker.postMessage('go movetime '+Math.max(600,Math.min(2400,Math.round(500+elo*0.85))));
    }else{
      worker.postMessage('setoption name UCI_LimitStrength value false');
      worker.postMessage('position fen '+runningTask.fen);
      worker.postMessage('go depth '+(runningTask.type==='hint'?11:runningTask.type==='review'?10:10));
    }
  }catch(err){
    if(runningTask.type==='bot')failEngine('Stockfish request failed: '+(err.message||err)+'. Using legal moves.',worker);
    else{
      clearTimeout(searchTimer);searchTimer=null;task=null;busy=false;
      runningTask.reject?.(err);
      status('Stockfish request failed: '+err.message,true);
      run();
    }
  }
}
function releaseEngine(){
  if(task?.type==='eval'||task?.type==='review'||taskQueue.some(x=>x.type==='eval'||x.type==='review'))return false;
  clearTimeout(startupTimer);startupTimer=null;
  clearTimeout(searchTimer);searchTimer=null;
  const old=worker;
  worker=null;ready=false;busy=false;task=null;taskQueue.length=0;resetting=false;engineFailed=false;
  try{old?.terminate();}catch(_){}
  return true;
}
function glyph(p){return p?({w:{k:'♔',q:'♕',r:'♖',b:'♗',n:'♘',p:'♙'},b:{k:'♚',q:'♛',r:'♜',b:'♝',n:'♞',p:'♟'}}[p.color][p.type]):'';}
function drawBoard(root,g,sel,bottom,onClick){root.__boardClick=onClick;root.__boardBottom=bottom;if(!root.__dragHandlers){root.__dragHandlers=true;root.addEventListener('pointerdown',e=>{const cell=e.target.closest('[data-square]');if(!cell||!root.contains(cell)||e.button!==0)return;root.__dragFrom=cell.dataset.square;root.__dragPointer=e.pointerId;/* Do not capture the pointer on pointerdown: capture retargets the native click to the board root and breaks square onclick handlers. */cell.classList.add('drag-source');});root.addEventListener('pointerup',e=>{const from=root.__dragFrom;root.__dragFrom=null;root.querySelectorAll('.drag-source').forEach(n=>n.classList.remove('drag-source'));if(!from)return;let under=document.elementFromPoint(e.clientX,e.clientY);const cell=under?.closest?.('[data-square]');const to=cell&&root.contains(cell)?cell.dataset.square:null;if(to&&to!==from){suppressBoardClickUntil=Date.now()+500;root.__dragClickSuppress=true;root.__boardClick?.(from);root.__boardClick?.(to);}});const clear=()=>{root.__dragFrom=null;root.querySelectorAll('.drag-source').forEach(n=>n.classList.remove('drag-source'));};root.addEventListener('pointercancel',clear);root.addEventListener('lostpointercapture',clear);}root.classList.remove('piece-classic','piece-bold','piece-outline','piece-soft','piece-royal','piece-glass','piece-neon','piece-flat','piece-carved','piece-minimal','piece-mono','piece-pixel');const style=localStorage.getItem('chessforge_piecestyle')||'classic';root.classList.add('piece-'+style);root.innerHTML='';const showLegal=$('legalmoves')?.checked!==false;const rows=g.board();const previewMoves=root.id==='botBoard'?pendingPremove:[];const previewMap=new Map(),previewSources=new Set();if(previewMoves.length){const pg=new Chess(g.fen());for(const q of previewMoves){try{setMyTurn(pg);const piece=pg.get(q.from);if(!piece)continue;previewSources.add(q.from);previewMap.set(q.to,{glyph:glyph(piece),distance:Math.abs(q.from.charCodeAt(0)-q.to.charCodeAt(0))+Math.abs(+q.from[1]-+q.to[1])});pg.move({from:q.from,to:q.to,promotion:'q'});}catch(_){}}}for(let y=0;y<8;y++)for(let x=0;x<8;x++){const r=bottom?y:7-y,c=bottom?x:7-x,sq=String.fromCharCode(97+c)+(8-r);let p=rows[r][c];const b=el('button',glyph(p),'online-square '+((r+c)%2===0?'light':'dark'));b.type='button';b.dataset.square=sq;if(previewSources.has(sq)){b.textContent='';b.classList.add('premove-source');}if(previewMap.has(sq)){const mark=previewMap.get(sq);b.textContent=mark.glyph;b.classList.add('premove-target');b.style.setProperty('--premove-tint',(28+Math.min(1,mark.distance/10)*48)+'%');}if(sq===sel)b.classList.add('selected');if(showLegal&&sel&&g.moves({square:sel,verbose:true}).some(m=>m.to===sq))b.classList.add('legal');if($('coordinates')?.checked!==false){if(x===0){const rank=el('span',sq[1],'board-coordinate rank');b.append(rank);}if(y===7){const file=el('span',sq[0],'board-coordinate file');b.append(file);}}b.onclick=()=>{if(Date.now()<suppressBoardClickUntil)return;onClick(sq);};root.appendChild(b);}}
function animateBoardMove(root,from,to,pieceGlyph,redraw){const a=root?.querySelector('[data-square="'+from+'"]')?.getBoundingClientRect();const b=root?.querySelector('[data-square="'+to+'"]')?.getBoundingClientRect();redraw();const target=root?.querySelector('[data-square="'+to+'"]');if(!a||!b||!pieceGlyph||!target?.animate)return;const ghost=el('span',pieceGlyph);Object.assign(ghost.style,{position:'fixed',left:a.left+'px',top:a.top+'px',width:a.width+'px',height:a.height+'px',display:'flex',alignItems:'center',justifyContent:'center',fontSize:getComputedStyle(target).fontSize,lineHeight:'1',pointerEvents:'none',zIndex:'10001',color:'#f8f8f2',textShadow:'0 1px 3px #0008'});const previousOpacity=target.style.opacity;target.style.opacity='0';document.body.appendChild(ghost);const anim=ghost.animate([{transform:'translate(0,0)'},{transform:'translate('+(b.left-a.left)+'px,'+(b.top-a.top)+'px)'}],{duration:320,easing:'cubic-bezier(.16,1,.3,1)'});const cleanup=()=>{target.style.opacity=previousOpacity;ghost.remove();};anim.onfinish=cleanup;anim.oncancel=cleanup;}
function applyDesktopBotBoardLayout(){
 const panel=$('botGamePanel'),area=panel?.querySelector('.bot-board-area'),board=$('botBoard'),bar=$('botEvalBar');
 if(!panel||!area||!board||!panel.classList.contains('bot-game-fullscreen'))return;
 const nodes=['botGameTitle','botSettingsButton','botTurn','botMoves','botClock','learnFeedback','botStatus','botPostGame','botRatingResult'].map(id=>$(id));
 const arrows=panel.querySelector('.bot-arrows'),drawer=$('botMoveDrawer'),actions=panel.querySelector('.bot-actions'),exit=$('botExitGame'),controlBox=$('botControlBox');
 const reset=node=>{if(node)node.style.cssText='';};
 if(window.innerWidth<1000||!window.matchMedia('(pointer:fine)').matches){
  if(drawer)drawer.classList.add('hidden');
  panel.style.cssText='';
  [area,board,bar,...nodes,arrows,drawer,actions,exit,controlBox].forEach(reset);
  area.style.cssText='display:grid;grid-template-columns:22px minmax(0,1fr);gap:6px;width:min(100%,560px);margin:auto;align-items:stretch;';
  board.style.cssText='width:min(calc(100vw - 42px),calc(100dvh - 330px),560px);aspect-ratio:1;margin:auto;';
  return;
 }
 const vw=window.innerWidth,vh=window.innerHeight,size=Math.floor(Math.min(vw*.51,vh-105,790)),right='63vw';
 const set=(node,css)=>{if(node)node.style.cssText=css;};
 panel.style.cssText='position:fixed!important;inset:0!important;z-index:10000!important;display:block!important;width:100vw!important;height:100dvh!important;max-width:none!important;margin:0!important;padding:0!important;overflow:hidden!important;box-sizing:border-box!important;';
 set(nodes[0],'position:absolute;left:12.4vw;top:2.7vh;width:auto;max-width:none;margin:0;text-align:left;font-size:clamp(18px,1.3vw,24px);');
 set(nodes[1],'position:absolute;right:3vw;top:2.5vh;width:44px;height:44px;padding:0;z-index:4;');
 set(nodes[2],'position:absolute;left:'+right+';right:10.8vw;top:3vh;width:auto;max-width:none;margin:0;text-align:left;font-size:clamp(19px,1.7vw,27px);font-weight:800;');
 set(area,'position:absolute;left:10.8vw;top:51.5%;transform:translateY(-50%);display:grid;grid-template-columns:16px '+size+'px;grid-template-rows:'+size+'px;gap:9px;width:'+(size+25)+'px;height:'+size+'px;max-width:none;margin:0;align-items:stretch;');
 set(bar,'display:block;width:16px;height:'+size+'px;grid-column:1;grid-row:1;');
 set(board,'display:grid;grid-column:2;grid-row:1;width:'+size+'px;height:'+size+'px;max-width:none;max-height:none;aspect-ratio:1;margin:0;grid-template-columns:repeat(8,minmax(0,1fr));grid-template-rows:repeat(8,minmax(0,1fr));');
 set(nodes[3],'display:none;');
 if(drawer){drawer.classList.remove('hidden');set(drawer,'display:block;visibility:visible;position:absolute;z-index:2;left:'+right+';right:10.8vw;top:12.5vh;bottom:31vh;overflow:auto;margin:0;padding:16px;border:1px solid #ffffff20;border-radius:15px;background:#111e30;box-sizing:border-box;');}
 set(arrows,'position:static;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:40px;gap:8px;width:100%;height:40px;min-height:0;margin:0;');
 set(actions,'position:static;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:repeat(2,minmax(0,1fr));grid-auto-flow:row;gap:8px;width:100%;height:100%;min-height:0;max-width:none;margin:0;align-items:stretch;overflow:hidden;');
 if(actions)actions.querySelectorAll('button').forEach(button=>{button.style.cssText='display:flex;visibility:visible;position:static;inset:auto;transform:none;box-sizing:border-box;width:100%;height:100%;min-width:0;min-height:0;padding:6px 8px;white-space:normal;justify-content:center;align-items:center;'});
 set(controlBox,'position:absolute;left:'+right+';right:10.8vw;top:auto;bottom:3vh;width:auto;height:210px;min-height:190px;max-height:210px;display:grid;grid-template-columns:minmax(0,1fr);grid-template-rows:28px 40px minmax(0,1fr);align-content:stretch;gap:8px;box-sizing:border-box;padding:12px;border:1px solid #ffffff24;border-radius:15px;background:#111e30;overflow:hidden;');
  set(nodes[4],'position:static;display:flex;align-items:center;justify-content:center;width:100%;height:28px;min-height:0;margin:0;padding:0;text-align:center;font-size:clamp(19px,1.8vw,24px);line-height:1.1;font-weight:800;');
 set(nodes[5],'position:absolute;left:-10000px;');
 set(nodes[6],'position:absolute;left:-10000px;');
 set(nodes[7],'position:absolute;left:'+right+';right:10.8vw;top:auto;bottom:1vh;width:auto;max-width:none;margin:0;');
 set(nodes[8],'position:absolute;left:'+right+';right:10.8vw;top:auto;bottom:1vh;width:auto;max-width:none;margin:0;');
 set(exit,'position:static;display:flex;width:100%;min-width:0;min-height:38px;margin:0;justify-content:center;');
}
window.addEventListener('resize',()=>requestAnimationFrame(applyDesktopBotBoardLayout));
function render(){botReviewPly=game.history().length;drawBoard($('botBoard'),game,selected,color==='w',clickSquare);if($('botCancelPremove'))$('botCancelPremove').disabled=!pendingPremove.length;$('botTurn').textContent=game.game_over()?'Game finished':game.turn()===color?'Your turn':(window.__botName||'Bot')+' is thinking…';const h=game.history();$('botMoves').textContent=h.map((m,i)=>(i%2===0?(Math.floor(i/2)+1)+'. ':'')+m).join(' ');$('botUndo').disabled=h.length<2;$('botHint').disabled=busy||game.turn()!==color||game.game_over();$('botMoveList').innerHTML='';h.forEach((m,i)=>{const b=el('button',(Math.floor(i/2)+1)+(i%2?'… ':' . ')+m,'bot-move-item');b.onclick=()=>showBotMove(i+1);$('botMoveList').append(b);});$('botMoveCount').textContent=h.length+' half-moves';}
function setMyTurn(board){
 const f=board.fen().split(' ');
 f[1]=color;
 f[3]='-'; // clear en passant
 board.load(f.join(' '));
}
async function clickSquare(sq){
 if(!game||game.game_over()||botReviewPly<game.history().length)return;
 if(busy&&game.turn()===color)return;
 const p=game.get(sq);
 if(game.turn()!==color){
  if(localStorage.getItem('chessforge_premove')==='0')return;
  const projected=new Chess(game.fen());
  setMyTurn(projected);
  for(const q of pendingPremove){
   if(!projected.move({from:q.from,to:q.to,promotion:'q'}))break;
   setMyTurn(projected); // back to your turn after EVERY move
  }
  const pp=projected.get(sq);
  if(selected){const from=selected,source=projected.get(from);if(pp&&pp.color===color){selected=sq;render();return;}if(source&&source.color===color){const valid=projected.moves({square:from,verbose:true}).find(m=>m.to===sq);if(valid){pendingPremove.push({from,to:sq});selected=null;render();$('learnFeedback').textContent=pendingPremove.length+' premove(s) queued';return;}}}
  selected=pp&&pp.color===color?sq:null;render();return;
 }
 if(selected){
  const m=game.moves({square:selected,verbose:true}).find(x=>x.to===sq);
  if(m){
   const from=selected,before=game.fen(),moving=game.get(from);let promotion;if(m.flags.includes('p')){promotion=await window.chooseChessPromotion?.();if(!promotion)return;}game.move({from,to:sq,...(promotion?{promotion}:{})});
   selected=null;animateBoardMove($('botBoard'),from,sq,glyph(moving),render);if($('learnMode')?.checked)await learnFeedback(before,game.fen());
   if(game.game_over()){finishBot();return;}
   enqueueTask({type:'bot',elo:+$('botElo').value,fen:game.fen(),generation:gameGeneration});return;
  }
 }
 selected=p&&p.color===color?sq:null;render();
}
async function playPendingPremove(){
 const queued=pendingPremove.shift();
 if(!queued||!game||game.game_over()||game.turn()!==color)return;
 const move=game.moves({square:queued.from,verbose:true}).find(m=>m.to===queued.to);
 if(!move){pendingPremove=[];selected=null;render();$('learnFeedback').textContent='Premove queue cancelled: the position changed and the next move is no longer legal.';return;}
 let promotion;if(move.flags.includes('p')){promotion=await window.chooseChessPromotion?.();if(!promotion){pendingPremove=[];selected=null;render();return;}}const before=game.fen();game.move({from:queued.from,to:queued.to,...(promotion?{promotion}:{})});
 selected=null;render();$('learnFeedback').textContent=pendingPremove.length+' premove(s) remaining';
 if($('learnMode')?.checked)await learnFeedback(before,game.fen());
 if(game.game_over()){void finishBot();return;}
 enqueueTask({type:'bot',elo:+$('botElo').value,fen:game.fen(),generation:gameGeneration});
}
async function analyseCurrentBotGame(){
 if(!game||!game.history().length){status('Play at least one move before reviewing.',true);return;}
 try{
  let row=lastBotRow;
  if(!row)row={id:null,game_type:'bot',player_color:color,result:game.game_over()?(game.in_checkmate()?(game.turn()==='w'?'0-1':'1-0'):game.in_draw()?'1/2-1/2':'*'):'*',moves:game.history().slice(),analysis:null};
  await review(row);
 }catch(e){status('Could not open game review: '+e.message,true);}
}
function tickClock(){if(!game||game.game_over()||!clockTimer)return;const now=Date.now(),turn=game.turn();clockRemaining[turn]-=(now-clockStamp)/1000;clockStamp=now;if(clockRemaining[turn]<=0){clockRemaining[turn]=0;clearInterval(clockTimer);clockTimer=null;if(localStorage.getItem('chessforge_expertMode')!=='1')$('botClock').textContent='Time expired — '+(turn==='w'?'Black':'White')+' wins on time.';flagFall(turn);return;}if(localStorage.getItem('chessforge_expertMode')!=='1')$('botClock').textContent='White '+Math.floor(clockRemaining.w/60)+':'+String(Math.ceil(clockRemaining.w%60)).padStart(2,'0')+' · Black '+Math.floor(clockRemaining.b/60)+':'+String(Math.ceil(clockRemaining.b%60)).padStart(2,'0');}
async function flagFall(turn){if(!game||game.__saved)return;game.__saved=true;try{const result=turn==='w'?'0-1':'1-0';lastBotRow=await save({type:'bot',opponent:window.__botName||'Stockfish',color,result,pgn:game.pgn(),fen:game.fen(),moves:game.history()});status('Time expired · game saved. Bot matches do not affect your online rating.');}catch(e){status('Time expired. '+(lastBotRow?'Rating update failed: ':'Could not save game: ')+e.message,true);}void analyseCurrentBotGame();}
function undoBot(){if(!game||busy||game.history().length<2||game.game_over())return;game.undo();game.undo();clockStamp=Date.now();selected=null;render();$('learnFeedback').textContent='Undid the last move pair.';if(game.turn()!==color){$('botTurn').textContent=(window.__botName||'Bot')+' is thinking…';enqueueTask({type:'bot',elo:+$('botElo').value,fen:game.fen(),generation:gameGeneration});}}
let botReviewPly=0;function showBotMove(ply){if(!game)return;const h=game.history();botReviewPly=Math.max(0,Math.min(h.length,ply));if(botReviewPly===h.length){returnLiveBoard();return;}const g=new Chess();for(let i=0;i<botReviewPly;i++)g.move(h[i]);drawBoard($('botBoard'),g,null,color==='w',()=>{});$('botTurn').textContent='Position after '+botReviewPly+' of '+h.length+' half-moves';$('botMoveDrawer').classList.add('hidden');$('botShowMoves').disabled=botReviewPly===0;$('botReturnLive').disabled=false;}
function returnLiveBoard(){if(!game)return;botReviewPly=game.history().length;drawBoard($('botBoard'),game,selected,color==='w',clickSquare);$('botTurn').textContent=game.game_over()?'Game finished':game.turn()===color?'Your turn':(window.__botName||'Bot')+' is thinking…';$('botMoveDrawer').classList.add('hidden');$('botShowMoves').disabled=botReviewPly===0;$('botReturnLive').disabled=true;}
function hintBot(){if(!game||busy||game.turn()!==color)return;$('learnFeedback').textContent='Finding a strong move…';enqueueTask({type:'hint',fen:game.fen(),generation:gameGeneration});}
function syncBotEvalBar(){const enabled=!!$('learnMode')?.checked;const bar=$('botEvalBar');const area=$('botBoard')?.parentElement;if(bar)bar.style.display=enabled?'':'none';if(area)area.style.gridTemplateColumns=enabled?'22px minmax(0,1fr)':'minmax(0,1fr)';}
function updateEvalBar(id,score,loss){const bar=$(id);if(!bar)return;const raw=Number(score)||0,mate=Math.abs(raw)>=9999,cp=mate?Math.sign(raw)*2000:raw;const fill=bar.querySelector('.fill');const label=bar.querySelector('.score');const normalized=50+46*Math.tanh(cp/450);if(fill)fill.style.height=Math.max(4,Math.min(96,normalized))+'%';if(label)label.textContent=mate?(raw>0?'M':'-M')+Math.max(1,Math.abs(Math.round(Math.abs(raw)-9999))):(raw>0?'+':'')+(raw/100).toFixed(2);const lossNode=$(id+'Loss');if(lossNode)lossNode.textContent=loss==null?'':loss.toFixed(2)+' pawn loss';}
 async function learnFeedback(before,after){const box=$('learnFeedback');box.className='status learn-result is-thinking';box.textContent='Analysing your move with Stockfish…';try{const a=await evaluate(before),b=await evaluate(after);const loss=Math.max(0,color==='w'?a-b:b-a),gain=Math.max(0,color==='w'?b-a:a-b);updateEvalBar('botEvalBar',b,loss/100);let label,cls;if(gain>=120){label='Genius';cls='genius';}else if(gain>=50){label='Brilliant';cls='brilliant';}else if(loss<=5){label='Best';cls='best';}else if(loss<=18){label='Excellent';cls='excellent';}else if(loss<=55){label='Good';cls='good';}else if(loss<=140){label='Inaccuracy';cls='inaccuracy';}else{label='Blunder';cls='blunder';}box.className='status learn-result '+cls;box.textContent=label+' · '+(loss/100).toFixed(2)+' pawn estimated loss'+(gain>=100?' · evaluation improved by '+(gain/100).toFixed(2)+' pawns':'')+'.';}catch(e){box.className='status learn-result';box.textContent='Move played; engine analysis unavailable.';}}
function botName(elo){const names={200:'Pip',400:'Sprout',600:'Rook',800:'Knight',1000:'Bishop',1200:'Castle',1400:'Queen',1600:'Duke',1800:'Champion',2000:'Master',2200:'Grandmaster',2400:'Titan',2600:'Oracle',2800:'Deep Blue',3000:'Alpha',3200:'Atlas'};return (names[elo]||'Stockfish')+' · '+elo+' Elo';}
function showPostGame(){
 const controls=$('botPostGame');if(controls)controls.classList.remove('hidden');
 $('botTurn').textContent='Game finished';
 $('botUndo').disabled=true;$('botUndo').classList.add('hidden');
 $('botHint').disabled=true;$('botHint').classList.add('hidden');
 let modal=$('botGameOverModal');
 if(!modal){
  modal=el('div',undefined,'bot-gameover-backdrop');modal.id='botGameOverModal';
  const card=el('section',undefined,'bot-gameover-card');
  card.append(el('h2','Game finished'));
  const summary=el('p','Preparing your game statistics…','bot-gameover-summary');summary.id='botGameOverSummary';card.append(summary);
  const stats=el('div',undefined,'bot-gameover-stats');stats.id='botGameOverStats';
  for(const [name,label] of [['accuracy','Accuracy'],['best','Best'],['brilliant','Brilliant'],['blunder','Blunders']]){
   const item=el('div',undefined,'bot-gameover-stat');const value=el('strong','—');value.id='botStat'+name;item.append(value,el('span',label));stats.append(item);
  }
  card.append(stats);
  const actions=el('div',undefined,'bot-gameover-actions');
  const historyBtn=el('button','View history');historyBtn.onclick=()=>{modal.classList.add('hidden');openHistory();};const reviewBtn=el('button','See what you missed','primary');reviewBtn.onclick=()=>{modal.classList.add('hidden');void analyseCurrentBotGame();};
  const newBtn=el('button','New game');newBtn.onclick=()=>{modal.classList.add('hidden');openNewBotGame();};
  const exitBtn=el('button','Exit');exitBtn.onclick=()=>{modal.classList.add('hidden');releaseEngine();$('botGamePanel').classList.add('hidden');$('botGamePanel').classList.remove('bot-game-fullscreen');$('botSetup').classList.remove('hidden');};
  actions.append(historyBtn,reviewBtn,newBtn,exitBtn);card.append(actions);modal.append(card);document.body.append(modal);
 }
 modal.classList.remove('hidden');
 void prepareBotGameOverStats();
}
async function prepareBotGameOverStats(){
 const summary=$('botGameOverSummary');if(!summary||!game)return;
 try{
  const replay=new Chess(),fens=[replay.fen()],sides=[];
  for(const san of game.history()){sides.push(replay.turn());replay.move(san);fens.push(replay.fen());}
  const scores=[];for(const fen of fens)scores.push(await evaluate(fen));
  let best=0,brilliant=0,blunder=0,accuracyTotal=0,accuracyMoves=0;
  for(let i=0;i<sides.length;i++){
   if(sides[i]!==color)continue;
   const delta=color==='w'?scores[i+1]-scores[i]:scores[i]-scores[i+1];
   const loss=Math.max(0,-delta);
   accuracyTotal+=100*Math.exp(-loss/200);accuracyMoves++;
   if(delta>=100)brilliant++;else if(loss<=5)best++;
   if(loss>=150)blunder++;
  }
  const accuracy=accuracyMoves?Math.round(accuracyTotal/accuracyMoves):0;
  $('botStatbest').textContent=String(best);
  $('botStatbrilliant').textContent=String(brilliant);
  $('botStatblunder').textContent=String(blunder);
  const accuracyNode=$('botStataccuracy');if(accuracyNode)accuracyNode.textContent=accuracy+'%';
  summary.textContent='Your accuracy '+accuracy+'% · '+accuracyMoves+' of your moves analysed';
 }catch(e){summary.textContent='Game finished · detailed move stats are available in game review.';}
}
async function applyRating(gameId,type){const c=await supa();const {data,error}=await c.rpc('apply_chess_rating',{p_game_id:gameId,p_game_type:type});if(error)throw error;lastRatingUpdate=data;lastRatedGameId=gameId;showRatingChange(data);return data;}
function showRatingChange(data){const box=$('botRatingResult');if(!box||!data)return;const delta=Number(data.delta)||0;box.textContent='Rating: '+Number(data.rating_before||0)+' → '+Number(data.rating_after||data.rating||0)+' ('+(delta>0?'+':'')+delta+')';box.className='status '+(delta>0?'rating-up':delta<0?'rating-down':'');}
async function loadRating(){const box=$('ratingSummary'),events=$('ratingEvents');if(!box||!events)return;box.textContent='Loading rating…';events.textContent='';try{const c=await supa(),u=await c.auth.getUser();if(u.error||!u.data.user)throw Error('Authentication unavailable');const [r,e]=await Promise.all([c.from('chess_player_ratings').select('rating,wins,losses,draws,games,updated_at').eq('user_id',u.data.user.id).maybeSingle(),c.from('chess_rating_events').select('game_type,result,rating_before,rating_after,delta,opponent_rating,created_at').eq('user_id',u.data.user.id).order('created_at',{ascending:false}).limit(20)]);if(r.error)throw r.error;if(e.error)throw e.error;const x=r.data||{rating:1000,wins:0,losses:0,draws:0,games:0};box.textContent='Current rating: '+x.rating+' Elo · '+x.wins+' wins · '+x.losses+' losses · '+x.draws+' draws · '+x.games+' rated games';if(!e.data.length){events.textContent='Finish a match to start your rating history.';return;}events.innerHTML='';e.data.forEach(v=>{const line=el('p',(v.result.toUpperCase())+' · '+v.rating_before+' → '+v.rating_after+' ('+(v.delta>0?'+':'')+v.delta+') · '+(v.game_type==='bot'?'Bot':'Online')+' · '+new Date(v.created_at).toLocaleString(),'small muted');events.append(line);});}catch(err){box.textContent='Could not load rating: '+err.message;}}
function openNewBotGame(){restoreReviewPanel();resetEngineForNewGame();if(clockTimer){clearInterval(clockTimer);clockTimer=null;}lastBotRow=null;lastRatingUpdate=null;lastRatedGameId=null;$('botRatingResult').textContent='';['reviewPanel','historyPanel','ratingPanel','onlineGame','botGamePanel'].forEach(id=>$(id)?.classList.add('hidden'));$('botPostGame')?.classList.add('hidden');$('botGamePanel').classList.remove('bot-game-fullscreen');$('botHome').classList.remove('hidden');$('botTab').click();$('botSetup').classList.remove('hidden');}
function start(){pendingPremove=[];if($('botCancelPremove'))$('botCancelPremove').disabled=true;resetEngineForNewGame();if(clockTimer)clearInterval(clockTimer);lastBotRow=null;$('botPostGame')?.classList.add('hidden');syncBotEvalBar();botReviewPly=0;const custom=$('botTime').value==='custom';const expertMode=localStorage.getItem('chessforge_expertMode')==='1';const secs=custom?Number($('botCustomTime').value):Number($('botTime').value);if(custom&&(!Number.isInteger(secs)||secs<15||secs>3600)){status('Custom time must be between 15 and 3600 seconds.',true);return;}game=new Chess();color=$('botSide').value;selected=null;clockRemaining={w:secs,b:secs};clockStamp=Date.now();if(secs){clockTimer=setInterval(tickClock,250);}else clockTimer=null;const elo=+$('botElo').value;window.__botName=botName(elo);$('botGameTitle').textContent=window.__botName+' vs You';$('botClock').textContent=expertMode&&secs>0?'Expert mode · clocks hidden':secs===0?'Untimed match':custom?('Custom · '+secs+' sec'):$('botTime').selectedOptions[0].textContent;$('learnFeedback').textContent='';$('learnFeedback').className='status learn-result';$('botMoveDrawer').classList.add('hidden');$('botSetup').classList.add('hidden');$('botGamePanel').classList.remove('hidden');$('botGamePanel').classList.add('bot-game-fullscreen');window.ChessSamaReleasePuzzleEngine?.();status('Starting Stockfish engine…');initEngine();render();requestAnimationFrame(applyDesktopBotBoardLayout);if(color==='b'){enqueueTask({type:'bot',elo,fen:game.fen(),generation:gameGeneration});}}
async function save(rec){const c=await supa(),u=await c.auth.getUser();if(u.error||!u.data.user)throw Error('Authentication unavailable');const row={owner_user_id:u.data.user.id,game_type:rec.type,opponent:rec.opponent,player_color:rec.color,result:rec.result,pgn:rec.pgn,final_fen:rec.fen,moves:rec.moves,analysis:{}};if(rec.matchId)row.match_id=rec.matchId;const {data,error}=await c.from('chess_game_history').insert(row).select('*').single();if(error)throw error;return data;}
async function finishBot(){if(!game||(!game.game_over()&&!game.__resigned)||game.__saved)return;game.__saved=true;if(clockTimer){clearInterval(clockTimer);clockTimer=null;}const result=game.__resigned?(color==='w'?'0-1':'1-0'):game.in_checkmate()?(game.turn()==='w'?'0-1':'1-0'):game.in_draw()?'1/2-1/2':'*';status('Game finished · saving game…');try{lastBotRow=await save({type:'bot',opponent:window.__botName||'Stockfish',color,result,pgn:game.pgn(),fen:game.fen(),moves:game.history()});status('Game saved. Bot matches do not affect your online rating.');}catch(e){status('Game ended, but could not save it: '+e.message,true);}showPostGame();}
const PENDING_HISTORY_KEY='chesssama_pending_game_history_v1';
function readPendingHistory(){try{const rows=JSON.parse(localStorage.getItem(PENDING_HISTORY_KEY)||'[]');return Array.isArray(rows)?rows:[];}catch(_){return[];}}
function queueHistoryFallback(row){const rows=readPendingHistory();const key=row.match_id?'match:'+row.match_id:'local:'+String(row.game_type)+':'+String(row.pgn||'').slice(-80)+':'+String(row.played_at||Date.now());if(!rows.some(x=>x.__history_key===key)){rows.unshift({...row,id:row.id||null,__history_key:key,__local_only:true,played_at:row.played_at||new Date().toISOString()});try{localStorage.setItem(PENDING_HISTORY_KEY,JSON.stringify(rows.slice(0,100)));}catch(_){}}return rows.find(x=>x.__history_key===key)||row;}
async function saveLocal(row){
 if(!row||row.game_type!=='local')throw Error('Invalid local game record.');
 if(row.id)return row;
 const record={id:null,game_type:'local',opponent:'Play in Person',player_color:'w',result:row.result||'*',pgn:row.pgn||'',final_fen:row.fen||row.final_fen||'',fen:row.fen||row.final_fen||'',moves:(row.moves||[]).slice(),played_at:new Date().toISOString()};
 try{return await save({type:'local',opponent:'Play in Person',color:'w',result:record.result,pgn:record.pgn,fen:record.final_fen,moves:record.moves});}
 catch(error){console.error('Cloud history save failed; keeping game on this device.',error);return queueHistoryFallback(record);}
}
async function saveOnline(m,c){
 if(!m||m.status!=='completed'||saved.has(m.id))return;
 saved.add(m.id);
 const g=new Chess();(m.moves||[]).forEach(s=>{try{g.move(s);}catch(e){console.warn('Invalid SAN move in completed online match',s,e);}});
 const record={id:null,game_type:'online',opponent:'Online opponent',match_id:m.id,player_color:c||'w',result:m.result||'*',moves:(m.moves||[]).slice(),pgn:g.pgn(),final_fen:m.fen,fen:m.fen,played_at:m.updated_at||new Date().toISOString()};
 let row=record;
 try{
  row=await save({type:'online',matchId:m.id,opponent:'Online opponent',color:c||'w',result:m.result||'*',pgn:g.pgn(),fen:m.fen,moves:m.moves||[]});
 }catch(e){
  row=queueHistoryFallback(record);
  console.warn('Online cloud history save failed; keeping game on this device.',e);
  const node=$('onlineStatus');if(node)node.textContent='Game ended · saved to this device only (cloud save failed: '+e.message+')';
 }
 if(row.id){
  try{const rating=await applyRating(m.id,'online');$('onlineStatus').textContent+=' · Rating '+(rating.delta>0?'+':'')+rating.delta+' → '+rating.rating_after;}
  catch(e){console.warn('Online rating update failed',e);$('onlineStatus').textContent+=' · History saved; rating update failed.';}
 }
 showSharedPostGame(row,'Online game finished',m.result==='1/2-1/2'?'Draw':m.result==='1-0'?(c==='w'?'You won':'You lost'):m.result==='0-1'?(c==='b'?'You won':'You lost'):'Game completed');
}
function showSharedPostGame(row,titleText,resultText){
 let modal=$('sharedGameOverModal');
 if(!modal){
  modal=el('div',undefined,'bot-gameover-backdrop');modal.id='sharedGameOverModal';
  const card=el('section',undefined,'bot-gameover-card');
  const heading=el('h2','Game finished');heading.id='sharedGameOverTitle';card.append(heading);
  const summary=el('p','Game completed','bot-gameover-summary');summary.id='sharedGameOverSummary';card.append(summary);
  const actions=el('div',undefined,'bot-gameover-actions');
  const reviewBtn=el('button','See what you missed','primary');reviewBtn.id='sharedGameOverReview';reviewBtn.onclick=()=>{modal.classList.add('hidden');if(modal.__row)void review(modal.__row);};
  const historyBtn=el('button','View history');historyBtn.onclick=()=>{modal.classList.add('hidden');openHistory();};
  const closeBtn=el('button','Close');closeBtn.onclick=()=>modal.classList.add('hidden');
  actions.append(reviewBtn,historyBtn,closeBtn);card.append(actions);modal.append(card);document.body.append(modal);
 }
 modal.__row=row;$('sharedGameOverTitle').textContent=titleText||'Game finished';$('sharedGameOverSummary').textContent=resultText||'Game completed';modal.classList.remove('hidden');
}
function openHistory(){document.querySelectorAll('main > section').forEach(s=>s.classList.add('hidden'));$('home').classList.remove('hidden');$('puzzlesHome').classList.add('hidden');$('matchHome').classList.add('hidden');$('botHome').classList.remove('hidden');['onlineGame','botSetup','botGamePanel','reviewPanel','ratingPanel'].forEach(id=>$(id)?.classList.add('hidden'));$('historyPanel').classList.remove('hidden');document.querySelectorAll('.home-tab').forEach(b=>b.classList.remove('active'));$('historyTab')?.classList.add('active');history();}
async function history(){const box=$('historyList');box.textContent='Loading…';try{let cloudRows=[];try{const c=await supa(),q=await c.from('chess_game_history').select('*').order('played_at',{ascending:false}).limit(100);if(q.error)throw q.error;cloudRows=q.data||[];}catch(error){console.warn('Cloud history unavailable; showing device history.',error);if(!readPendingHistory().length)throw error;}const pending=readPendingHistory();const ids=new Set(cloudRows.map(x=>x.match_id?'match:'+x.match_id:'id:'+x.id));const rows=[...cloudRows,...pending.filter(x=>!ids.has(x.match_id?'match:'+x.match_id:'id:'+x.id))].sort((a,b)=>new Date(b.played_at||0)-new Date(a.played_at||0)).slice(0,100);box.innerHTML='';if(!rows.length){box.textContent='No completed games yet.';return;}rows.forEach(row=>{const card=el('div',undefined,'panel');card.style.margin='8px 0';const gameLabel=row.game_type==='bot'?'Vs '+(row.opponent||'Stockfish'):row.game_type==='local'?'Play in Person':'Online game';card.append(el('strong',gameLabel+' · '+row.result));card.append(el('p',new Date(row.played_at).toLocaleString()+' · '+(row.moves||[]).length+' half-moves','small muted'));const b=el('button','Review game','primary');b.onclick=()=>review(row);card.append(b);box.append(card);});}catch(e){box.textContent='Could not load history: '+e.message;}}

let reviewOriginalParent=null,reviewOriginalNext=null;
function openReviewPanel(){
 const panel=$('reviewPanel');if(!panel)return;
 if(!reviewOriginalParent){reviewOriginalParent=panel.parentElement;reviewOriginalNext=panel.nextSibling;}
 if(panel.parentElement!==document.body)document.body.appendChild(panel);
 panel.classList.remove('hidden');
 panel.style.cssText='position:fixed;inset:0;z-index:10020;width:100%;height:100dvh;max-height:100dvh;overflow-y:auto;overflow-x:hidden;box-sizing:border-box;margin:0;border-radius:0;padding:max(14px,env(safe-area-inset-top)) 14px max(18px,env(safe-area-inset-bottom));';
}
function restoreReviewPanel(){
 reviewRunId++;
 const panel=$('reviewPanel');if(!panel)return;
 panel.classList.add('hidden');panel.style.cssText='';
 if(reviewOriginalParent&&panel.parentElement!==reviewOriginalParent){
  if(reviewOriginalNext&&reviewOriginalNext.parentNode===reviewOriginalParent)reviewOriginalParent.insertBefore(panel,reviewOriginalNext);
  else reviewOriginalParent.appendChild(panel);
 }
}
async function review(row){
 const runId=++reviewRunId;
 reviewGame=row;reviewFilter='all';
 ['historyPanel','ratingPanel','botGamePanel','botSetup','onlineGame'].forEach(id=>$(id)?.classList.add('hidden'));
 openReviewPanel();
 $('reviewSummary').textContent='Opening game review…';
 $('reviewRating').textContent=lastRatingUpdate&&((row.game_type==='online'?row.match_id:row.id)===lastRatedGameId)?'Rating update: '+lastRatingUpdate.rating_before+' → '+lastRatingUpdate.rating_after+' ('+(lastRatingUpdate.delta>0?'+':'')+lastRatingUpdate.delta+')':'';
 const g=new Chess(),fens=[g.fen()],sides=[],moves=[];
 let sourceMoves=Array.isArray(row.moves)?row.moves.slice():[];
 if(!sourceMoves.length&&row.pgn){try{const parsed=new Chess();if(parsed.load_pgn(row.pgn)){sourceMoves=parsed.history();}}catch(_){}}
 for(const san of sourceMoves){sides.push(g.turn());try{const played=g.move(san);if(!played)break;moves.push(played.san);fens.push(g.fen());}catch(_){break;}}
 row={...row,moves};
 if(!moves.length){$('reviewSummary').textContent='This game has no moves to review.';return;}
 let out=moves.map((san,ply)=>({san,loss:0,label:'Analysing',ply,score:0,bestmove:'',continuation:[]}));
 reviewRows=out;
 const list=$('reviewMoves');
 const paint=()=>{const visible=reviewFilter==='errors'?out.filter(x=>['Inaccuracy','Mistake','Blunder'].includes(x.label)):reviewFilter==='mine'?out.filter(x=>x.actor==='You'):out;list.innerHTML='';[['all','reviewFilterAll'],['errors','reviewFilterErrors'],['mine','reviewFilterMine']].forEach(([key,id])=>$(id)?.classList.toggle('primary',reviewFilter===key));if(!visible.length){list.append(el('p','No moves match this filter.','small muted'));return;}visible.forEach(x=>{const i=out.indexOf(x),b=el('button',(Math.floor(i/2)+1)+(i%2?'… ':' . ')+x.san+' — '+x.actor+' · '+x.label);b.className='review-move review-'+String(x.label||'analysing').toLowerCase();b.style.display='block';b.style.width='100%';b.style.margin='4px 0';b.textContent+=' · '+(Math.max(0,x.loss||0)/100).toFixed(2)+'p loss · Best line: '+(x.continuation?.length?x.continuation.join(' → '):'No line returned');b.style.whiteSpace='normal';b.style.lineHeight='1.45';b.onclick=()=>showPly(row,i,x);list.append(b);});};reviewPaint=paint;
 paint();showPly(row,0,out[0]);
 $('reviewSummary').textContent='Game review opened · finding the best move and continuation for every position…';
 try{
  if(engineFailed){releaseEngine();engineFailed=false;}
  if(worker&&!ready&&!busy){try{worker.terminate();}catch(_){}worker=null;task=null;taskQueue.length=0;}
  initEngine();
  const positions=[];
  for(let i=0;i<fens.length;i++){
   positions.push(await analysePosition(fens[i]));
   if(runId!==reviewRunId)return;
   $('reviewSummary').textContent='Game review · analysing position '+(i+1)+' of '+fens.length+'…';
  }
  out=[];
  for(let i=0;i<moves.length;i++){
   const before=positions[i],after=positions[i+1],delta=sides[i]==='w'?after.score-before.score:before.score-after.score,loss=Math.max(0,-delta);
   const label=loss<15?'Best':loss<40?'Excellent':loss<80?'Good':loss<150?'Inaccuracy':loss<300?'Mistake':'Blunder';
   const actor=row.game_type==='local'?(sides[i]==='w'?'White':'Black'):sides[i]===row.player_color?'You':row.game_type==='bot'?'Stockfish':'Opponent';
   const engineLine=before.pv?.length?before.pv:(before.bestmove?[before.bestmove]:[]);
   const played=new Chess(fens[i]).move(moves[i]);
   const playedUci=played?played.from+played.to+(played.promotion||''):'';
   const matchesEngineBest=!!playedUci&&engineLine[0]===playedUci;
   // If the played move is Stockfish's own top PV move, it cannot be labelled a mistake
   // merely because two independent fixed-depth evaluations differ across the move.
   const finalLoss=matchesEngineBest?0:loss;
   const finalLabel=matchesEngineBest?'Best':label;
   const continuation=pvToSan(fens[i],engineLine).slice(0,8);
   const bestSan=continuation[0]||'Unavailable';
   out.push({san:moves[i],loss:finalLoss,label:finalLabel,actor,ply:i,score:after.score,bestmove:bestSan,continuation,continuationUci:engineLine.slice(0,8)});
  }
  if(runId!==reviewRunId)return;
  try{const db=await supa();if(runId===reviewRunId&&row.id)await db.from('chess_game_history').update({analysis:{moves:out,engine:'Stockfish',depth:10}}).eq('id',row.id);}catch(e){console.warn('Could not cache analysis',e);}
  if(runId!==reviewRunId)return;
  reviewRows=out;paint();
  const counts={};out.forEach(x=>counts[x.label]=(counts[x.label]||0)+1);
  const accuracyFor=rows=>rows.length?Math.round(rows.reduce((sum,x)=>sum+100*Math.exp(-Math.max(0,x.loss||0)/200),0)/rows.length):null;
  let accuracyText='';
  if(row.game_type==='local'){
   const whiteAccuracy=accuracyFor(out.filter(x=>x.actor==='White')),blackAccuracy=accuracyFor(out.filter(x=>x.actor==='Black'));
   accuracyText=(whiteAccuracy===null?'':'White accuracy '+whiteAccuracy+'%')+(blackAccuracy===null?'':' · Black accuracy '+blackAccuracy+'%');
   $('reviewFilterMine').classList.add('hidden');
  }else{
   const mine=out.filter(x=>x.actor==='You'),theirs=out.filter(x=>x.actor!=='You');
   const mineAccuracy=accuracyFor(mine),opponentAccuracy=accuracyFor(theirs);
   $('reviewFilterMine').classList.remove('hidden');
   accuracyText=(mineAccuracy===null?'':('Your accuracy '+mineAccuracy+'%'))+(opponentAccuracy===null?'':(' · Opponent '+opponentAccuracy+'%'));
  }
  $('reviewSummary').textContent=accuracyText+' · '+out.length+' moves analysed · '+(counts.Blunder||0)+' blunders · '+(counts.Mistake||0)+' mistakes · '+(counts.Inaccuracy||0)+' inaccuracies';
  showPly(row,0,out[0]);
  $('reviewPrev').onclick=()=>showPly(row,reviewIndex-1,out[reviewIndex-1]);
  $('reviewNext').onclick=()=>showPly(row,reviewIndex+1,out[reviewIndex+1]);
 }catch(e){if(runId!==reviewRunId)return;$('reviewSummary').textContent='Game review opened, but engine analysis failed: '+e.message;console.error(e);}
}
let reviewIndex=0,reviewRows=[],reviewRunId=0,reviewFilter='all',reviewPaint=()=>{},reviewLineIndex=0;
function showBestContinuationStep(){
 const row=reviewGame,x=reviewRows[reviewIndex],line=x?.continuationUci||[];
 if(!row||!line.length)return;
 const g=new Chess();
 for(let j=0;j<reviewIndex;j++){if(!g.move(row.moves[j]))return;}
 for(let j=0;j<reviewLineIndex;j++){const u=line[j];const move={from:u.slice(0,2),to:u.slice(2,4)};if(u[4])move.promotion=u[4];if(!g.move(move))break;}
 if(reviewLineIndex>=line.length){reviewLineIndex=0;$('reviewShowBestLine').textContent='Show best continuation on board';}
 else{
  const u=line[reviewLineIndex],move={from:u.slice(0,2),to:u.slice(2,4)};if(u[4])move.promotion=u[4];
  if(!g.move(move))return;
  reviewLineIndex++;
  $('reviewShowBestLine').textContent=reviewLineIndex>=line.length?'Restart best continuation':'Show next best move ('+reviewLineIndex+'/'+line.length+')';
 }
 drawBoard($('reviewBoard'),g,null,true,()=>{});
 if(reviewLineIndex>0){const u=line[reviewLineIndex-1];$('reviewBoard').querySelector('[data-square="'+u.slice(0,2)+'"]')?.classList.add('review-best');$('reviewBoard').querySelector('[data-square="'+u.slice(2,4)+'"]')?.classList.add('review-best');}
}
async function copyReviewText(kind){
 if(!reviewGame){$('reviewSummary').textContent='Open a game review first.';return;}
 let value='';
 if(kind==='pgn'){
  if(reviewGame.pgn)value=reviewGame.pgn;
  else{const g=new Chess();for(const san of reviewGame.moves||[]){try{g.move(san);}catch(_){break;}}value=g.pgn();}
 }else{
  const g=new Chess();for(let i=0;i<=reviewIndex;i++){const san=reviewGame.moves?.[i];if(!san)break;try{g.move(san);}catch(_){break;}}value=g.fen();
 }
 try{
  if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(value);
  else{const field=document.createElement('textarea');field.value=value;field.style.position='fixed';field.style.opacity='0';document.body.appendChild(field);field.select();const ok=document.execCommand('copy');field.remove();if(!ok)throw new Error('Clipboard permission was denied.');}
  $('reviewSummary').textContent=(kind==='pgn'?'Game PGN':'Current position FEN')+' copied.';
 }catch(e){$('reviewSummary').textContent='Could not copy. Select and copy this text: '+value;}
}
function showPly(row,i,x){
 reviewIndex=Math.max(0,Math.min(i,reviewRows.length-1));reviewLineIndex=0;const lineButton=$('reviewShowBestLine');if(lineButton){lineButton.disabled=!(x.continuationUci||[]).length;lineButton.textContent='Show best continuation on board';}const g=new Chess();for(let j=0;j<reviewIndex;j++)g.move(row.moves[j]);const beforeFen=g.fen();g.move(row.moves[reviewIndex]);const board=$('reviewBoard');drawBoard(board,g,null,true,()=>{});
 const played=new Chess(beforeFen);const playedMove=played.move(row.moves[reviewIndex]);if(playedMove){board.querySelector('[data-square="'+playedMove.from+'"]')?.classList.add('review-'+String(x.label||'analysing').toLowerCase());board.querySelector('[data-square="'+playedMove.to+'"]')?.classList.add('review-'+String(x.label||'analysing').toLowerCase());}
 updateEvalBar('reviewEvalBar',x.score||0,x.loss/100);
 const reason=x.label==='Blunder'?'This move lost '+(x.loss/100).toFixed(2)+' pawns of evaluation.':x.label==='Mistake'?'This move lost about '+(x.loss/100).toFixed(2)+' pawns.':x.label==='Inaccuracy'?'This move slightly worsened the position by about '+(x.loss/100).toFixed(2)+' pawns.':x.label+' move: estimated evaluation loss '+(x.loss/100).toFixed(2)+' pawns.';
 const continuation=(x.continuation||[]).join(' → ');
 const best=x.bestmove||(x.continuation||[])[0]||'Unavailable';
 $('reviewMoveLabel').textContent='Move '+(reviewIndex+1)+' / '+reviewRows.length+' · '+(Math.floor(reviewIndex/2)+1)+(reviewIndex%2?'…':' .')+' '+x.san+' · Played by: '+(x.actor||'Unknown')+' · '+x.label+' · '+reason;
 $('reviewContinuation').textContent='Played move: '+x.san+'\nPlayed by: '+(x.actor||'Unknown')+'\nStockfish best move: '+best+'\nBest continuation: '+(continuation||'Stockfish returned no legal continuation for this position.');
 $('reviewPrev').disabled=reviewIndex===0;$('reviewNext').disabled=reviewIndex>=reviewRows.length-1;
}

function addUi(){const section=$('botHome');if(!section||$('chessModes'))return;const root=el('div');root.id='chessModes';const nav=el('div',undefined,'panel row bot-nav');const learnBtn=el('button','Learn mode','bot-learn-toggle');const ratingBtn=el('button','Rating');nav.append(learnBtn,ratingBtn);root.append(nav);const setup=el('section',undefined,'panel hidden bot-setup-card');setup.id='botSetup';setup.append(el('div','Choose your opponent','bot-setup-heading'),el('p','Select a Stockfish strength, your colour and a time control.','bot-setup-copy'));const level=el('label','Opponent','bot-field');const sel=document.createElement('select');sel.id='botElo';const botNames={200:'Pip',400:'Sprout',600:'Rook',800:'Knight',1000:'Bishop',1200:'Castle',1400:'Queen',1600:'Duke',1800:'Champion',2000:'Master',2200:'Grandmaster',2400:'Titan',2600:'Oracle',2800:'Deep Blue',3000:'Alpha',3200:'Atlas'};for(let v=200;v<=3200;v+=200){const o=el('option',botNames[v]+' — '+v+' Elo');o.value=v;if(v===800)o.selected=true;sel.append(o);}level.append(sel);const side=el('label','Play as','bot-field');const sides=document.createElement('select');sides.id='botSide';[['w','White'],['b','Black']].forEach(([v,t])=>{const o=el('option',t);o.value=v;sides.append(o);});side.append(sides);const clockLabel=el('label','Time control','bot-field');const clock=document.createElement('select');clock.id='botTime';[['0','Untimed'],['15','15 sec'],['30','30 sec'],['60','1 min'],['120','2 min'],['180','3 min'],['300','5 min'],['600','10 min'],['900','15 min'],['1800','30 min'],['3600','60 min'],['custom','Custom (15 sec – 1 hour)']].forEach(([v,t])=>{const o=el('option',t);o.value=v;clock.append(o);});clockLabel.append(clock);const custom=document.createElement('input');custom.type='number';custom.id='botCustomTime';custom.min='15';custom.max='3600';custom.step='1';custom.value='60';custom.placeholder='Enter seconds (15–3600)';custom.className='bot-custom-time hidden';custom.setAttribute('aria-label','Custom time in seconds');clockLabel.append(custom);clock.onchange=()=>custom.classList.toggle('hidden',clock.value!=='custom');const learn=document.createElement('input');learn.type='checkbox';learn.id='learnMode';learn.checked=false;learn.hidden=true;root.append(learn);learn.onchange=()=>{learnBtn.classList.toggle('active',learn.checked);syncBotEvalBar();};learnBtn.onclick=()=>{learn.checked=!learn.checked;learnBtn.classList.toggle('active',learn.checked);syncBotEvalBar();};const startBtn=el('button','Start game','primary bot-start-button');startBtn.onclick=start;setup.append(level,side,clockLabel,startBtn);root.append(setup);const panel=el('section',undefined,'panel hidden');panel.id='botGamePanel';const title=el('h2','Opponent vs You');title.id='botGameTitle';panel.append(title);const settingsBtn=el('button','⚙','bot-settings-button');settingsBtn.id='botSettingsButton';settingsBtn.type='button';settingsBtn.title='Settings';settingsBtn.setAttribute('aria-label','Settings');settingsBtn.onclick=()=>window.openChessSettings?.();panel.append(settingsBtn);const botEval=el('div',undefined,'evalbar');botEval.id='botEvalBar';botEval.style.cssText='width:22px;margin:0;';botEval.innerHTML='<div class="fill"></div><div class="score">0.00</div>';const turn=el('div','Your turn','status');turn.id='botTurn';panel.append(turn);const boardArea=el('div',undefined,'bot-board-area');boardArea.style.cssText='display:grid;grid-template-columns:22px minmax(0,1fr);gap:6px;width:min(100%,560px);margin:auto;align-items:stretch;';boardArea.append(botEval);const board=el('div',undefined,'board');board.id='botBoard';board.style.maxWidth='560px';board.style.margin='auto';boardArea.append(board);panel.append(boardArea);const moves=el('p','','small muted');moves.id='botMoves';moves.classList.add('hidden');panel.append(moves);const arrows=el('div',undefined,'bot-arrows');const left=el('button','←','bot-arrow');left.id='botShowMoves';left.title='Previous move';left.onclick=()=>showBotMove(botReviewPly-1);const right=el('button','→','bot-arrow');right.id='botReturnLive';right.title='Next move';right.onclick=()=>showBotMove(botReviewPly+1);arrows.append(left,right);const drawer=el('section',undefined,'bot-move-drawer');drawer.id='botMoveDrawer';const drawerHead=el('div',undefined,'bot-drawer-head');const drawerTitle=el('strong','Move history');drawerHead.append(drawerTitle);const moveCount=el('span','0 half-moves','small muted');moveCount.id='botMoveCount';drawerHead.append(moveCount);const moveList=el('div');moveList.id='botMoveList';drawer.append(drawerHead,moveList);panel.append(drawer);const tools=el('div',undefined,'row bot-actions');const undo=el('button','↶ Undo');undo.id='botUndo';undo.onclick=undoBot;const hintBtn=el('button','Hint');hintBtn.id='botHint';hintBtn.onclick=hintBot;const cancelPremove=el('button','Cancel premoves');cancelPremove.id='botCancelPremove';cancelPremove.disabled=true;cancelPremove.onclick=()=>{pendingPremove=[];selected=null;render();$('learnFeedback').textContent='Premove queue cancelled.';};const resign=el('button','Resign');resign.type='button';resign.onclick=()=>{if(!game||game.game_over()||game.__saved)return;if(confirm('Resign this game?')){game.__resigned=true;void finishBot();}};const quit=el('button','Exit game');quit.id='botExitGame';quit.type='button';quit.onclick=()=>{releaseEngine();panel.classList.add('hidden');panel.classList.remove('bot-game-fullscreen');root.querySelector('.panel.row').classList.remove('bot-nav-hidden');setup.classList.remove('hidden');};tools.append(undo,hintBtn,cancelPremove,resign,quit);const clockRead=el('p','Untimed','status');clockRead.id='botClock';const controlBox=el('section',undefined,'bot-control-box');controlBox.id='botControlBox';controlBox.append(clockRead,arrows,tools);panel.append(controlBox);const feedback=el('p','','status');feedback.id='learnFeedback';panel.append(feedback);const stat=el('div','Ready','status');stat.id='botStatus';panel.append(stat);const post=el('div',undefined,'row hidden');post.id='botPostGame';const newGame=el('button','New game');newGame.onclick=openNewBotGame;post.append(newGame);panel.append(post);const ratingResult=el('p','','status');ratingResult.id='botRatingResult';panel.append(ratingResult);root.append(panel);const hp=el('section',undefined,'panel hidden');hp.id='historyPanel';hp.append(el('h2','Game history'));const list=el('div');list.id='historyList';hp.append(list);root.append(hp);const ratingPanel=el('section',undefined,'panel hidden');ratingPanel.id='ratingPanel';ratingPanel.append(el('h2','Your rating'));const ratingSummary=el('p','Current rating: 1000 Elo','status');ratingSummary.id='ratingSummary';ratingPanel.append(ratingSummary,el('h3','Recent rating changes'));const ratingEvents=el('div');ratingEvents.id='ratingEvents';ratingPanel.append(ratingEvents);root.append(ratingPanel);const rp=el('section',undefined,'panel hidden');rp.id='reviewPanel';rp.append(el('h2','Game review'));const reviewRating=el('p','','status');reviewRating.id='reviewRating';rp.append(reviewRating);const reviewEval=el('div',undefined,'evalbar');reviewEval.id='reviewEvalBar';reviewEval.style.cssText='width:22px;margin:0;';reviewEval.innerHTML='<div class="fill"></div><div class="score">0.00</div>';const summary=el('p','Analysing…','muted');summary.id='reviewSummary';rp.append(summary);const reviewBoardArea=el('div',undefined,'review-board-area');reviewBoardArea.style.cssText='display:grid;grid-template-columns:22px minmax(0,1fr);gap:6px;width:min(100%,560px);margin:auto;align-items:stretch;';reviewBoardArea.append(reviewEval);const rb=el('div',undefined,'board');rb.id='reviewBoard';rb.style.maxWidth='560px';reviewBoardArea.append(rb);rp.append(reviewBoardArea);const navMoves=el('div',undefined,'row');const prev=el('button','← Previous');prev.id='reviewPrev';const next=el('button','Next →');next.id='reviewNext';navMoves.append(prev,next);rp.append(navMoves);const exportActions=el('div',undefined,'review-export-actions');const copyPgn=el('button','Copy game PGN');copyPgn.type='button';copyPgn.onclick=()=>copyReviewText('pgn');const copyFen=el('button','Copy position FEN');copyFen.type='button';copyFen.onclick=()=>copyReviewText('fen');exportActions.append(copyPgn,copyFen);rp.append(exportActions);const ml=el('p','','status');ml.id='reviewMoveLabel';rp.append(ml,el('h3','Best move and continuation'));const continuation=el('p','Stockfish is calculating the best line…','status');continuation.id='reviewContinuation';continuation.style.whiteSpace='pre-line';rp.append(continuation);const showLine=el('button','Show best continuation on board');showLine.id='reviewShowBestLine';showLine.type='button';showLine.disabled=true;showLine.onclick=showBestContinuationStep;rp.append(showLine);const filterRow=el('div',undefined,'row');filterRow.style.cssText='gap:8px;margin:10px 0;';for(const [id,label] of [['reviewFilterAll','All moves'],['reviewFilterErrors','Errors only'],['reviewFilterMine','My moves']]){const button=el('button',label);button.id=id;button.type='button';button.onclick=()=>{reviewFilter=id==='reviewFilterErrors'?'errors':id==='reviewFilterMine'?'mine':'all';reviewPaint();};filterRow.append(button);}rp.append(el('h3','Move-by-move analysis'),filterRow);const rm=el('div');rm.id='reviewMoves';rp.append(rm);const reviewActions=el('div',undefined,'row');reviewActions.style.cssText='display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;width:100%;';const reviewNew=el('button','New game','primary');reviewNew.style.width='100%';reviewNew.onclick=openNewBotGame;const reviewExit=el('button','Exit game');reviewExit.style.width='100%';reviewExit.onclick=()=>{restoreReviewPanel();releaseEngine();$('botGamePanel').classList.add('hidden');$('botGamePanel').classList.remove('bot-game-fullscreen');$('botSetup').classList.remove('hidden');$('botHome').classList.remove('hidden');$('botTab').click();};reviewActions.append(reviewNew,reviewExit);rp.append(reviewActions);root.append(rp);section.append(root);ratingBtn.onclick=()=>{['onlineGame','botSetup','botGamePanel','reviewPanel','historyPanel'].forEach(id=>$(id).classList.add('hidden'));ratingPanel.classList.remove('hidden');loadRating();};
$('botTab').onclick=()=>{window.ChessSamaReleasePuzzleEngine?.();document.querySelectorAll('main > section').forEach(s=>s.classList.add('hidden'));$('home').classList.remove('hidden');['puzzlesTab','matchTab','downloadTab'].forEach(id=>$(id).classList.remove('active'));$('botTab').classList.add('active');$('puzzlesHome').classList.add('hidden');$('matchHome').classList.add('hidden');$('botHome').classList.remove('hidden');['onlineGame','botGamePanel','historyPanel','reviewPanel','ratingPanel'].forEach(id=>$(id).classList.add('hidden'));setup.classList.remove('hidden');};
$('puzzlesTab').addEventListener('click',()=>{window.ChessSamaModes?.releaseEngine();$('botHome').classList.add('hidden');$('botTab').classList.remove('active');});
$('matchTab').addEventListener('click',()=>{window.ChessSamaReleasePuzzleEngine?.();window.ChessSamaModes?.releaseEngine();$('botHome').classList.add('hidden');$('botTab').classList.remove('active');});}
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&pendingPremove.length&&$('botGamePanel')&&!$('botGamePanel').classList.contains('hidden')){pendingPremove=[];selected=null;render();$('learnFeedback').textContent='Premove queue cancelled.';e.preventDefault();}});
window.ChessSamaModes={saveOnline,saveLocal,releaseEngine,openHistory,showPostGame:showSharedPostGame,refreshBoards:()=>{if(game)drawBoard($('botBoard'),game,selected,color==='w',clickSquare);if(reviewGame&&reviewRows.length)showPly(reviewGame,reviewIndex,reviewRows[reviewIndex]);}};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',addUi);else addUi();
})();
