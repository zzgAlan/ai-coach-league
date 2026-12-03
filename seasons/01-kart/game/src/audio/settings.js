import './settings.css';
const licensesURL = import.meta.env.BASE_URL + 'audio/LICENSES.md';
const groups={master:'总音量',cars:'赛车',crowd:'观众',voice:'解说 / 广播',ambience:'环境',ui:'界面'};
export function audioSettings({button,settingsParent,captionParent}={},change){
  let stored={},muted=true;
  try{stored=JSON.parse(localStorage.getItem('kart-drift-audio-settings')||'{}')||{};muted=localStorage.getItem('kart-drift-v3-sound')!=='on'}catch{}
  const values={captions:stored.captions===true};
  for(const k of Object.keys(groups))values[k]=Number.isFinite(stored[k])?Math.min(1,Math.max(0,stored[k])):1;
  const doc=button?.ownerDocument||globalThis.document;
  let panel,toggle,cap,timer;
  function save(){try{localStorage.setItem('kart-drift-audio-settings',JSON.stringify(values));localStorage.setItem('kart-drift-v3-sound',muted?'off':'on')}catch{}}
  function sync(){
    if(button){button.textContent=muted?'静音':'有声';button.title=muted?'开启声音':'关闭声音';button.setAttribute('aria-pressed',String(!muted))}
    change?.(values,muted);
  }
  function flip(){muted=!muted;save();sync()}
  function close(){if(panel?.open)panel.close()}
  if(doc&&button){
    button.addEventListener('click',flip);toggle=doc.createElement('button');toggle.type='button';toggle.textContent='声音设置';toggle.className='kart-sound-settings';
    toggle.setAttribute('aria-haspopup','dialog');(settingsParent||button.parentElement).append(toggle);
    panel=doc.createElement('dialog');panel.className='kart-audio-panel';panel.setAttribute('aria-label','声音设置');
    const title=doc.createElement('h2');title.textContent='声音设置';panel.append(title);
    for(const [key,text] of Object.entries(groups)){
      const label=doc.createElement('label'),slider=doc.createElement('input'),out=doc.createElement('output');
      slider.type='range';slider.min='0';slider.max='100';slider.step='1';slider.value=Math.round(100*values[key]);slider.dataset.bus=key;slider.setAttribute('aria-label',text);
      out.textContent=slider.value+'%';label.append(text,slider,out);panel.append(label);
      slider.oninput=()=>{values[key]=slider.valueAsNumber/100;out.textContent=slider.value+'%';save();change?.(values,muted)};
    }
    const row=doc.createElement('label'),check=doc.createElement('input');check.type='checkbox';check.checked=values.captions;
    row.className='kart-audio-captions';row.append(check,'声音字幕');panel.append(row);
    check.onchange=()=>{values.captions=check.checked;save();if(!check.checked&&cap)cap.hidden=true};
    const licenses=doc.createElement('a');licenses.href=licensesURL;licenses.textContent='声音素材许可';licenses.target='_blank';licenses.rel='noopener';panel.append(licenses);
    const done=doc.createElement('button');done.textContent='完成';done.onclick=close;panel.append(done);
    doc.body.append(panel);toggle.onclick=()=>panel.showModal();
    panel.addEventListener('click',e=>{if(e.target!==panel)return;const r=panel.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close()});
    cap=doc.createElement('output');cap.className='kart-audio-caption';cap.setAttribute('aria-live','polite');cap.hidden=true;(captionParent||doc.body).append(cap);
    button.textContent=muted?'静音':'有声';button.title=muted?'开启声音':'关闭声音';button.setAttribute('aria-pressed',String(!muted));
  }
  function clear(){clearTimeout(timer);if(cap)cap.hidden=true}
  return {get muted(){return muted},values,clear,caption(text){
    if(!cap||!values.captions||!text)return;clearTimeout(timer);cap.textContent='['+text+']';cap.hidden=false;timer=setTimeout(clear,2350)
  },dispose(){clear();button?.removeEventListener('click',flip);panel?.remove();toggle?.remove();cap?.remove()}};
}
