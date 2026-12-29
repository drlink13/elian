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
  CB.dashboard = { render, showStage };
})(window.CuidadoBebe);
