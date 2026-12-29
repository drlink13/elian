(function (CB) {
  'use strict';
  const byId = id => document.getElementById(id);
  function render(logs, doses, done, time) {
    byId('day-title').textContent = 'Hoy · ' + logs.length + (logs.length === 1 ? ' registro' : ' registros');
    const pending = doses.filter(item => item.dose.status === 'pending');
    byId('day-last').textContent = pending.length
      ? 'Dosis pendiente · ' + time(pending[0].dose.scheduledISO)
      : logs.length ? 'Último registro · ' + time(logs[0].timestamp) : 'Sin registros todavía';
    byId('day-routine').textContent = 'Rutinas ' + done + '/2';
    byId('day-progress').value = done;
  }

  const stages = [
    [0, 'RN', '0-newborn'], [60, '2 meses', '1-infant'], [120, '4 meses', '2-explorer'],
    [210, '7 meses', '3-sitter'], [365, '12 meses', '4-toddler']
  ];
  function showStage(index) {
    const group = byId('growth-stages');
    if (!group.childElementCount) {
      for (const [days, label, file] of stages) {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.days = days;
        const image = document.createElement('img');
        image.src = './assets/baby3d/stage-' + file + '.jpg';
        image.alt = '';
        image.loading = 'lazy';
        button.append(image, label);
        group.append(button);
      }
    }
    Array.from(group.children).forEach((btn,i) => btn.setAttribute('aria-pressed', String(i === index)));
  }
  function studio({data, open, add, simulate}) {
    const field = byId('measure-field'), date = byId('measure-date');
    let rows = [], selected = null;
    const day = value => {
      const d = new Date(value);
      return Date.UTC(d.getFullYear(),d.getMonth(),d.getDate());
    };
    function draw() {
      const key = field.value, unit = key === 'weightKg' ? ' kg' : ' cm';
      rows = (data()?.growth || []).filter(r => Number.isFinite(r[key]) && Number.isFinite(Date.parse(r.measuredAt)))
        .sort((a,b) => Date.parse(a.measuredAt)-Date.parse(b.measuredAt));
      const last = rows.length - 1;
      let i = rows.findIndex(r => r.id === selected);
      if (i < 0) i = last;
      date.replaceChildren(...rows.map((r,n) => new Option(new Date(r.measuredAt).toLocaleString('es-CL',{dateStyle:'medium',timeStyle:'short'}),n)));
      date.selectedIndex = i;
      byId('measure-prev').disabled = i <= 0;
      byId('measure-next').disabled = i >= last;
      const chart = byId('measure-chart'), summary = byId('measure-summary');
      chart.replaceChildren();
      chart.hidden = !rows.length;
      byId('measure-nav').hidden = !rows.length;
      const birth = data()?.settings?.babyBirthDate;
      const days = birth && rows[i] ? (day(rows[i].measuredAt)-Date.parse(birth.slice(0,10)))/86400000 : NaN;
      byId('measure-avatar').hidden = !(days >= 0 && days <= 365);
      byId('measure-avatar').onclick = () => { mode(false); simulate(days); };
      if (i < 0) { summary.textContent = 'Sin mediciones todavía. Usa + Medir para empezar.'; return; }
      const fmt = n => n.toLocaleString('es-CL',{maximumFractionDigits:3}) + unit;
      const delta = i ? rows[i][key]-rows[i-1][key] : 0;
      const value = document.createElement('strong');
      value.textContent = fmt(rows[i][key]);
      summary.replaceChildren(value, i ? (delta>0?'+':'') + fmt(delta) + ' desde la medición anterior' : 'Primera medición');
      const vals = rows.map(r=>r[key]), low=Math.min(...vals), range=Math.max(...vals)-low;
      const start=Date.parse(rows[0].measuredAt), span=Date.parse(rows[last].measuredAt)-start;
      const points=rows.map((r,n)=>[10+300*(span?(Date.parse(r.measuredAt)-start)/span:last?n/last:.5),range?90-76*(r[key]-low)/range:52]);
      const shape=(type,attrs)=>{
        const el=document.createElementNS('http://www.w3.org/2000/svg',type);
        for(const [k,v] of Object.entries(attrs)) el.setAttribute(k,v);
        chart.append(el); return el;
      };
      shape('polyline',{points:points.join(' '),fill:'none',stroke:'currentColor','stroke-width':2.5});
      points.forEach(([cx,cy],n)=>shape('circle',{cx,cy,r:n===i?6:3,fill:n===i?'#e59a4d':'currentColor'}).onclick=()=>pick(n));
      chart.setAttribute('aria-label',field.selectedOptions[0].text+' · '+rows.length+' mediciones. '+summary.textContent);
    }
    function pick(i) { selected=rows[i]?.id; draw(); }
    function mode(history) {
      byId('measure-studio').hidden=!history;
      byId('avatar-studio').hidden=history;
      byId('mode-avatar').setAttribute('aria-pressed',String(!history));
      byId('mode-records').setAttribute('aria-pressed',String(history));
      if(history) draw();
    }
    byId('mode-avatar').onclick=()=>mode(false);
    byId('mode-records').onclick=()=>mode(true);
    byId('measure-add').onclick=add;
    byId('open-studio').onclick=open;
    field.onchange=()=>{selected=null;draw();};
    date.onchange=()=>pick(date.selectedIndex);
    byId('measure-prev').onclick=()=>pick(date.selectedIndex-1);
    byId('measure-next').onclick=()=>pick(date.selectedIndex+1);
    const spin=document.querySelector('[data-camera="orbit"]');
    document.querySelectorAll('[data-camera]').forEach(button=>button.onclick=()=>{
      const active=CB.baby3d.view(button.dataset.camera);
      spin.setAttribute('aria-pressed',String(Boolean(active)));
    });
    byId('baby3d-stage').addEventListener('pointerdown',()=>spin.setAttribute('aria-pressed','false'));
    return ()=>{ if(!byId('measure-studio').hidden) draw(); };
  }
  CB.dashboard = { render, showStage, studio };
})(window.CuidadoBebe);
